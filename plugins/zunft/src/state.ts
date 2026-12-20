import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { STEPS, type At, type History } from "./route.ts";

/** `.zunft/state/<name>.json`: one item's progress, written after every step. */
export type State = {
  name: string;
  at: At;
  worktree: string;
  /** The builder's session, which the next build resumes. */
  sessionId: string | null;
  history: History;
};

/** One usage window, such as `five_hour` or `seven_day`, as last reported. `resetsAt` is in Unix seconds. */
export type Window = { utilization: number | null; resetsAt: number | null; status: "allowed" | "allowed_warning" | "rejected" };
/** `.zunft/state/usage`: every window by its name. */
export type Usage = Record<string, Window>;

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
// Stryker disable next-line ConditionalExpression: a string or number past this check still fails every hasOwn below
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const obj =
  (shape: Record<string, Check>): Check =>
  (v) =>
    isRecord(v) &&
    Object.keys(v).length === Object.keys(shape).length &&
    Object.entries(shape).every(([k, c]) => Object.hasOwn(v, k) && c(v[k]));

const finding = obj({
  reviewer: str,
  tag: oneOf("fix", "old-bug", "cosmetic"),
  file: str,
  line: nat,
  summary: str,
});
const why = obj({ kind: oneOf("needs-approval", "cap", "reviewer-failed", "ship-failed", "no-item"), step: oneOf(...STEPS), text: str });
const at: Check = (v) => {
  if (!isRecord(v)) return false;
  if (v.step === "build") return obj({ step: str, rejected: maybe(str) })(v);
  if (v.step === "stuck") return obj({ step: str, why })(v);
  if (v.step === "ship") return obj({ step: str, commit: str })(v);
  return obj({ step: oneOf("review") })(v);
};
const history = obj({ name: str, rounds: nat, open: list(finding), toFile: list(finding), reviewed: list(str), closing: maybe(str) });
const state = obj({ name: str, at, worktree: str, sessionId: maybe(str), history });

const window = obj({
  utilization: maybe((v) => typeof v === "number"),
  resetsAt: maybe((v) => typeof v === "number"),
  status: oneOf("allowed", "allowed_warning", "rejected"),
});
const usage: Check = (v) => isRecord(v) && Object.values(v).every(window);

function parse<T>(what: string, check: Check, json: string): T | StateError {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { error: `${what} is not JSON: ${(e as Error).message}` };
  }
  return check(raw) ? (raw as T) : { error: `${what} does not match its schema` };
}

/** A state with a step this version does not have, with 0.5.0's `records` or without 0.8.0's `reviewed` was written by an older zunft. */
export function parseState(json: string): State | StateError {
  const parsed = parse<State>("state", state, json);
  if (!("error" in parsed) || parsed.error !== "state does not match its schema") return parsed; // only valid JSON gets here
  const old = JSON.parse(json) as { at?: { step?: unknown }; records?: unknown; history?: unknown } | null;
  const step = old?.at?.step;
  const older = old?.records !== undefined || (isRecord(old?.history) && !Object.hasOwn(old.history, "reviewed")) || (typeof step === "string" && !(STEPS as readonly string[]).includes(step));
  return older ? { error: "state is from an older zunft: delete it to start the item over; its branch keeps the work" } : parsed;
}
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

export function alive(pid: number): boolean {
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
