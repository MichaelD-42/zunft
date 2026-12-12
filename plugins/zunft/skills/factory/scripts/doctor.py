#!/usr/bin/env python3
"""Check the factory's prerequisites: one `ok <what>` or `missing <what>: <fix>` line each. Always exits 0."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


def lines(path):
    # Explicit: the default follows the locale, which is cp1252 on Windows.
    return path.read_text(encoding="utf-8").splitlines() if path.is_file() else []


def joined(old, new):
    """`new` appended to `old` on a line of its own."""
    return old + ("\n" if old and not old.endswith("\n") else "") + new


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, capture_output=True, encoding="utf-8")


def remote_check(root):
    # Local only: the ref from the last fetch, so no network call, ssh prompt or leftover process.
    if git(root, "remote", "get-url", "origin").returncode:
        return False, "origin remote", "git remote add origin <url>"
    has_main = not git(root, "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main").returncode
    return has_main, "origin/main", "git fetch origin (push main first if the remote is empty)"


def ci_check(root):
    # Not judged whether a workflow runs the tests: the factory runs every command in it.
    workflows = sorted(p.relative_to(root).as_posix() for p in (root / ".github/workflows").glob("*.yml"))
    what = f"CI config: {', '.join(workflows)}" if workflows else "CI config"
    return bool(workflows), what, "add a .github/workflows/*.yml that runs the test suite"


def exclude_check(root):
    """Local and reversible, so doctor adds the line instead of reporting it missing."""
    what = ".claude/worktrees/ in .git/info/exclude"
    r = git(root, "rev-parse", "--git-path", "info/exclude")
    if r.returncode:
        return False, what, "run git init"
    exclude = root / r.stdout.strip()
    try:
        if ".claude/worktrees/" not in lines(exclude):
            exclude.parent.mkdir(exist_ok=True)
            old = exclude.read_text(encoding="utf-8") if exclude.exists() else ""
            exclude.write_text(joined(old, ".claude/worktrees/\n"), encoding="utf-8")
    except (OSError, ValueError):  # ValueError: an exclude file that is not UTF-8
        return False, what, "add the line .claude/worktrees/ to .git/info/exclude"
    return True, what, ""


def plugins_check():
    try:
        enabled = json.loads((Path.home() / ".claude/settings.json").read_text(encoding="utf-8")).get(
            "enabledPlugins", {}
        )
    except (OSError, ValueError, AttributeError):
        enabled = {}
    on = {k.partition("@")[0] for k, v in enabled.items() if v is True} if isinstance(enabled, dict) else set()
    off = [n for n in ("mattpocock-skills", "ponytail") if n not in on]
    what = f"{', '.join(off) or 'mattpocock-skills, ponytail'} enabled in ~/.claude/settings.json"
    return not off, what, "install and enable with /plugin"


def doctor(root):
    """One line per prerequisite of the factory: `ok <what>` or `missing <what>: <fix>`. Always exits 0."""
    gh = bool(shutil.which("gh")), "gh on PATH", "install the GitHub CLI (https://cli.github.com), then gh auth login"
    for passed, what, fix in (remote_check(root), ci_check(root), gh, exclude_check(root), plugins_check()):
        print(f"ok {what}" if passed else f"missing {what}: {fix}")


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit("usage: doctor.py")
    doctor(Path(os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()))
