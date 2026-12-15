import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { STEPS, type At, type History } from "./route.ts";

/** `.zunft/state/<name>.json`: one item's progress, written after every step. */
export type State = {
  name: string;
  at: At;
  worktree: string;
  sessionId: string | null;
  /** The current round's Schaumeister records, Skill calls and denials; a new round starts them empty. */
  records: Rec[];
  skills: string[];
  denials: number;
  history: History;
  /** A ruling's requeue, kept from before its push so a crash replays the same requeue rather than asking again. */
  requeue: Requeue | null;
};

/** Soft drift the Schaumeister allows but writes down: an existing test file edited, or a file the plan does not list. */
export type Rec = { kind: "test-edit" | "unplanned"; path: string };

/** `.zunft/state/usage.json`: the latest `rate_limit_event`'s numbers. `resetsAt` is in Unix seconds. */
export type Usage = {
  rateLimitType: string | null;
  utilization: number | null;
  resetsAt: number | null;
  status: "allowed" | "allowed_warning" | "rejected";
};

/** The requeued queue file's text, the ruling and its follow-ups, for the item titled `title`. */
export type Requeue = { title: string; text: string; ruling: string; followUps: string[] };

export type StateError = { error: string };

// The state's schema: each check takes a parsed JSON value. An object must hold exactly its keys.
type Check = (v: unknown) => boolean;
const str: Check = (v) => typeof v === "string";
const nat: Check = (v) => Number.isInteger(v) && (v as number) >= 0;
const oneOf =
  (...values: unknown[]): Check =>
  (v) =>
    values.includes(v);
const maybe =
  (c: Check): Check =>
  (v) =>
    v === null || c(v);
const list =
  (c: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(c);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const obj =
  (shape: Record<string, Check>): Check =>
  (v) =>
    isRecord(v) &&
    Object.keys(v).length === Object.keys(shape).length &&
    Object.entries(shape).every(([k, c]) => Object.hasOwn(v, k) && c(v[k]));

const at: Check = (v) => {
  if (!isRecord(v)) return false;
  const fix = obj({ step: str, fixRound: oneOf(1, 2), from: str });
  if (v.step === "fix" || v.step === "fixCheck") return fix(v);
  if (v.step === "beschau") return obj({ step: str, fixRound: oneOf(0) })(v) || fix(v);
  if (v.step === "stuck") return obj({ step: str, why })(v);
  if (v.step === "close") return obj({ step: str, after: oneOf(...STEPS) })(v);
  return obj({ step: oneOf(...STEPS) })(v);
};
const finding = obj({
  reviewer: str,
  severity: oneOf("Critical", "Important", "Minor"),
  tag: oneOf("fix", "follow-up"),
  file: str,
  line: nat,
  summary: str,
});
const why = obj({
  kind: oneOf(
    "needs-approval",
    "no-progress",
    "findings",
    "reviewer-failed",
    "vetoes",
    "stale-worktree",
    "ship-failed",
    "malformed",
    "red-baseline",
  ),
  step: oneOf(...STEPS),
  text: str,
});
const history = obj({
  name: str,
  rounds: nat,
  fixRounds: nat,
  noProgress: nat,
  lastPassed: maybe(nat),
  reviewerFailures: (v) => isRecord(v) && Object.values(v).every(nat),
  vetoes: nat,
  veto: maybe(str),
  findings: list(finding),
  open: list(finding),
  followUps: list(finding),
  closing: maybe(str),
});
const state = obj({
  name: str,
  at,
  worktree: str,
  sessionId: maybe(str),
  records: list(obj({ kind: oneOf("test-edit", "unplanned"), path: str })),
  skills: list(str),
  denials: nat,
  history,
  requeue: maybe(obj({ title: str, text: str, ruling: str, followUps: list(str) })),
});

const usage = obj({
  rateLimitType: maybe(str),
  utilization: maybe((v) => typeof v === "number"),
  resetsAt: maybe((v) => typeof v === "number"),
  status: oneOf("allowed", "allowed_warning", "rejected"),
});

function parse<T>(what: string, check: Check, json: string): T | StateError {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { error: `${what} is not JSON: ${(e as Error).message}` };
  }
  return check(raw) ? (raw as T) : { error: `${what} does not match its schema` };
}

export const parseState = (json: string) => parse<State>("state", state, json);
export const parseUsage = (json: string) => parse<Usage>("usage", usage, json);

/** Atomic: a crash leaves either the old file or the new one, never half of one. */
export async function writeState(dir: string, s: State): Promise<void> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${s.name}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify(s, null, 2));
  await rename(`${file}.tmp`, file);
}

export async function readState(dir: string, name: string): Promise<State | StateError | null> {
  try {
    return parseState(String(await readFile(join(dir, `${name}.json`))));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Takes `<dir>/lock` for this process, or names the live pid that holds it. */
export async function acquireLock(dir: string): Promise<{ held: number } | null> {
  await mkdir(dir, { recursive: true });
  const lock = join(dir, "lock");
  try {
    await writeFile(lock, String(process.pid), { flag: "wx" });
    return null;
  } catch {
    // Held, or a stale lock: the holder's pid decides. Any other failure throws on the read below.
  }
  const pid = Number(String(await readFile(lock)));
  // shortcut: a dead holder's pid reused by an unrelated process keeps the lock held; remove the lock by hand then.
  if (pid > 0 && alive(pid)) return { held: pid };
  await writeFile(lock, String(process.pid));
  return null;
}

export async function releaseLock(dir: string): Promise<void> {
  await rm(join(dir, "lock"), { force: true });
}
