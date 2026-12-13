import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("mutate.sh")
SH = shutil.which("sh")


@unittest.skipIf(SH is None, "mutate.sh needs sh")
class MutateGuardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / "repo"
        bin_dir = Path(tmp.name) / "bin"
        self.called = Path(tmp.name) / "uv-called"
        (self.repo / ".brain/scripts").mkdir(parents=True)
        (self.repo / "plugins/zunft/skills/x/scripts").mkdir(parents=True)
        shutil.copy(SCRIPT, self.repo / ".brain/scripts/mutate.sh")
        (self.repo / "plugins/zunft/skills/x/scripts/tracked.py").write_text("x = 1\n", encoding="utf-8")
        bin_dir.mkdir()
        self.fake_uv = bin_dir / "uv"
        self.write_uv("")
        self.env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init")

    def write_uv(self, body):
        # newline="\n": sh reads a \r as part of the command on Windows
        self.fake_uv.write_text(
            f'#!/bin/sh\necho "$*" >> "{self.called.as_posix()}"\n{body}', encoding="utf-8", newline="\n"
        )
        self.fake_uv.chmod(0o755)

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, check=True, env=self.env)

    def run_mutate(self):
        return subprocess.run(
            [SH, ".brain/scripts/mutate.sh"], cwd=self.repo, env=self.env, capture_output=True, text=True
        )

    def test_untracked_script_stops_before_uv(self):
        (self.repo / "plugins/zunft/skills/x/scripts/new.py").write_text("y = 2\n", encoding="utf-8")
        r = self.run_mutate()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("plugins/zunft/skills/x/scripts/new.py", r.stdout + r.stderr)
        self.assertFalse(self.called.exists(), "uv was called")

    def test_clean_tree_reaches_uv(self):
        r = self.run_mutate()
        self.assertTrue(self.called.exists(), r.stdout + r.stderr)

    def test_failing_baseline_stops_before_exec(self):
        # Only init and the git filter succeed: the unmutated suite fails in the copy.
        self.write_uv('case "$*" in *"cosmic-ray init"*|*cr-filter-git*) exit 0 ;; esac\nexit 1\n')
        r = self.run_mutate()
        self.assertNotEqual(r.returncode, 0)
        self.assertNotIn("cosmic-ray exec", self.called.read_text(encoding="utf-8"))

    def test_pragma_line_produces_no_mutant(self):
        # Real cosmic-ray from this venv; the fake uv drops `run --locked` and runs the rest.
        self.write_uv('shift 2\nexec "$@"\n')
        env_bin = Path(sys.executable).parent
        self.env["PATH"] = f"{self.fake_uv.parent}{os.pathsep}{env_bin}{os.pathsep}{os.environ['PATH']}"
        scripts = self.repo / "plugins/zunft/skills/x/scripts"
        (scripts / "tracked.py").write_text("x = 1 + 1  # pragma: no mutate: a test\n", encoding="utf-8")
        (scripts / "control.py").write_text("y = 1 + 1\n", encoding="utf-8")
        (self.repo / "pyproject.toml").write_text(
            "[cosmic-ray]\n"
            'module-path = "plugins/zunft/skills"\n'
            "timeout = 30.0\n"
            f"test-command = \"'{Path(sys.executable).as_posix()}' -c pass\"\n"
            '[cosmic-ray.distributor]\nname = "local"\n',
            encoding="utf-8",
        )
        self.git("add", ".")
        self.git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "pragma")
        r = subprocess.run(
            [SH, ".brain/scripts/mutate.sh", "all"], cwd=self.repo, env=self.env, capture_output=True, text=True
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        survived = [job for job in r.stdout.split("[job-id]") if "TestOutcome.SURVIVED" in job]
        # The control: a test command that never fails lets every mutant of the unmarked line survive.
        self.assertTrue(any("control.py" in s for s in survived), r.stdout)
        self.assertFalse(any("tracked.py" in s for s in survived), r.stdout)

    def test_mutate_sh_checks_out_with_lf(self):
        # Windows checks out CRLF by default, and sh then fails on `set -eu\r`.
        r = subprocess.run(
            ["git", "check-attr", "eol", "--", "mutate.sh"],
            cwd=SCRIPT.parent,
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertEqual(r.stdout.strip(), "mutate.sh: eol: lf")


if __name__ == "__main__":
    unittest.main()
