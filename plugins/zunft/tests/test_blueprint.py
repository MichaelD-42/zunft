import re
import shutil
import tempfile
import unittest
from pathlib import Path

import yaml

PLUGIN = Path(__file__).resolve().parents[1]
FACTORY = PLUGIN / "factory"
SKILL = PLUGIN / "skills" / "factory" / "SKILL.md"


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
        for name, stage in stages.items():
            self.assertIn("SKILL.md", stage["prompt"], name)
            self.assertNotIn("\n", stage["prompt"].strip(), name)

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
        # Step 7: a `reviewer failed` report runs that reviewer once more; only a second failure is stuck.
        for name in ("review", "fix-check", "fix-check-2"):
            stage = blueprint()["stages"][name]
            self.assertRegex(stage["prompt"], r"`findings: reviewer failed`.*that reviewer only", name)
            failed = [t for t, when in edges(stage) if "`findings: reviewer failed`" in when]
            self.assertEqual(failed, ["stuck"], name)

    def test_the_fix_round_resends_round_on_fail(self):
        # Step 7 sends `fix:` once, then `round` until the report passes, inside the fix stage.
        fix = blueprint()["stages"]["fix"]
        self.assertRegex(fix["prompt"], r"`fix:.*then `round` until a report passes")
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
        step = re.search(r"(?ms)^7\. \*\*Review\.\*\*(.*?)^8\. ", SKILL.read_text(encoding="utf-8"))[1]
        self.assertIn("did not write", step[step.index("Done when") :])

    def test_a_resume_takes_its_baseline_on_origin_main(self):
        # Second ruling 2026-12-13: `red-baseline` always means main is red, so every item keeps the red-suite rule,
        # and a resumed item whose kept branch is red still reaches its fix round with the ruling.
        baseline = edges(blueprint()["stages"]["baseline"])
        red = [t for t, when in baseline if "`status: red-baseline`" in when]
        self.assertEqual(red, ["close"], baseline)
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
        text = SKILL.read_text(encoding="utf-8")
        step = re.search(r"(?ms)^5\. \*\*Builder\.\*\*(.*?)^6\. ", text)[1]
        red_rule = next(line for line in step.splitlines() if line.strip().startswith("- `red-baseline`"))
        self.assertIn("- `red-baseline`: write `000-red-suite.md`", red_rule)
        spec = (PLUGIN.parents[1] / ".brain/specs/2026-12-12-factory-blueprint-design.md").read_text(encoding="utf-8")
        resume = next(line for line in spec.splitlines() if line.startswith("- **Resume.**"))
        self.assertIn("takes its baseline on origin/main", resume)

    def test_step_7_grants_the_second_fix_round_as_the_blueprint_does(self):
        step = re.search(r"(?ms)^7\. \*\*Review\.\*\*(.*?)^8\. ", SKILL.read_text(encoding="utf-8"))[1]
        self.assertIn(
            "If the fix check lists at least one Critical or Important `fix` finding, every one new and on a line"
            " the fix round wrote, and no repeated `fix` finding and no `fix` finding on a line the fix round did"
            " not write, give the item one more fix round",
            step,
        )

    def test_stuck_names_every_why(self):
        stuck = re.search(r"(?ms)^## Stuck\n(.*?)^## ", SKILL.read_text(encoding="utf-8"))[1]
        why = re.search(r"Take the why from (.*?)\. ", stuck)[1]
        for source in (
            "`cause`",
            "`check`",
            "`findings:`",
            "`failed:`",
            "stale worktree",
            "reviewer that failed twice",
        ):
            self.assertIn(source, why)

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


def orchestrator_text(skill):
    """SKILL.md without its Builder brief and Reviewer brief sections, which only point to the worker files."""
    return re.sub(r"(?ms)^## (?:Builder|Reviewer) brief\n.*?(?=^## )", "", skill.read_text(encoding="utf-8"))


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
                breaks.append(f"SKILL.md does not name {field}")
            if report_lines(text, field):
                breaks.append(f"SKILL.md holds a report line for {field}")
            for value in values if isinstance(values, list) else []:
                if not re.search(rf"`(?:{re.escape(field)}: )?{re.escape(value)}`", text):
                    breaks.append(f"SKILL.md does not name {field} {value}")
    return sorted(set(breaks))


def contract_breaks(factory=FACTORY, skill=SKILL):
    """Each way the worker files and SKILL.md's orchestrator text disagree on the report contract."""
    text = orchestrator_text(skill)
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
        # What to remove comes from the frontmatter, and every mention of the word goes, whatever the checker matches.
        skill = self.scratch() / "SKILL.md"
        removals = [
            (word, what)
            for requests in reports().values()
            for fields in requests.values()
            for field, values in fields.items()
            for word, what in [(field, field)] + [(v, f"{field} {v}") for v in values if isinstance(values, list)]
        ]
        for word, what in removals:
            with self.subTest(what):
                text = re.sub(rf"(?<![\w-]){re.escape(word)}(?![\w-])", "", SKILL.read_text(encoding="utf-8"))
                skill.write_text(text, encoding="utf-8")
                self.assertIn(f"SKILL.md does not name {what}", contract_breaks(skill=skill))

    def test_a_report_line_in_the_orchestrator_text_breaks_the_contract(self):
        skill = self.scratch() / "SKILL.md"
        skill.write_text(SKILL.read_text(encoding="utf-8") + "\n  findings: none\n", encoding="utf-8")
        self.assertEqual(contract_breaks(skill=skill), ["SKILL.md holds a report line for findings"])

    def test_when_names_only_declared_fields(self):
        declared = {f for requests in reports().values() for fields in requests.values() for f in fields}
        named = set()
        for stage in blueprint()["stages"].values():
            for _, when in edges(stage):
                named |= set(re.findall(r"`([\w-]+):", when or ""))
        self.assertTrue(named, "no when names a field: the pattern finds nothing")
        self.assertLessEqual(named, declared)

    def test_step_5_sends_ready_to_step_6(self):
        step5 = re.search(r"(?m)^5\. \*\*Builder\.\*\*.*$", SKILL.read_text(encoding="utf-8"))[0]
        self.assertRegex(step5, r"On `status: ready`, go to step 6")


if __name__ == "__main__":
    unittest.main()
