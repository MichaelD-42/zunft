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


if __name__ == "__main__":
    unittest.main()
