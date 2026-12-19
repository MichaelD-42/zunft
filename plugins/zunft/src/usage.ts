// The usage check: each usage window's latest numbers are kept in `.zunft/state/usage`, and the run pauses before a
// new item or round while one is used past the threshold and has not reset.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseUsage, type Usage, type Window } from "./state.ts";

/** A pause for usage: the run saved its state and stops with this message, and never counts it as a failed round. */
export class Paused extends Error {}

/**
 * The fields of the SDK's `SDKRateLimitInfo` that the record reads. `unifiedWindows` is undocumented, so it may be missing
 * or malformed; but every event in this repo's logs (Claude Code 2.1.347) has its numbers there, not in `utilization`.
 */
export type RateLimitInfo = { status: Window["status"]; rateLimitType?: string; utilization?: number; resetsAt?: number; unifiedWindows?: unknown };

// No `.json`: that would be the state of an item named "usage".
const file = (dir: string) => join(dir, "usage");

/** A refusal is past any threshold, and so is a warning without a number: Claude's own word that the window is nearly used. */
const past = (w: Window, threshold: number) =>
  w.status === "rejected" || (w.utilization === null ? w.status === "allowed_warning" : w.utilization >= threshold);

/** The message for the window that blocks longest, or null to run on. `now` is in milliseconds, `resetsAt` in Unix seconds. */
export function pausedBy(u: Usage | null, threshold: number, now: number): string | null {
  const resets = (w: Window) => (w.resetsAt ?? 0) * 1000;
  const blocking = Object.entries(u ?? {}).filter(([, w]) => past(w, threshold) && resets(w) > now);
  const [last] = blocking.sort(([, a], [, b]) => resets(b) - resets(a));
  return last ? pauseMessage(...last) : null;
}

/** `paused: usage <window> at <n>%, resets <time>`, with `?` for what is not known. */
export function pauseMessage(name: string, w: Window | null): string {
  const at = w?.utilization == null ? "?" : Math.round(w.utilization * 100);
  const resets = w?.resetsAt == null ? "?" : new Date(w.resetsAt * 1000).toISOString();
  return `paused: usage ${name} at ${at}%, resets ${resets}`;
}

function parsed(text: string): Usage | null {
  const u = parseUsage(text);
  return "error" in u ? null : (u as Usage);
}

/** The stored record; none, or one that does not parse, reads as null and the next event replaces it. */
// Stryker disable next-line StringLiteral: JSON.parse reads a Buffer as UTF-8 too
export const readUsage = (dir: string): Promise<Usage | null> => readFile(file(dir), "utf8").then(parsed, () => null);

/** The undocumented windows, as far as each can be read. */
function nested(windows: unknown): Usage {
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const out: Usage = {};
  for (const [name, v] of Object.entries(windows ?? {})) {
    if (typeof v !== "object" || v === null) continue;
    const { utilization, resetsAt, status } = v as Record<string, unknown>;
    out[name] = { utilization: num(utilization), resetsAt: num(resetsAt), status: status === "rejected" || status === "allowed_warning" ? status : "allowed" };
  }
  return out;
}

/** Stores the event's windows beside those it does not name, and gives the one it is about. Without a wait in between, as reviewers run at the same time. */
export function recordUsage(dir: string, info: RateLimitInfo): [string, Window] {
  const windows = nested(info.unifiedWindows);
  const name = info.rateLimitType ?? "?";
  const about: Window = {
    utilization: info.utilization ?? windows[name]?.utilization ?? null,
    resetsAt: info.resetsAt ?? windows[name]?.resetsAt ?? null,
    status: info.status,
  };
  mkdirSync(dir, { recursive: true });
  let old: Usage | null = null;
  try {
    // Stryker disable next-line StringLiteral: JSON.parse reads a Buffer as UTF-8 too
    old = parsed(readFileSync(file(dir), "utf8"));
  } catch {}
  writeFileSync(`${file(dir)}.tmp`, JSON.stringify({ ...old, ...windows, [name]: about }));
  renameSync(`${file(dir)}.tmp`, file(dir));
  return [name, about];
}
