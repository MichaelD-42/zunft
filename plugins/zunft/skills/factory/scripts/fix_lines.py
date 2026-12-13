#!/usr/bin/env python3
"""Mark each finding line on stdin `in` or `out`: in when its <file>:<line> is a line <noted>..<branch> wrote.

Usage: fix_lines.py <noted head> <branch> < findings
"""

import re
import subprocess
import sys

HUNK = re.compile(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@")
LOCATION = re.compile(r"(?<!\S)(\S+):(\d+)(?!\S)")


def written(noted, branch):
    """{path: {line numbers}} that the diff adds or changes on the branch side."""
    diff = subprocess.run(
        ["git", "diff", "-U0", "--no-color", "--no-ext-diff", f"{noted}..{branch}"],
        capture_output=True,
        encoding="utf-8",
    )
    if diff.returncode:
        sys.exit(diff.stderr.strip() or f"git diff {noted}..{branch} failed")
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
            m = LOCATION.search(finding)
            # A finding with no <file>:<line> cannot be placed in the round, so it counts as outside.
            inside = bool(m) and int(m[2]) in lines.get(m[1], ())
            print(("in " if inside else "out ") + finding)


main(sys.argv[1:])
