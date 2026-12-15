// Built from parts, so this file's own diff carries no token for the scan to refuse.
const PATTERNS = ["sk-" + "ant-", "CLAUDE_CODE_OAUTH" + "_TOKEN=", "ANTHROPIC_API" + "_KEY="];

/** The first token pattern on a line the staged diff adds, or null. A match refuses the commit, with no override. */
export function findSecret(diff: string): string | null {
  for (const line of diff.split("\n"))
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const hit = PATTERNS.find((p) => line.includes(p));
      if (hit) return hit;
    }
  return null;
}
