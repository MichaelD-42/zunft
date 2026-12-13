import re
import unittest
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[1] / "skills"
REPO = Path(__file__).resolve().parents[3]
WORKERS = Path(__file__).resolve().parents[1] / "factory" / "workers"


def frontmatter(path):
    """The `key: value` lines between the first two `---` lines; a `>` value takes the indented lines after it."""
    lines = path.read_text(encoding="utf-8").splitlines()
    assert lines[0] == "---", path
    meta, key = {}, None
    for line in lines[1 : lines.index("---", 1)]:
        if line.startswith((" ", "\t")) and key:
            meta[key] = (meta[key] + " " + line.strip()).strip()
        else:
            key, _, value = line.partition(":")
            key, value = key.strip(), value.strip()
            meta[key] = "" if value == ">" else value
    return meta


class SkillsTest(unittest.TestCase):
    """Claude Code loads a skill only with a name that matches its folder and a description."""

    def test_frontmatter(self):
        found = {p.parent.name: frontmatter(p) for p in SKILLS.glob("*/SKILL.md")}
        self.assertEqual(set(found), {"refine", "factory", "setup"})
        for name, meta in found.items():
            self.assertEqual(meta.get("name"), name)
            self.assertTrue(meta.get("description"), name)
        # The user starts refine and setup; the model must not run them on its own.
        for name in ("refine", "setup"):
            self.assertEqual(found[name].get("disable-model-invocation"), "true", name)
        # /loop re-invokes its prompt through the Skill tool, which refuses a skill with this flag.
        self.assertNotIn("disable-model-invocation", found["factory"])

    def test_setup_stages_each_file_before_its_commit(self):
        # A pathspec commit skips an untracked file, so a template copied in fresh needs `git add` first.
        text = (SKILLS / "setup/SKILL.md").read_text(encoding="utf-8")
        self.assertIn("git add", text)
        self.assertLess(text.index("git add"), text.index("git commit"))

    def test_github_mapping_has_the_operations_refine_and_the_factory_call(self):
        def headings(path):
            return {line for line in path.read_text(encoding="utf-8").splitlines() if line.startswith("## When ")}

        ours = headings(REPO / "docs/agents/issue-tracker.md")
        for phrase in ('"publish to the issue tracker"', '"fetch the relevant ticket"', "When a ticket is closed"):
            self.assertTrue(any(phrase in h for h in ours), phrase)
        self.assertLessEqual(ours, headings(SKILLS / "setup/templates/docs/agents/issue-tracker.md"))

    def test_refine_queue_format_links_the_source_ticket(self):
        text = (SKILLS / "refine/SKILL.md").read_text(encoding="utf-8")
        block = text.split("Format:", 1)[1].split("```")[1]
        self.assertRegex(block, r"(?m)^\s*source: <issue URL> \| backlog$")

    def test_skills_and_workers_reach_the_source_tracker_only_through_the_mapping(self):
        for path in [*SKILLS.glob("*/SKILL.md"), *WORKERS.glob("*/worker.md")]:
            self.assertNotIn("backlog.md", path.read_text(encoding="utf-8"), path)

    def test_factory_never_retries_a_note_procedure_or_tracker_operation(self):
        # Ruling 2026-12-13: a failed note ends the iteration; each tracker operation checks the issue before it writes.
        for path in [SKILLS / "factory/SKILL.md", *WORKERS.glob("*/worker.md")]:
            for sentence in re.split(r"(?<=\.)\s", path.read_text(encoding="utf-8")):
                if re.search(r"note procedure|tracker operation", sentence):
                    self.assertNotRegex(sentence, r"(?i)\b(once more|again|retr(y|ies|ied)|re-?run)\b", path)


def section(text, start, end):
    """The text from the line starting with `start` up to the next line starting with `end`."""
    lines = text.splitlines()
    first = next(i for i, line in enumerate(lines) if line.startswith(start))
    last = next((i for i in range(first + 1, len(lines)) if lines[i].startswith(end)), len(lines))
    return "\n".join(lines[first:last])


class ReviewConvergenceTest(unittest.TestCase):
    """The blueprint spec's review convergence rules, in the reviewer worker and the factory and refine skills."""

    factory = (SKILLS / "factory/SKILL.md").read_text(encoding="utf-8")
    refine = (SKILLS / "refine/SKILL.md").read_text(encoding="utf-8")
    reviewer = (WORKERS / "reviewer/worker.md").read_text(encoding="utf-8")

    def test_reviewer_finding_line_carries_the_scope_tag_and_no_marker(self):
        line = next(
            line for line in self.reviewer.splitlines() if line.strip().startswith("<Critical|Important|Minor>")
        )
        self.assertIn("<fix: <what it breaks>|follow-up>", line)
        # Ruling 2026-12-13: the orchestrator tells repeats and outside findings apart, so no marker in the line.
        self.assertNotRegex(line, r"repeat|new|outside")

    def test_reviewer_keeps_the_review_skills_severity(self):
        self.assertIn("Report each finding at the severity its review skill gave it.", self.reviewer)

    def test_review_step_runs_in_parallel_and_caps_fix_rounds(self):
        step = section(self.factory, "7. **Review.**", "8. **Ship.**")
        self.assertIn("The first pass starts these reviewers in parallel", step)
        self.assertIn("one more fix round", step)
        self.assertIn("At most two fix rounds per item", step)
        self.assertIn("A repeated `fix` finding at any severity", step)

    def test_refine_queue_format_has_a_resume_line(self):
        block = self.refine.split("Format:", 1)[1].split("```")[1]
        self.assertRegex(block, r"(?m)^\s*resume: <branch head>; <open findings, or none>$")

    def test_refine_settles_open_behaviour_before_the_queue_file(self):
        steps = [line for line in self.refine.splitlines() if line[:1].isdigit()]
        settling = [i for i, line in enumerate(steps) if "failure paths" in line and "existing state" in line]
        queue_file = next(i for i, line in enumerate(steps) if "**Write the queue file.**" in line)
        self.assertTrue(settling and settling[0] < queue_file, steps)


class StuckRulingTest(unittest.TestCase):
    """Decision 2026-12-13: the orchestrator rules once on a stuck item and requeues it."""

    factory = (SKILLS / "factory/SKILL.md").read_text(encoding="utf-8")
    stuck = section(factory, "## Stuck", "## ")

    def test_stuck_reads_origin_mains_item_and_its_ruled_line_before_it_rules(self):
        self.assertIn("`ruled: orchestrator`", self.stuck)
        self.assertIn("**Ruling.**", self.stuck)
        read = self.stuck.index("git show origin/main:.brain/queue/<name>.md")
        self.assertLess(read, self.stuck.index("`ruled: orchestrator`"))
        self.assertLess(self.stuck.index("`ruled: orchestrator`"), self.stuck.index("**Ruling.**"))

    def ruling(self):
        self.assertIn("**Ruling.**", self.stuck)
        return self.stuck.split("**Ruling.**", 1)[1].split("**Stuck note.**", 1)[0]

    def test_stuck_rules_only_on_review_findings_or_no_progress(self):
        self.assertIn("Rule only when the why is a review finding", self.ruling())
        self.assertIn("or no progress after 3 rounds", self.ruling())
        note = self.stuck.split("**Stuck note.**", 1)[1]
        self.assertIn("`needs-approval`", note.split(". ", 1)[0])

    def test_requeue_resumes_review_findings_and_not_no_progress(self):
        self.assertIn(
            "for review findings, a line `resume: <the builder's last head>; <the open findings the ruling leaves"
            " to fix>`",
            self.ruling(),
        )
        self.assertIn("for no progress, no `resume:` line", self.ruling())

    def test_a_ruled_stuck_puts_no_stuck_note_on_the_source_tracker(self):
        self.assertIn("A ruled stuck puts no stuck note on the source tracker", self.ruling())

    def test_iteration_report_names_the_ruling(self):
        report = section(self.factory, "## Before the next iteration", "## ")
        self.assertIn("`ruled <name>: <ruling, one line>; branch factory/<name>`", report)

    def test_refine_queue_format_lists_the_ruled_line_only_the_factory_writes(self):
        refine = (SKILLS / "refine/SKILL.md").read_text(encoding="utf-8")
        block = refine.split("Format:", 1)[1].split("```")[1]
        self.assertRegex(block, r"(?m)^\s*ruled: orchestrator$")
        self.assertIn("Never write the `ruled:` line", refine)

    def test_builder_reads_a_ruled_item_from_origin_main_and_baselines_there(self):
        # Fix-round ruling 2026-12-13: a no-progress requeue has no resume: line, and its kept branch may be red.
        builder = (WORKERS / "builder/worker.md").read_text(encoding="utf-8")
        self.assertIn(
            "has a resume: line or a ruled: orchestrator line, read the item from that origin/main copy", builder
        )

    def test_a_resume_sends_the_ruling_whoever_made_it(self):
        resume = next(line for line in self.factory.splitlines() if line.strip().startswith("- **Resume.**"))
        fix = next(
            line
            for line in (WORKERS / "builder/worker.md").read_text(encoding="utf-8").splitlines()
            if line.startswith('- "fix: ')
        )
        for text in (resume, fix):
            self.assertIn("the ruling (the user's or the orchestrator's)", text)
            self.assertNotIn("the user's ruling", text)


if __name__ == "__main__":
    unittest.main()
