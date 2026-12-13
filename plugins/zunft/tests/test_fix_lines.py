import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/work/scripts/fix_lines.py"


def git(repo, *args):
    return subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()


class FixLinesTest(unittest.TestCase):
    """fix_lines.py marks each finding line `in` when its <file>:<line> is a line <noted>..<branch> wrote."""

    def setUp(self):
        self.repo = Path(tempfile.mkdtemp())
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.email", "t@example.invalid")
        git(self.repo, "config", "user.name", "t")
        self.write("a.py", [f"line {n}" for n in range(1, 11)])
        git(self.repo, "add", "a.py")
        git(self.repo, "commit", "-qm", "base")
        self.noted = git(self.repo, "rev-parse", "--short", "HEAD")
        git(self.repo, "switch", "-qc", "factory/x")
        lines = [f"line {n}" for n in range(1, 11)]
        lines[2] = "changed"  # line 3
        del lines[7]  # old line 8, so the hunk is +7,0
        self.write("a.py", lines)
        self.write("docs/b.md", ["new", "file"])
        git(self.repo, "add", "a.py", "docs/b.md")
        git(self.repo, "commit", "-qm", "fix")
        git(self.repo, "switch", "-q", "main")

    def write(self, name, lines):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    def run_script(self, findings, *args):
        return subprocess.run(
            [sys.executable, str(SCRIPT), *(args or (self.noted, "factory/x"))],
            cwd=self.repo,
            input="\n".join(findings) + "\n",
            capture_output=True,
            text=True,
            timeout=30,
        )

    def test_marks_each_finding_in_or_out(self):
        findings = [
            "Important fix: breaks the spec a.py:3 changed line",
            "Minor follow-up a.py:5 untouched line",
            "Important fix: breaks decision 2026-12-13 docs/b.md:2 new file",
            "Important fix: breaks done-when a.py:8 next to a deleted line",
            "Critical fix: breaks done-when c.py:1 file the round never touched",
            "Important fix: breaks the spec no location given",
        ]
        r = self.run_script(findings)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(
            r.stdout.splitlines(),
            [f"{mark} {f}" for mark, f in zip(["in", "out", "in", "in", "out", "out"], findings)],
        )

    def test_any_location_in_the_line_places_it(self):
        # The `fix:` tag may cite the broken rule's file first; a location may end in punctuation.
        findings = [
            "Important fix: breaks .brain/spec.md:12 a.py:3 changed line",
            "Important fix: breaks the spec a.py:3, the changed line",
            "Important fix: breaks the spec (a.py:3) the changed line",
            "Minor follow-up a.py:5; at 18:47 the run stopped",
        ]
        self.assertEqual(
            self.run_script(findings).stdout.splitlines(),
            [f"{mark} {f}" for mark, f in zip(["in", "in", "in", "out"], findings)],
        )

    def test_a_non_ascii_path_is_read(self):
        git(self.repo, "switch", "-q", "factory/x")
        self.write("café.py", ["x"])
        git(self.repo, "add", "café.py")
        git(self.repo, "commit", "-qm", "umlaut")
        git(self.repo, "switch", "-q", "main")
        self.assertEqual(self.run_script(["Minor follow-up café.py:1 y"]).stdout, "in Minor follow-up café.py:1 y\n")

    def test_a_line_just_past_a_hunk_is_out(self):
        self.assertEqual(
            self.run_script(["Important fix: x a.py:4 after the change"]).stdout,
            "out Important fix: x a.py:4 after the change\n",
        )

    def test_skips_blank_lines(self):
        self.assertEqual(self.run_script(["", "Minor follow-up a.py:3 y"]).stdout, "in Minor follow-up a.py:3 y\n")

    def test_an_unknown_ref_fails_loudly(self):
        r = self.run_script(["Minor follow-up a.py:3 y"], self.noted, "factory/missing")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(r.stdout, "")

    def test_usage_without_two_refs(self):
        for args in ([self.noted], [self.noted, "factory/x", "extra"]):
            r = self.run_script(["x"], *args)
            self.assertEqual(r.returncode, 2, args)
            self.assertIn("Usage", r.stderr)


if __name__ == "__main__":
    unittest.main()
