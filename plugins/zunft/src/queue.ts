export type Kind = "feature" | "defect";

export type Item = {
  name: string;
  title: string;
  kind: Kind;
  doneWhen: string;
  spec: string;
  plan: string | null;
  source: string | null;
  body: string;
};

export type ParseError = { name: string; error: string };

// `resume` and `ruled` belonged to the retired ruling: still accepted, so an older queue file parses, and ignored.
const KEYS = ["kind", "done when", "spec", "plan", "source", "resume", "ruled"] as const;
type Key = (typeof KEYS)[number];

/** A queue file: `# title`, header lines `key: value` up to the first blank line, then the body. */
export function parseItem(name: string, text: string): Item | ParseError {
  const fail = (line: number, why: string): ParseError => ({ name, error: `line ${line}: ${why}` });
  // It names the item's branch and worktree folder: git's rules for a branch, and no "/".
  if (!name || /^\.|\.\.|@\{|[\x00-\x20\x7f~^:?*[\\/]|\.$|\.lock$/.test(name))
    return { name, error: 'the file name must be one git takes in a branch name: no spaces or control characters, none of ~^:?*[\\/, no ".." or "@{", no dot at either end and no ".lock" at the end' };
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  if (!lines[0].startsWith("# ") || !lines[0].slice(2).trim()) return fail(1, "the first line must be the title, `# <title>`");
  const header = new Map<Key, string>();
  let n = 1;
  for (; n < lines.length && lines[n].trim(); n++) {
    const m = /^([a-z][a-z ]*): (.+)/.exec(lines[n]);
    if (!m) return fail(n + 1, "expected a header line `<key>: <value>`");
    const key = m[1] as Key;
    const value = m[2].trim();
    if (!KEYS.includes(key)) return fail(n + 1, `unknown header key "${m[1]}"`);
    if (header.has(key)) return fail(n + 1, `"${key}" given twice`);
    header.set(key, value);
    if (key === "kind" && value !== "feature" && value !== "defect") return fail(n + 1, `kind "${value}" is not feature or defect`);
  }
  for (const key of ["kind", "done when", "spec"] as const)
    if (!header.has(key)) return fail(n + 1, `missing header line "${key}:"`);
  return {
    name,
    title: lines[0].slice(2).trim(),
    kind: header.get("kind") as Kind,
    doneWhen: header.get("done when")!,
    spec: header.get("spec")!,
    plan: header.get("plan") ?? null,
    source: header.get("source") ?? null,
    body: lines.slice(n + 1).join("\n"),
  };
}
