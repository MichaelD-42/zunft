// Built from parts, so this file's own diff carries no token for the scan to refuse.
const PATTERNS = ["sk-" + "ant-", "CLAUDE_CODE_OAUTH" + "_TOKEN=", "ANTHROPIC_API" + "_KEY="];

/** `text` with every credential, or variable that names one, replaced, so that it passes the scan below. */
export const mask = (text: string) => PATTERNS.reduce((t, p) => t.replace(new RegExp(`${p}\\S*`, "g"), `${p.slice(0, -1)} ***`), text);

/** The first token pattern on a line the staged diff adds, or null. A match refuses the commit, with no override. */
export function findSecret(diff: string): string | null {
  for (const line of diff.split("\n"))
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const hit = PATTERNS.find((p) => line.includes(p));
      if (hit) return hit;
    }
  return null;
}
