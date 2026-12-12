import unittest
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[1] / "skills"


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
        self.assertEqual(set(found), {"refine", "factory"})
        for name, meta in found.items():
            self.assertEqual(meta.get("name"), name)
            self.assertTrue(meta.get("description"), name)
        # The user starts refine; the model must not run them on its own.
        for name in ("refine",):
            self.assertEqual(found[name].get("disable-model-invocation"), "true", name)
        # /loop re-invokes its prompt through the Skill tool, which refuses a skill with this flag.
        self.assertNotIn("disable-model-invocation", found["factory"])


if __name__ == "__main__":
    unittest.main()
