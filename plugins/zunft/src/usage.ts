// The usage check: the latest `rate_limit_event` is kept in `.zunft/state/usage.json`, and the run pauses before a
// new item or round while the window is used past the threshold and has not reset.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseUsage, type Usage } from "./state.ts";

/** A pause for usage: the run saved its state and stops with this message, and never counts it as a failed round. */
export class Paused extends Error {}

/**
 * The fields of the SDK's `SDKRateLimitInfo` that the record keeps. `unifiedWindows` is not in the SDK's types, but every
 * event in this repo's logs (Claude Code 2.1.347) has the number there and not in `utilization`.
 */
export type RateLimitInfo = {
  status: Usage["status"];
  rateLimitType?: string;
  utilization?: number;
  resetsAt?: number;
  unifiedWindows?: Record<string, { utilization?: number }>;
};

const file = (dir: string) => join(dir, "usage.json");

/** The pause message, or null to run on. `now` is in milliseconds, `resetsAt` in Unix seconds. */
export function pausedBy(u: Usage | null, threshold: number, now: number): string | null {
  if (u === null || (u.resetsAt ?? 0) * 1000 <= now) return null;
  // Without a number, a warning is Claude's own word that the window is nearly used.
  const over = u.status === "rejected" || (u.utilization === null ? u.status === "allowed_warning" : u.utilization >= threshold);
  return over ? pauseMessage(u) : null;
}

/** `paused: usage <window> at <n>%, resets <time>`, with `?` for what the record does not hold. */
export function pauseMessage(u: Usage | null): string {
  const at = u?.utilization == null ? "?" : Math.round(u.utilization * 100);
  const resets = u?.resetsAt == null ? "?" : new Date(u.resetsAt * 1000).toISOString();
  return `paused: usage ${u?.rateLimitType ?? "?"} at ${at}%, resets ${resets}`;
}

/** The stored record; none, or one that does not parse, reads as null and the next event replaces it. */
export async function readUsage(dir: string): Promise<Usage | null> {
  let parsed;
  try {
    parsed = parseUsage(String(await readFile(file(dir))));
  } catch {
    return null;
  }
  return "error" in parsed ? null : parsed;
}

export async function recordUsage(dir: string, info: RateLimitInfo): Promise<Usage> {
  const utilization = info.utilization ?? info.unifiedWindows?.[String(info.rateLimitType)]?.utilization ?? null;
  const u: Usage = { rateLimitType: info.rateLimitType ?? null, utilization, resetsAt: info.resetsAt ?? null, status: info.status };
  await mkdir(dir, { recursive: true });
  // Its own temp file: reviewers run at the same time, and a shared one is renamed away under the second.
  const temp = `${file(dir)}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(u));
  await rename(temp, file(dir));
  return u;
}
