#!/usr/bin/env python3
"""Mark each finding line on stdin `in` or `out`: in when its <file>:<line> is a line <noted>..<branch> wrote.

Usage: fix_lines.py <noted head> <branch> < findings
"""

import re
import subprocess
import sys

HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")
# A path may open with "(" and a line number may end in ",;:)"; a path holds no ":", so x.py:12:5 is line 12.
LOCATION = re.compile(r"(?<![^\s(])([^\s(:]+):(\d+)(?![^\s,;:)])")


def written(noted, branch):
    """{path: {line numbers}} that the diff adds or changes on the branch side."""
    diff = subprocess.run(
        ["git", "-c", "core.quotePath=false", "diff", "-U0", "--no-color", "--no-ext-diff", f"{noted}..{branch}"],
        capture_output=True,
        encoding="utf-8",
    )
    if diff.returncode:
        sys.exit(diff.stderr.strip())
    lines, path = {}, None
    for line in diff.stdout.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        elif path and (m := HUNK.match(line)):
            start, count = int(m[1]), int(m[2] if m[2] is not None else 1)
            # A pure deletion (count 0) sits after line `start`: the lines on either side of it count as written.
            lines.setdefault(path, set()).update(range(start, start + count) if count else (start, start + 1))
    return lines


def main(args):
    if len(args) != 2:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        sys.exit(2)
    lines = written(*args)
    for finding in sys.stdin.read().splitlines():
        if finding.strip():
            # The `fix:` tag may cite another file first, so any written location places the finding; one with no
            # <file>:<line> cannot be placed in the round, so it counts as outside.
            inside = any(int(n) in lines.get(path, ()) for path, n in LOCATION.findall(finding))
            print(("in " if inside else "out ") + finding)


main(sys.argv[1:])
