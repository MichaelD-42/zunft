/** `.zunft/config.json`, committed. It has no auth field: an unknown key is rejected. */
export type Config = {
  reviewers: string[];
  /** Build sessions per item, the first included; the next one would go to stuck instead. */
  maxRounds: number;
  usageThreshold: number;
  tracker: "backlog" | "github";
  /** The gate: run in the worktree after every build, and on the fresh worktree before the first. */
  ci: string[];
  /** Globs, relative to the worktree, that no agent may write. */
  protectedPaths: string[];
  /** The GitHub tracker's labels. */
  labels: { readyForAgent: string; needsTriage: string };
};

export type ConfigError = { error: string };

export const DEFAULTS: Config = {
  reviewers: ["mattpocock-skills:code-review", "code-review"],
  maxRounds: 4,
  usageThreshold: 0.8,
  tracker: "backlog",
  ci: [],
  protectedPaths: [".github/**"],
  labels: { readyForAgent: "ready-for-agent", needsTriage: "needs-triage" },
};

const text = (v: unknown) => typeof v === "string" && v.length > 0;
const texts = (v: unknown) => Array.isArray(v) && v.every(text);

/** Each key's check, with what it must be: the error names it. */
const VALID: { [K in keyof Config]: [(v: unknown) => boolean, string] } = {
  reviewers: [(v) => texts(v) && (v as string[]).length > 0, "a non-empty list of skill names"],
  maxRounds: [(v) => Number.isInteger(v) && (v as number) >= 1, "a whole number of at least 1"],
  usageThreshold: [(v) => typeof v === "number" && v > 0 && v <= 1, "a number above 0, at most 1"],
  tracker: [(v) => v === "backlog" || v === "github", '"backlog" or "github"'],
  ci: [texts, "a list of shell commands"],
  protectedPaths: [texts, "a list of path patterns"],
  labels: [
    (v) => v !== null && Object.keys(v as object).sort().join() === "needsTriage,readyForAgent" && Object.values(v as object).every(text),
    "{readyForAgent, needsTriage}, each a label name",
  ],
};

export function parseConfig(json: string): Config | ConfigError {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { error: `config.json is not JSON: ${(e as Error).message}` };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "config.json must be an object" };
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(VALID, key)) return { error: `config.json: unknown key "${key}"` };
    const [ok, want] = VALID[key as keyof Config];
    if (!ok(value)) return { error: `config.json: "${key}" must be ${want}` };
  }
  return { ...DEFAULTS, ...(raw as Partial<Config>) };
}
