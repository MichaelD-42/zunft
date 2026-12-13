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


if __name__ == "__main__":
    unittest.main()
