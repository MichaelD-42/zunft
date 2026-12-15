export type Kind = "feature" | "defect";

export type Resume = { head: string; findings: string[] };

export type Item = {
  name: string;
  title: string;
  kind: Kind;
  doneWhen: string;
  spec: string;
  plan: string | null;
  source: string | null;
  resume: Resume | null;
  ruled: string | null;
  body: string;
};

export type ParseError = { name: string; error: string };

const KEYS = ["kind", "done when", "spec", "plan", "source", "resume", "ruled"] as const;
type Key = (typeof KEYS)[number];

/** A queue file: `# title`, header lines `key: value` up to the first blank line, then the body. */
export function parseItem(name: string, text: string): Item | ParseError {
  const fail = (line: number, why: string): ParseError => ({ name, error: `line ${line}: ${why}` });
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
    if (key === "resume" && !value.includes("; ")) return fail(n + 1, "resume needs `<head>; <findings>`");
  }
  for (const key of ["kind", "done when", "spec"] as const)
    if (!header.has(key)) return fail(n + 1, `missing header line "${key}:"`);
  const [head, ...findings] = header.get("resume")?.split("; ") ?? [];
  return {
    name,
    title: lines[0].slice(2).trim(),
    kind: header.get("kind") as Kind,
    doneWhen: header.get("done when")!,
    spec: header.get("spec")!,
    plan: header.get("plan") ?? null,
    source: header.get("source") ?? null,
    resume: head ? { head, findings } : null,
    ruled: header.get("ruled") ?? null,
    body: lines.slice(n + 1).join("\n"),
  };
}
