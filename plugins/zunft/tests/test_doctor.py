import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/work/scripts/doctor.py"


def run(root, *args, **extra):
    env = {**os.environ, "CLAUDE_PROJECT_DIR": str(root), **extra}
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args], timeout=30, capture_output=True, text=True, env=env, cwd=root
    )


class TempDirCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()


GIT_ID = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}


class DoctorTest(TempDirCase):
    """doctor prints one ok or missing line per factory prerequisite and always exits 0."""

    def setUp(self):
        super().setUp()
        self.home, self.bin = self.root / "home", self.root / "bin"
        self.bin.mkdir()
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.git("init", "-q")

    def git(self, *args, cwd=None):
        subprocess.run(
            ["git", *args], cwd=cwd or self.repo, env={**os.environ, **GIT_ID}, check=True, capture_output=True
        )

    def settings(self, plugins):
        p = self.home / ".claude/settings.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps({"enabledPlugins": plugins}), encoding="utf-8")

    def ready(self):
        """A repo that meets every prerequisite."""
        self.git("init", "-q", "--bare", str(self.root / "origin.git"), cwd=self.root)
        self.git("remote", "add", "origin", str(self.root / "origin.git"))
        self.git("commit", "-q", "--allow-empty", "-m", "x")
        self.git("push", "-q", "origin", "HEAD:main")
        wf = self.repo / ".github/workflows/ci.yml"
        wf.parent.mkdir(parents=True)
        wf.write_text(
            "jobs:\n  t:\n    steps:\n      - run: |\n          uv sync\n          uv run pytest -q\n", encoding="utf-8"
        )
        for name in ("gh", "gh.bat"):  # gh.bat: Windows finds commands by PATHEXT
            (self.bin / name).write_text("", encoding="utf-8")
            (self.bin / name).chmod(0o755)
        self.settings({"mattpocock-skills@claude-plugins-official": True, "ponytail@ponytail": True})
        self.installed({"mattpocock-skills@claude-plugins-official": ["1.3.1"], "ponytail@ponytail": ["5.3.3"]})

    def installed(self, versions, elsewhere=()):
        """User-scope installs of `versions`, plus local-scope ones in another project for each (key, version)."""
        p = self.home / ".claude/plugins/installed_plugins.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        plugins = {k: [{"scope": "user", "version": v} for v in vs] for k, vs in versions.items()}
        for k, v in elsewhere:
            plugins.setdefault(k, []).append({"scope": "local", "projectPath": str(self.root / "other"), "version": v})
        p.write_text(json.dumps({"version": 2, "plugins": plugins}), encoding="utf-8")

    def doctor(self, path=None, cwd=None, **env):
        path = path or str(self.bin) + os.pathsep + os.environ["PATH"]
        r = run(cwd or self.repo, HOME=str(self.home), USERPROFILE=str(self.home), PATH=path, **env)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.splitlines()

    def test_all_ok(self):
        self.ready()
        out = self.doctor()
        self.assertEqual(len(out), 6, out)
        for line in out:
            self.assertTrue(line.startswith("ok "), line)

    def test_missing_origin(self):
        out = self.doctor()
        self.assertEqual(len(out), 6, out)
        self.assertEqual(out[0], "missing origin remote: git remote add origin <url>")

    def test_origin_without_main_ref(self):
        self.git("remote", "add", "origin", str(self.root / "origin.git"))
        self.assertEqual(
            self.doctor()[0], "missing origin/main: git fetch origin (push main first if the remote is empty)"
        )

    def test_origin_main_ref_is_read_locally(self):
        self.ready()
        self.assertEqual(self.doctor()[0], "ok origin/main")
        # No network call: a remote that does not exist still passes on the ref from the last fetch.
        self.git("remote", "set-url", "origin", str(self.root / "gone.git"))
        self.assertEqual(self.doctor()[0], "ok origin/main")

    def test_ci_config_names_each_workflow(self):
        self.ready()
        self.assertEqual(self.doctor()[1], "ok CI config: .github/workflows/ci.yml")
        # Whether a workflow runs tests is not judged.
        (self.repo / ".github/workflows/lint.yml").write_text("jobs: {}\n", encoding="utf-8")
        self.assertEqual(self.doctor()[1], "ok CI config: .github/workflows/ci.yml, .github/workflows/lint.yml")

    def test_missing_ci_config(self):
        self.ready()
        shutil.rmtree(self.repo / ".github")
        self.assertEqual(self.doctor()[1], "missing CI config: add a .github/workflows/*.yml that runs the test suite")

    @unittest.skipIf(os.name == "nt", "PATH holding only git needs a symlink")
    def test_missing_gh(self):
        self.ready()
        bare = self.root / "bare"
        bare.mkdir()
        (bare / "git").symlink_to(shutil.which("git"))
        self.assertTrue(self.doctor(path=str(bare))[2].startswith("missing gh on PATH: "))

    def test_adds_worktrees_to_exclude_once(self):
        exclude = self.repo / ".git/info/exclude"
        before = exclude.read_text(encoding="utf-8")
        self.assertNotIn(".claude/worktrees/", before.splitlines())
        self.assertEqual(self.doctor()[3], "ok .claude/worktrees/ in .git/info/exclude")
        self.doctor()
        self.assertEqual(exclude.read_text(encoding="utf-8"), before + ".claude/worktrees/\n")

    def test_exclude_keeps_its_lines(self):
        exclude = self.repo / ".git/info/exclude"
        for old, new in (("foo", "foo\n.claude/worktrees/\n"), ("", ".claude/worktrees/\n")):
            with self.subTest(old=old):
                exclude.write_text(old, encoding="utf-8")
                self.doctor()
                self.assertEqual(exclude.read_text(encoding="utf-8"), new)
        shutil.rmtree(self.repo / ".git/info")
        self.assertEqual(self.doctor()[3], "ok .claude/worktrees/ in .git/info/exclude")
        self.assertEqual(exclude.read_text(encoding="utf-8"), ".claude/worktrees/\n")

    def test_unwritable_exclude_is_reported(self):
        exclude = self.repo / ".git/info/exclude"
        exclude.unlink()
        exclude.mkdir()  # writing to a directory fails on every platform
        self.assertEqual(
            self.doctor()[3],
            "missing .claude/worktrees/ in .git/info/exclude: add the line .claude/worktrees/ to .git/info/exclude",
        )

    def test_outside_a_git_repo(self):
        plain = self.root / "plain"
        plain.mkdir()
        out = self.doctor(cwd=plain)
        self.assertEqual(out[3], "missing .claude/worktrees/ in .git/info/exclude: run git init")

    def test_only_true_enables_a_plugin(self):
        for value in (1, "true"):
            with self.subTest(value=value):
                self.settings({"mattpocock-skills@claude-plugins-official": True, "ponytail@ponytail": value})
                self.assertTrue(self.doctor()[4].startswith("missing ponytail enabled"))

    def test_missing_plugins(self):
        self.ready()
        self.settings({"mattpocock-skills@claude-plugins-official": True, "ponytail@ponytail": False})
        line = self.doctor()[4]
        self.assertTrue(line.startswith("missing ponytail enabled in the Claude Code settings: "), line)
        (self.home / ".claude/settings.json").unlink()
        self.assertIn("missing mattpocock-skills, ponytail enabled", self.doctor()[4])

    def test_plugin_versions_as_tested(self):
        self.ready()
        self.assertEqual(self.doctor()[5], "ok mattpocock-skills 1.3.1, ponytail 5.3.3 as tested")

    def test_a_changed_plugin_version_is_named(self):
        # Spec 2026-12-13-dependency-pinning: an upstream release changes the protocol, so the loop shows it.
        self.ready()
        self.installed(
            {"mattpocock-skills@claude-plugins-official": ["1.3.1", "1.4.0"], "ponytail@ponytail": ["5.3.3"]}
        )
        line = self.doctor()[5]
        self.assertTrue(line.startswith("changed mattpocock-skills 1.3.1, 1.4.0 (tested 1.3.1): "), line)
        self.assertIn("TESTED", line)
        self.installed({"mattpocock-skills@claude-plugins-official": ["1.3.1"], "ponytail@ponytail": ["5.2.0"]})
        self.assertTrue(self.doctor()[5].startswith("changed ponytail 5.2.0 (tested 5.3.3): "))

    def test_only_this_repos_installs_count(self):
        # zunft's own install is local-scoped to urbar; another project's install says nothing about this repo.
        self.ready()
        tested = {"mattpocock-skills@claude-plugins-official": ["1.3.1"], "ponytail@ponytail": ["5.3.3"]}
        self.installed(tested, elsewhere=[("ponytail@ponytail", "9.9.9")])
        self.assertEqual(self.doctor()[5], "ok mattpocock-skills 1.3.1, ponytail 5.3.3 as tested")
        p = self.home / ".claude/plugins/installed_plugins.json"
        data = json.loads(p.read_text(encoding="utf-8"))
        data["plugins"]["ponytail@ponytail"] = [{"scope": "project", "projectPath": str(self.repo), "version": "9.9.9"}]
        p.write_text(json.dumps(data), encoding="utf-8")
        self.assertTrue(self.doctor()[5].startswith("changed ponytail 9.9.9 (tested 5.3.3): "))

    def test_a_plugin_enabled_in_the_repos_settings_counts(self):
        self.ready()
        self.settings({"mattpocock-skills@claude-plugins-official": True})
        for name in ("settings.json", "settings.local.json"):
            with self.subTest(name):
                local = self.repo / ".claude" / name
                local.parent.mkdir(exist_ok=True)
                local.write_text(json.dumps({"enabledPlugins": {"ponytail@ponytail": True}}), encoding="utf-8")
                self.assertEqual(self.doctor()[4], "ok mattpocock-skills, ponytail enabled in the Claude Code settings")
                local.unlink()

    def test_an_uninstalled_or_unreadable_plugin_is_left_to_the_enabled_line(self):
        self.ready()
        self.installed({"ponytail@ponytail": ["5.3.3"]})
        self.assertEqual(self.doctor()[5], "ok ponytail 5.3.3 as tested")
        (self.home / ".claude/plugins/installed_plugins.json").write_text("{", encoding="utf-8")
        self.assertEqual(self.doctor()[5], "ok no plugin versions to compare")

    def test_an_argument_prints_usage(self):
        r = run(self.repo, "extra")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual((r.stdout, r.stderr.strip()), ("", "usage: doctor.py"))

    def test_without_project_dir_checks_the_working_directory(self):
        plain = self.root / "plain"
        plain.mkdir()
        env = {k: v for k, v in os.environ.items() if k != "CLAUDE_PROJECT_DIR"}
        r = subprocess.run(
            [sys.executable, str(SCRIPT)], timeout=30, capture_output=True, text=True, env=env, cwd=plain
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.splitlines()[3], "missing .claude/worktrees/ in .git/info/exclude: run git init")


if __name__ == "__main__":
    unittest.main()
