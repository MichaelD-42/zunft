/** `.zunft/config.json`, committed. It has no auth field: an unknown key is rejected. */
export type Config = {
  parallel: 1;
  reviewers: string[];
  beschauModel: string;
  noProgressRounds: number;
  maxFixRounds: 1 | 2;
  reviewerFailures: number;
  denialsPerRound: number;
  beschauVetoes: number;
  usageThreshold: number;
  tracker: "backlog";
  ci: string[];
  mutation: string | null;
};

export type ConfigError = { error: string };

export const DEFAULTS: Config = {
  parallel: 1,
  reviewers: ["mattpocock-skills:code-review", "code-review"],
  beschauModel: "haiku",
  noProgressRounds: 3,
  maxFixRounds: 2,
  reviewerFailures: 2,
  denialsPerRound: 3,
  beschauVetoes: 2,
  usageThreshold: 0.8,
  tracker: "backlog",
  ci: [],
  mutation: null,
};

const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 1;
const text = (v: unknown) => typeof v === "string" && v.length > 0;

/** Each key's check, with what it must be: the error names it. */
const VALID: { [K in keyof Config]: [(v: unknown) => boolean, string] } = {
  parallel: [(v) => v === 1, "1 (one item at a time)"],
  reviewers: [(v) => Array.isArray(v) && v.length > 0 && v.every(text), "a non-empty list of skill names"],
  beschauModel: [text, "a model name"],
  noProgressRounds: [count, "a whole number of at least 1"],
  maxFixRounds: [(v) => v === 1 || v === 2, "1 or 2"],
  reviewerFailures: [count, "a whole number of at least 1"],
  denialsPerRound: [count, "a whole number of at least 1"],
  beschauVetoes: [count, "a whole number of at least 1"],
  usageThreshold: [(v) => typeof v === "number" && v > 0 && v <= 1, "a number above 0, at most 1"],
  tracker: [(v) => v === "backlog", '"backlog"'],
  ci: [(v) => Array.isArray(v) && v.every(text), "a list of shell commands"],
  mutation: [(v) => v === null || text(v), "a shell command or null"],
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
