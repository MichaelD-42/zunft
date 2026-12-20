// The status page on 127.0.0.1: what the files in `.zunft/state/`, the queue and the backlog say right now. It only
// reads. `/` is the page, `/item` one item's side panel, `/state.json` the page's data.
import { readdir, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { basename, join } from "node:path";
import { read } from "./brain.ts";
import { DEFAULTS, parseConfig } from "./config.ts";
import { gitOps } from "./git.ts";
import { page, panel } from "./page.ts";
import { parseItem, type Item, type ParseError } from "./queue.ts";
import type { Step } from "./route.ts";
import { builds, readSessions, spent, type Build, type Session } from "./sessions.ts";
import { alive, parseState, type Usage } from "./state.ts";
import { readLines, type Line } from "./steps.ts";
import { backlog } from "./trackers/backlog.ts";
import { pausedBy, readUsage } from "./usage.ts";

/** A build with what the program decided after it; `line` is missing while it runs and for a run before 0.7.0. */
export type BuildView = Build & { line: Line | null; time: number; cost: number };

/** Everything the page shows of one item that has run. */
export type ItemView = {
  name: string;
  title: string;
  item: Item | ParseError | null;
  /** The step it is at; null once it ended. */
  step: Step | null;
  builds: BuildView[];
  sessions: Session[];
  /** The lines since the item was last picked: how it got to where it is. */
  path: Line[];
  time: number;
  cost: number;
  /** A session that has not reported its cost yet. */
  open: boolean;
  closing: { at: string; text: string; result: "shipped" | "stuck" | "closed" } | null;
};

export type Status = {
  /** `stopped`: an item is in progress, but no run is going. */
  run: "running" | "paused" | "stopped" | "idle";
  paused: string | null;
  usage: Usage;
  threshold: number;
  reviewers: string[];
  now: number;
  current: ItemView | { name: string; error: string } | null;
  backlog: string[];
  queue: (Item | ParseError)[];
  /** The last ten that ended, stuck ones first. */
  done: ItemView[];
};

const DONE = 10;

/** The time from each pick to its end; `until` ends the last one when no closing line does. */
function elapsed(lines: Line[], sessions: Session[], until: number): number {
  if (!lines.length) return sessions.length ? until - sessions[0].started : 0; // a run before 0.7.0
  const times = lines.map((l) => Date.parse(l.at));
  const picks = lines.flatMap((l, i) => (i === 0 || l.step === null ? [i] : []));
  return picks.reduce((sum, start, p) => {
    const end = (picks[p + 1] ?? lines.length) - 1;
    return sum + (p === picks.length - 1 && lines[end].closing === undefined ? until : times[end]) - times[start];
  }, 0);
}

/** `step` is where the state file says the item is; `now` is null when no run is going on. */
async function itemView(dir: string, name: string, step: Step | null, now: number | null): Promise<ItemView> {
  const [lines, sessions] = await Promise.all([readLines(dir, name), readSessions(dir, name)]);
  const ended = Math.max(0, ...sessions.map((s) => s.last), ...lines.map((l) => Date.parse(l.at)));
  const all = builds(sessions);
  const decisions = lines.filter((l) => l.step === "build");
  const views = all.map((b, i): BuildView => {
    const next = all[i + 1]?.builder.started ?? Infinity;
    const line = decisions.findLast((l) => Date.parse(l.at) >= b.builder.started && Date.parse(l.at) < next) ?? null;
    const last = Math.max(...b.sessions.map((s) => s.last), line ? Date.parse(line.at) : 0);
    const running = now !== null && i === all.length - 1 && (step === "build" || step === "review");
    return { ...b, line, time: (running ? now : last) - b.sessions[0].started, cost: spent(b.sessions) };
  });
  const picked = lines.findLastIndex((l) => l.step === null);
  const item = lines[picked]?.item ?? null;
  const last = lines.at(-1);
  const text = last?.closing;
  return {
    name,
    title: item && "title" in item ? item.title : name,
    item,
    step,
    builds: views,
    sessions,
    path: lines.slice(Math.max(picked, 0)),
    time: elapsed(lines, sessions, now ?? ended),
    cost: spent(sessions),
    open: sessions.some((s) => s.cost === null),
    closing: last && text !== undefined ? { at: last.at, text, result: /^\S+ shipped /.test(text) ? "shipped" : /^\S+ closed:/.test(text) ? "closed" : "stuck" } : null,
  };
}

/** The items whose log changed last, newest first: enough of them to fill the list. */
async function ended(dir: string, skip: Set<string>): Promise<ItemView[]> {
  const logs = join(dir, "log");
  const names = (await readdir(logs).catch(() => [] as string[])).filter((n) => !skip.has(n));
  const dated = await Promise.all(names.map(async (n) => ({ n, at: await stat(join(logs, n, "steps.jsonl")).then((s) => s.mtimeMs, () => 0) })));
  const newest = dated.filter((d) => d.at).sort((a, b) => b.at - a.at).slice(0, DONE);
  const views = await Promise.all(newest.map((d) => itemView(dir, d.n, null, null)));
  return views.filter((v) => v.closing).sort((a, b) => Number(b.closing!.result === "stuck") - Number(a.closing!.result === "stuck"));
}

/** What the loop works from: the files on origin/main as of the last fetch or push. Without that branch, the checkout's. */
async function onMain(repo: string): Promise<{ text: (path: string) => Promise<string | null>; queue: (Item | ParseError)[] }> {
  // One commit for every read: a push in between would mix two queues.
  const commit = await gitOps.head(repo, "origin/main").catch(() => null);
  if (commit === null) return { text: (path) => read(join(repo, path)), queue: await backlog.listReady(repo) };
  const show = (path: string) => gitOps.run(repo, "show", `${commit}:${path}`);
  const paths = (await gitOps.run(repo, "ls-tree", "--name-only", commit, ".brain/queue/")).split("\n").filter((p) => p.endsWith(".md"));
  const items = paths.map(async (p) => parseItem(basename(p, ".md"), await show(p)));
  return { text: (path) => show(path).catch(() => null), queue: await Promise.all(items) };
}

export async function statusData(repo: string, clock: () => Date): Promise<Status> {
  const dir = join(repo, ".zunft", "state");
  const now = clock().getTime();
  const main = await onMain(repo);
  // Stryker disable next-line StringLiteral: no config and a config that does not parse both give the defaults
  const config = parseConfig((await main.text(".zunft/config.json")) ?? "{}");
  const { usageThreshold: threshold, reviewers } = "error" in config ? DEFAULTS : config;
  const usage = (await readUsage(dir)) ?? {};
  const paused = pausedBy(usage, threshold, now);
  const lock = Number(await read(join(dir, "lock")));
  const live = lock > 0 && alive(lock); // no lock file reads as 0, which would ask for this process's own group
  // `<name>.json.tmp` is a write in flight: the rename makes it whole, so only `.json` files are read.
  const file = (await readdir(dir).catch(() => [] as string[])).find((f) => f.endsWith(".json"));
  const text = file ? await read(join(dir, file)) : null; // null: the item ended since the listing
  const state = text === null ? null : parseState(text);
  const current = !state ? null : "error" in state ? { name: file!.slice(0, -5), error: state.error } : await itemView(dir, state.name, state.at.step, live ? now : null);
  const queued = main.queue.filter((i) => i.name !== current?.name);
  return {
    run: live ? "running" : paused ? "paused" : current ? "stopped" : "idle",
    paused,
    usage,
    threshold,
    reviewers,
    now,
    current,
    backlog: ((await main.text(".brain/backlog.md")) ?? "").split(/\r?\n/).flatMap((l) => (l.startsWith("- [ ] ") ? [l.slice(6)] : [])),
    queue: queued,
    // One that is queued again waits there.
    done: await ended(dir, new Set([...queued.map((i) => i.name), ...(current ? [current.name] : [])])),
  };
}

/** Listens on 127.0.0.1 only; `port` 0 picks a free one. No file is served by its path. */
export async function serve(repo: string, port: number, clock: () => Date): Promise<Server> {
  const server = createServer(async (req, res) => {
    const send = (code: number, type: string, body: string) => void res.writeHead(code, { "content-type": `${type}; charset=utf-8` }).end(body);
    // A website can point its own name at 127.0.0.1 and have the browser read the page for it.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) return send(403, "text/plain", "wrong Host header");
    const url = new URL(`http://127.0.0.1${req.url}`);
    if (!["/", "/item", "/state.json"].includes(url.pathname)) return res.writeHead(404).end();
    if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
    try {
      const s = await statusData(repo, clock);
      if (url.pathname === "/") send(200, "text/html", page(s));
      else if (url.pathname === "/item") send(200, "text/html", panel(s, url.searchParams.get("name") ?? "", url.searchParams.get("doc") ?? ""));
      else send(200, "application/json", JSON.stringify(s));
    } catch (e) {
      send(500, "text/plain", (e as Error).message);
    }
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return server;
}

