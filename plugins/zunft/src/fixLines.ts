// Port of the Python fix_lines.py, deleted at the cutover: which lines a fix round wrote, and whether a finding sits on one.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** path -> the line numbers a diff wrote on its new side. */
export type Written = Record<string, number[]>;

const HUNK = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/;
// A path may open with "(" and a line number may end in ",;:)"; a path holds no ":", so x.py:12:5 is line 12.
const LOCATION = /(?<![^\s(])([^\s(:]+):(\d+)(?![^\s,;:)])/g;

/** The lines `noted..branch` adds or changes on the branch side. */
export async function written(repo: string, noted: string, branch: string): Promise<Written> {
  const { stdout } = await promisify(execFile)(
    "git",
    ["-c", "core.quotePath=false", "diff", "-U0", "--no-color", "--no-ext-diff", `${noted}..${branch}`],
    { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 },
  );
  const lines: Written = {};
  let path: string | null = null;
  for (const line of stdout.split("\n")) {
    if (line.startsWith("+++ ")) path = line.startsWith("+++ b/") ? line.slice(6) : null;
    else if (path) {
      const m = HUNK.exec(line);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      // A pure deletion (count 0) sits after line `start`: the lines on either side of it count as written.
      const range = count ? Array.from({ length: count }, (_, i) => start + i) : [start, start + 1];
      (lines[path] ??= []).push(...range);
    }
  }
  return lines;
}

/** In when any `<file>:<line>` in the finding is a written line; one with no location cannot be placed, so it is out. */
export function placeFinding(finding: string, lines: Written): boolean {
  return [...finding.matchAll(LOCATION)].some(([, path, n]) => lines[path]?.includes(Number(n)));
}
