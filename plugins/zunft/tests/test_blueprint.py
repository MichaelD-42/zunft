import re
import shutil
import tempfile
import unittest
from pathlib import Path

import yaml

PLUGIN = Path(__file__).resolve().parents[1]
FACTORY = PLUGIN / "factory"
SKILL = PLUGIN / "skills" / "work" / "SKILL.md"


def stage(name, factory=FACTORY):
    """A stage file's text: what the orchestrator does in that stage."""
    return (factory / "stages" / f"{name}.md").read_text(encoding="utf-8")


def worker(name):
    """A worker file's frontmatter, parsed, and its body."""
    _, meta, body = (FACTORY / "workers" / name / "worker.md").read_text(encoding="utf-8").split("---\n", 2)
    return yaml.safe_load(meta), body


def blueprint():
    return yaml.safe_load((FACTORY / "factory.yaml").read_text(encoding="utf-8"))["blueprint"]


def edges(node):
    """The (target, when) pairs of a stage or of start; an unconditional `to` has no when."""
    to = node["to"]
    return [(to, None)] if isinstance(to, str) else [(e["stage"], e["when"]) for e in to]


class BlueprintTest(unittest.TestCase):
    """The default blueprint is a graph from start to end over existing workers."""

    def test_factory_manifest(self):
        factory = yaml.safe_load((FACTORY / "factory.yaml").read_text(encoding="utf-8"))
        self.assertEqual(factory["schemaVersion"], "0.1")
        self.assertEqual(set(factory), {"schemaVersion", "name", "blueprint"})
        self.assertEqual(factory["blueprint"]["worker"], "orchestrator")
        self.assertEqual(worker("orchestrator")[0].get("workerRole"), "foreman")

    def test_stages(self):
        stages = blueprint()["stages"]
        self.assertEqual(
            list(stages),
            "sync ci pick recovery baseline round review fix fix-check fix-2 fix-check-2 ship close stuck".split(),
        )
        # Each stage's procedure is its stage file alone, so the yaml holds no prompt.
        self.assertEqual(sorted(p.stem for p in (FACTORY / "stages").glob("*.md")), sorted(stages))
        for name, s in stages.items():
            self.assertNotIn("prompt", s, name)

    def test_end_reachable_from_start(self):
        bp = blueprint()
        seen, todo = set(), [t for t, _ in edges(bp["start"])]
        while todo:
            name = todo.pop()
            if name not in seen:
                seen.add(name)
                if name != "end":
                    self.assertIn(name, bp["stages"])
                    todo += [t for t, _ in edges(bp["stages"][name])]
        self.assertIn("end", seen)
        self.assertEqual(seen - {"end"}, set(bp["stages"]))

    def test_no_cycle_outside_round(self):
        # Ruling 2026-12-13: retries live in stage prompts, so only `round` may lead back to itself.
        stages = blueprint()["stages"]
        rest = {n: {t for t, _ in edges(s) if t not in ("round", "end")} for n, s in stages.items() if n != "round"}
        while rest:
            leaves = {n for n, targets in rest.items() if not targets & set(rest)}
            self.assertTrue(leaves, f"a cycle runs through {sorted(rest)}")
            rest = {n: t for n, t in rest.items() if n not in leaves}
        self.assertIn("round", [t for t, _ in edges(stages["round"])])

    def test_a_reviewer_failing_once_runs_again_inside_its_stage(self):
        # A `reviewer failed` report runs that reviewer once more, as the reviewer worker says; a second failure is stuck.
        self.assertRegex(worker("reviewer")[1], r"findings: reviewer failed.*once more, this reviewer only")
        self.assertIn("runs again as `workers/reviewer/worker.md` says", stage("review"))
        for name in ("review", "fix-check", "fix-check-2"):
            failed = [t for t, when in edges(blueprint()["stages"][name]) if "`findings: reviewer failed`" in when]
            self.assertEqual(failed, ["stuck"], name)

    def test_the_fix_round_resends_round_on_fail(self):
        # The fix stage sends `fix:` once, then `round` until the report passes, inside the stage.
        fix = blueprint()["stages"]["fix"]
        self.assertRegex(stage("fix"), r"`fix:.*then `round` until a report passes")
        self.assertNotIn("fix", [t for t, _ in edges(fix)])

    def test_the_second_fix_round_has_its_own_build_and_review_stages(self):
        # A fix-check -> fix edge would be a cycle (ruling 2026-12-13), and builder work in a review stage hides
        # its build loop from factory_check.py, so the second round is a build stage and a review stage of its own.
        stages = blueprint()["stages"]
        self.assertIn("fix-2", [t for t, _ in edges(stages["fix-check"])])
        self.assertEqual((stages["fix-2"]["worker"], stages["fix-2"]["x-brain"]["kind"]), ("builder", "build"))
        self.assertEqual(
            (stages["fix-check-2"]["worker"], stages["fix-check-2"]["x-brain"]["kind"]), ("reviewer", "review")
        )
        self.assertEqual({t for t, _ in edges(stages["fix-check-2"])}, {"stuck", "ship"})
        # The second round needs a Critical or Important fix finding, and must not overlap stuck's repeat or outside rule.
        (to_fix_2,) = [when for t, when in edges(stages["fix-check"]) if t == "fix-2"]
        for clause in ("At least one Critical or Important `fix` line", "no repeated `fix` finding", "did not write"):
            self.assertIn(clause, to_fix_2)

    def test_a_fix_check_ships_only_without_a_fix_finding_outside_the_rounds_lines(self):
        for name in ("fix-check", "fix-check-2"):
            ship = [when for t, when in edges(blueprint()["stages"][name]) if t == "ship"]
            self.assertTrue(ship and all("did not write" in when for when in ship), name)
        # The fix check tells which lines the fix round wrote, so its whens can route on them.
        self.assertIn("lies outside the fix round's lines", stage("fix-check"))

    def test_a_resume_takes_its_baseline_on_origin_main(self):
        # Second ruling 2026-12-13: `red-baseline` always means main is red, so every item keeps the red-suite rule,
        # and a resumed item whose kept branch is red still reaches its fix round with the ruling.
        baseline = edges(blueprint()["stages"]["baseline"])
        red = [(t, when) for t, when in baseline if "`status: red-baseline`" in when]
        # Spec 2026-12-13 loop review fixes: a `000-` item's red suite is its own defect, so it goes on to the rounds.
        self.assertEqual([t for t, _ in red], ["round", "close"], baseline)
        self.assertIn("`000-` item", red[0][1])
        ready = {t: when for t, when in baseline if "`status: ready`" in when}
        self.assertIn("the item resumes:", ready["fix"])
        self.assertIn("the item does not resume:", ready["round"])
        _, body = worker("builder")
        # The resume line lives on origin/main's copy of the item; each switch reinstalls, so main's suite runs on
        # main's dependencies and the branch's on its own; the builder proves it is back on the branch.
        self.assertIn("git show origin/main:.brain/queue/<name>.md", body)
        resume_rule = body[body.index("git show origin/main:.brain/queue/<name>.md") :]
        main_run, branch_run = resume_rule.split("git switch factory/<name>", 1)
        self.assertIn("git switch --detach origin/main", main_run)
        self.assertIn("install dependencies again", main_run)
        self.assertIn("install dependencies again", branch_run)
        self.assertIn("git branch --show-current", branch_run)
        # The untouched kept-branch run gives only the suite line; status and cause come from main's run.
        self.assertIn("that run gives only the suite line, and status and cause come from main's suite instead", body)
        self.assertIn("cause: <first failing cause on the untouched worktree, or on origin/main for a resume", body)
        spec = (PLUGIN.parents[1] / ".brain/specs/2026-12-12-factory-blueprint-design.md").read_text(encoding="utf-8")
        resume = next(line for line in spec.splitlines() if line.startswith("- **Resume.**"))
        self.assertIn("takes its baseline on origin/main", resume)

    def test_no_progress_is_a_count_of_passing_tests(self):
        # `cause:` is free text whose wording changes every round, so it cannot measure progress.
        stuck = [
            when
            for name in ("round", "fix", "fix-2")
            for t, when in edges(blueprint()["stages"][name])
            if t == "stuck" and "in a row" in when
        ]
        self.assertEqual(len(stuck), 3)
        for when in stuck:
            self.assertEqual(re.findall(r"`([\w-]+):", when), ["suite"])

    def test_sync_ends_the_iteration_without_a_review_skill(self):
        # The review stage skips a reviewer that is not installed, so with none a first pass would ship unreviewed.
        close = [when for t, when in edges(blueprint()["stages"]["sync"]) if t == "close"]
        self.assertTrue(close and "no review skill is installed" in close[0])

    def test_the_fix_check_places_findings_with_its_script(self):
        script = re.search(r"python3 (skills/work/scripts/\S+\.py)", stage("fix-check"))
        self.assertTrue(script and (PLUGIN / script[1]).is_file())

    def test_stuck_names_every_why(self):
        why = re.search(r"Take the why from (.*?)\. ", stage("stuck"))[1]
        for source in (
            "`cause`",
            "`check`",
            "`findings:`",
            "`failed:`",
            "stale worktree",
            "reviewer that failed twice",
        ):
            self.assertIn(source, why)

    def test_the_note_subagents_prompt_holds_none_of_the_orchestrators_procedure(self):
        # The body is the subagent's prompt, so the procedure that starts the subagent lives in the frontmatter.
        meta, body = worker("note")
        self.assertNotIn("Agent tool", body)
        self.assertTrue(body.startswith("Run git fetch origin"), body[:80])
        self.assertIn("Agent tool", meta["x-brain"]["orchestrator"])

    def test_only_a_resumed_items_first_fix_round_takes_the_resume_line(self):
        # fix-2 and fix-check-2 do what fix.md and fix-check.md say, so each resume clause names its first-round stage.
        scopes = {
            "fix": "In a resumed item's first fix round,",
            "fix-check": "In the fix check of a resumed item's first fix round,",
        }
        for name, scope in scopes.items():
            clauses = [s for s in re.split(r"(?<=\.)\s", stage(name)) if "resume" in s]
            self.assertTrue(clauses, name)
            for sentence in clauses:
                self.assertTrue(sentence.startswith(scope), (name, sentence))
        second = stage("fix-check-2")
        self.assertNotIn("resume", second)
        self.assertNotIn("first fix round", second)
        self.assertIn("`<the new noted head>..HEAD`", second)

    def test_the_orchestrator_runs_every_stage_file_itself(self):
        # Stuck runs on the note worker, but the orchestrator rules and only the note procedure starts a subagent.
        self.assertIn(
            "You run every stage file yourself, the stuck stage's ruling included.", SKILL.read_text(encoding="utf-8")
        )

    def test_every_stage_names_an_existing_worker(self):
        for name, stage in blueprint()["stages"].items():
            self.assertTrue((FACTORY / "workers" / stage["worker"] / "worker.md").is_file(), name)


def reports(factory=FACTORY):
    """{worker: {request: {field: [values] or "text"}}} from every worker's x-brain.report."""
    found = {}
    for path in sorted((factory / "workers").glob("*/worker.md")):
        meta = yaml.safe_load(path.read_text(encoding="utf-8").split("---\n", 2)[1])
        found[path.parent.name] = meta.get("x-brain", {}).get("report", {})
    return found


def report_lines(body, field):
    """What follows `field:` on each report line of a brief: indented, at the line's start or after "or"."""
    return re.findall(rf"(?m)^ +(?:.*\bor +)?{re.escape(field)}: (.*)$", body)


def orchestrator_text(factory, skill):
    """What the orchestrator reads: SKILL.md, every stage file and the yaml whens."""
    stages = yaml.safe_load((factory / "factory.yaml").read_text(encoding="utf-8"))["blueprint"]["stages"]
    whens = [when for s in stages.values() for _, when in edges(s) if when]
    files = sorted((factory / "stages").glob("*.md"))
    return "\n".join([skill.read_text(encoding="utf-8"), *(p.read_text(encoding="utf-8") for p in files), *whens])


def line_breaks(name, requests, body):
    """Each field a worker declares must be one report line in its brief per request that declares it."""
    declared = [f for fields in requests.values() for f in fields]
    return [
        f"{name}: {field} is not one report line per request"
        for field in sorted(set(declared))
        if len(report_lines(body, field)) != declared.count(field)
    ]


def status_breaks(name, requests, body):
    """A status field's declared values must be exactly the values its report lines offer."""
    statuses = {}
    for fields in requests.values():
        for field, values in fields.items():
            if isinstance(values, list):
                statuses.setdefault(field, set()).update(values)
    return [
        f"{name}: {field} values differ from its report lines"
        for field, values in statuses.items()
        if values != {v for line in report_lines(body, field) for v in line.split(" | ")}
    ]


def skill_breaks(requests, text):
    """The orchestrator's text must name every field and status value in backticks, and hold no report line."""
    breaks = []
    for fields in requests.values():
        for field, values in fields.items():
            if not re.search(rf"`{re.escape(field)}(?::[^`]*)?`", text):
                breaks.append(f"the orchestrator text does not name {field}")
            if report_lines(text, field):
                breaks.append(f"the orchestrator text holds a report line for {field}")
            for value in values if isinstance(values, list) else []:
                if not re.search(rf"`(?:{re.escape(field)}: )?{re.escape(value)}`", text):
                    breaks.append(f"the orchestrator text does not name {field} {value}")
    return sorted(set(breaks))


def contract_breaks(factory=FACTORY, skill=SKILL):
    """Each way the worker files and the orchestrator's text disagree on the report contract."""
    text = orchestrator_text(factory, skill)
    breaks = []
    for name, requests in reports(factory).items():
        body = (factory / "workers" / name / "worker.md").read_text(encoding="utf-8").split("---\n", 2)[2]
        breaks += line_breaks(name, requests, body) + status_breaks(name, requests, body) + skill_breaks(requests, text)
    return breaks


class ReportContractTest(unittest.TestCase):
    """The orchestrator decides from report lines, so a field or status dropped on either side breaks the loop."""

    def test_requests(self):
        self.assertEqual(
            {name: list(requests) for name, requests in reports().items()},
            {"builder": ["baseline", "round", "ship"], "note": ["note"], "orchestrator": [], "reviewer": ["review"]},
        )
        self.assertEqual(
            {request: list(fields) for request, fields in reports()["builder"].items()},
            {
                "baseline": "status check suite cause head worktree".split(),
                "round": "status check suite cause head skills red mutants flaky".split(),
                "ship": ["pushed", "failed"],
            },
        )
        self.assertEqual(list(reports()["reviewer"]["review"]), ["findings", "worktree", "branch"])
        self.assertEqual(list(reports()["note"]["note"]), ["pushed", "failed", "worktree", "branch"])

    def test_worker_files_and_skill_agree(self):
        self.assertEqual(contract_breaks(), [])

    def scratch(self):
        scratch = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, scratch)
        shutil.copytree(FACTORY, scratch / "factory")
        return scratch

    def test_a_field_or_status_removed_from_a_worker_file_breaks_the_contract(self):
        builder = self.scratch() / "factory" / "workers" / "builder" / "worker.md"
        original = builder.read_text(encoding="utf-8")
        builder.write_text(original.replace("  mutants: <", "  <", 1), encoding="utf-8")
        self.assertEqual(contract_breaks(builder.parents[2]), ["builder: mutants is not one report line per request"])
        builder.write_text(original.replace("[ready, red-baseline]", "[red-baseline]"), encoding="utf-8")
        self.assertEqual(contract_breaks(builder.parents[2]), ["builder: status values differ from its report lines"])

    def test_a_field_or_status_removed_from_the_orchestrator_text_breaks_the_contract(self):
        # What to remove comes from the frontmatter, and every mention of the word goes, whatever the checker matches:
        # from SKILL.md, every stage file and factory.yaml, the orchestrator's text.
        scratch = self.scratch()
        skill, factory = scratch / "SKILL.md", scratch / "factory"
        texts = [SKILL, *(FACTORY / "stages").glob("*.md"), FACTORY / "factory.yaml"]
        removals = [
            (word, what)
            for requests in reports().values()
            for fields in requests.values()
            for field, values in fields.items()
            for word, what in [(field, field)] + [(v, f"{field} {v}") for v in values if isinstance(values, list)]
        ]
        for word, what in removals:
            with self.subTest(what):
                for path in texts:
                    target = skill if path == SKILL else factory / path.relative_to(FACTORY)
                    text = re.sub(rf"(?<![\w-]){re.escape(word)}(?![\w-])", "", path.read_text(encoding="utf-8"))
                    target.write_text(text, encoding="utf-8")
                self.assertIn(f"the orchestrator text does not name {what}", contract_breaks(factory, skill))

    def test_a_report_line_in_the_orchestrator_text_breaks_the_contract(self):
        skill = self.scratch() / "SKILL.md"
        skill.write_text(SKILL.read_text(encoding="utf-8") + "\n  findings: none\n", encoding="utf-8")
        self.assertEqual(
            contract_breaks(skill.parent / "factory", skill), ["the orchestrator text holds a report line for findings"]
        )

    def test_when_names_only_declared_fields(self):
        declared = {f for requests in reports().values() for fields in requests.values() for f in fields}
        named = set()
        for stage in blueprint()["stages"].values():
            for _, when in edges(stage):
                named |= set(re.findall(r"`([\w-]+):", when or ""))
        self.assertTrue(named, "no when names a field: the pattern finds nothing")
        self.assertLessEqual(named, declared)

    def test_a_ready_baseline_goes_to_the_rounds(self):
        ready = [t for t, when in edges(blueprint()["stages"]["baseline"]) if "`status: ready`" in when]
        self.assertEqual(sorted(ready), ["fix", "round"])


# The item's Tunable N, 8 to 15: the shortest run of words two homes may not share. At 8 the check flags the
# duplicates of 004 to 007 on the prose factory and stays quiet on report lines, which are left out below.
DRIFT_WORDS = 8


def homes(factory=FACTORY, skill=SKILL):
    """{home: text} for each place a rule may live: SKILL.md, each stage's prompt (its stages/<name>.md, or an inline
    `prompt:`), each worker's body with its x-brain.orchestrator text, and the yaml `when`s together. Report lines are left out: they share a shape."""
    stages = yaml.safe_load((factory / "factory.yaml").read_text(encoding="utf-8"))["blueprint"]["stages"]
    found = {"SKILL.md": skill.read_text(encoding="utf-8")}
    for name, stage in stages.items():
        path = factory / "stages" / f"{name}.md"
        found[f"stages/{name}.md"] = path.read_text(encoding="utf-8") if path.is_file() else stage.get("prompt", "")
    for path in sorted((factory / "workers").glob("*/worker.md")):
        _, meta, body = path.read_text(encoding="utf-8").split("---\n", 2)
        procedure = (yaml.safe_load(meta).get("x-brain") or {}).get("orchestrator", "")
        found[f"workers/{path.parent.name}/worker.md"] = f"{procedure}\n{body}"
    found["factory.yaml whens"] = "\n".join(when for s in stages.values() for _, when in edges(s) if when)
    return {home: re.sub(r"(?m)^ +(?:.*\bor +)?[\w-]+: .*$", "", text) for home, text in found.items()}


def drift(texts, n=DRIFT_WORDS):
    """'<home> | <home>: <words>' for each pair of homes that share a run of n words, with the first such run."""
    seen, pairs = {}, {}
    for home, text in texts.items():
        words = [w.strip(".,;:()'\"*") for w in text.lower().replace("`", "").split()]
        words = [w for w in words if w]
        for i in range(len(words) - n + 1):
            run = " ".join(words[i : i + n])
            if seen.setdefault(run, home) != home:
                pairs.setdefault(f"{seen[run]} | {home}", run)
    return sorted(f"{pair}: {run}" for pair, run in pairs.items())


class PilotFixesTest(unittest.TestCase):
    """Spec 2026-12-13-urbar-pilot-fixes: what urbar's first loop showed the briefs and stages lacked."""

    def test_a_reviewer_gives_its_skill_the_range_never_one_commit(self):
        # /code-review reads a single sha as everything up to it, so the second fix check missed the round's lines.
        invoke = next(
            line for line in worker("reviewer")[1].splitlines() if "invoke the skill <reviewer skill>" in line
        )
        for target in ("origin/main..HEAD", "<noted head>..HEAD", "argument", "never a single commit"):
            self.assertIn(target, invoke)

    def test_the_builder_never_rewrites_its_branch_before_ship(self):
        # A rebase moves the noted head off the branch, and fix_lines.py then diffs from a commit the branch lacks.
        self.assertIn("Never rebase, reset, amend or merge on factory/<name> before", worker("builder")[1])

    def test_a_fix_round_mutates_only_the_lines_since_its_last_report(self):
        rule = next(line for line in worker("builder")[1].splitlines() if "mutation testing (" in line)
        # A retried `round` inside a fix round keeps the scope: it does not answer `fix:` itself.
        self.assertIn(
            'in a fix round, from a "fix:" message until a report passes, those since the head of your last report',
            rule,
        )

    def test_the_builder_changes_files_with_edit_or_write(self):
        # factory_runs.py checks test-first order from Edit and Write calls only.
        self.assertIn("Change files with the Edit or Write tool", worker("builder")[1])

    def test_the_sandbox_placeholders_are_in_the_rules_and_the_reviewer_brief(self):
        rules = SKILL.read_text(encoding="utf-8").split("## Rules", 1)[1].split("## ", 1)[0]
        self.assertIn("placeholder files", rules)
        # The reviewer never gets the Rules section, so its own line names the files.
        self.assertIn("`.bashrc`, `.mcp.json`, `.claude/`", worker("reviewer")[1])

    def test_sync_reports_what_doctor_does_not_find_ok(self):
        # Spec 2026-12-13-dependency-pinning: nothing ran doctor, so a changed plugin version went unseen.
        sync = stage("sync")
        script = re.search(r"python3 (skills/work/scripts/doctor\.py)", sync)
        self.assertTrue(script and (PLUGIN / script[1]).is_file())
        self.assertIn("does not start with `ok `", sync)

    def test_sync_leaves_the_exclude_line_to_doctor(self):
        self.assertNotIn(".git/info/exclude", stage("sync"))

    def test_reviewer_worktrees_are_removed_after_the_last_report(self):
        # A removal while another reviewer runs meets the sandbox's placeholders and is refused.
        self.assertIn("Once every reviewer has reported, remove the worktree", stage("review"))


class TwoReviewersTest(unittest.TestCase):
    """Spec 2026-12-13-two-reviewers: ponytail-review reported 2 lone blocking spots in 112 runs."""

    def test_the_first_pass_runs_pocock_and_the_built_in_review(self):
        listed = re.findall(r"(?m)^- (.+)\.$", stage("review"))
        self.assertEqual(len(listed), 2, listed)
        self.assertIn("`mattpocock-skills:code-review`", listed[0])
        self.assertIn("built-in `code-review`", listed[1])

    def test_no_stage_runs_ponytail_review(self):
        for name in blueprint()["stages"]:
            self.assertNotIn("ponytail-review", stage(name), name)


class OneHomeTest(unittest.TestCase):
    """Spec "One home per rule": a rule written in two places drifts when a fix lands in one of them."""

    def test_no_rule_is_written_in_two_homes(self):
        self.assertEqual(drift(homes()), [])

    def test_a_sentence_copied_into_a_second_home_is_found(self):
        texts = {
            "a": "one two three four five six seven eight nine.",
            "b": "Zero One two three four five six seven eight",
        }
        self.assertEqual(drift(texts), ["a | b: one two three four five six seven eight"])
        self.assertEqual(drift({**texts, "b": "one two three four five six seven"}), [])


if __name__ == "__main__":
    unittest.main()
