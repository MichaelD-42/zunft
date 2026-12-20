// What the status page knows of an item's sessions: each file in `.zunft/state/log/<name>/` read into a Session, and
// the sessions put together into builds.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ReviewReport, RoundReport } from "./agent.ts";
import { parseReport } from "./schemas.ts";
import { jsonLines } from "./steps.ts";

type Reports = { round: RoundReport | null; review: ReviewReport | null };

export type Session = {
  /** The log file's name without its number: `build`, `ship` or `review-<reviewer>`. */
  step: string;
  /** Times of the first and the last message, in milliseconds. */
  started: number;
  last: number;
  id: string;
  /** The session answered; until then it runs, or was cut off. */
  ended: boolean;
  /** What this file's work cost; null until the session ends, when it reports its cost. */
  cost: number | null;
  /** The report of a build or a review; null without one that fits its schema. */
  round: Reports["round"];
  review: Reports["review"];
  /** The agent's latest message and tool call. */
  text: string | null;
  tool: string | null;
};

type Message = {
  type?: string;
  timestamp?: string;
  session_id?: string;
  total_cost_usd?: number;
  structured_output?: unknown;
  message?: { content?: { type: string; text?: string; name?: string; input?: Record<string, unknown> }[] };
};

function report<K extends "round" | "review">(kind: K, value: unknown): Reports[K] {
  try {
    return parseReport(kind, value) as Reports[K];
  } catch {
    return null;
  }
}

/** `total` is what the Claude session has cost so far, the files before this one that share it included. */
type Parsed = Omit<Session, "cost"> & { total: number | null };

/** `modified` stands in for the times of a file that has no message with a time yet. */
export function parseSession(step: string, text: string, modified: number): Parsed {
  const s: Parsed = { step, started: modified, last: modified, id: "", ended: false, total: null, round: null, review: null, text: null, tool: null };
  const times: number[] = [];
  for (const m of jsonLines(text) as Message[]) {
    s.id = m.session_id ?? s.id;
    if (m.timestamp) times.push(Date.parse(m.timestamp));
    if (m.type === "result") {
      s.ended = true;
      s.total = m.total_cost_usd ?? null;
      if (step === "build") s.round = report("round", m.structured_output);
      if (step.startsWith("review-")) s.review = report("review", m.structured_output);
    }
    if (m.type !== "assistant") continue;
    for (const b of m.message?.content ?? []) {
      if (b.type === "text" && b.text?.trim()) s.text = b.text.trim();
      if (b.type === "tool_use" && b.name !== "StructuredOutput") {
        const { description, file_path, skill, pattern } = b.input ?? {};
        s.tool = [b.name, description ?? file_path ?? skill ?? pattern].filter(Boolean).join(": ");
      }
    }
  }
  if (times.length) [s.started, s.last] = [times[0], times.at(-1)!];
  return s;
}

/** Files are only ever appended to, so one of the same size is unchanged. */
const cache = new Map<string, { size: number; parsed: Parsed }>();

async function parsed(path: string, step: string): Promise<Parsed> {
  const { size, mtimeMs } = await stat(path);
  const known = cache.get(path);
  if (known?.size === size) return known.parsed;
  const fresh = parseSession(step, await readFile(path, "utf8"), mtimeMs);
  cache.set(path, { size, parsed: fresh });
  return fresh;
}

/** An item's sessions in the order they started. */
export async function readSessions(dir: string, name: string): Promise<Session[]> {
  const logs = join(dir, "log", name);
  const files = (await readdir(logs).catch(() => [] as string[])).flatMap((f) => {
    const m = /^(build|ship|review-.+)-\d+\.jsonl$/.exec(f);
    return m ? [parsed(join(logs, f), m[1])] : [];
  });
  const sorted = (await Promise.all(files)).sort((a, b) => a.started - b.started);
  // A resumed session reports its total from its first message on, so each file's own cost is what it added.
  const totals = new Map<string, number>();
  return sorted.map(({ total, ...s }) => {
    if (total === null) return { ...s, cost: null };
    const before = totals.get(s.id) ?? 0;
    totals.set(s.id, total);
    return { ...s, cost: total - before };
  });
}

/** The sum of what the sessions have reported. */
export const spent = (sessions: Session[]) => sessions.reduce((sum, s) => sum + (s.cost ?? 0), 0);

/** One build and the reviews that followed it, by their session's `step`; a repeated review replaces the one before. */
export type Build = { builder: Session; reviews: Map<string, Session>; sessions: Session[] };

/** A build session starts a new build, unless the one before it was cut off: then it is the same build, begun again. */
export function builds(sessions: Session[]): Build[] {
  const out: Build[] = [];
  for (const s of sessions) {
    const now = out.at(-1);
    if (s.step === "build" && (!now || now.builder.ended)) out.push({ builder: s, reviews: new Map(), sessions: [s] });
    else if (now && s.step !== "ship") {
      now.sessions.push(s);
      if (s.step === "build") now.builder = s;
      else now.reviews.set(s.step, s);
    }
  }
  return out;
}
