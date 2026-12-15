// `node src/cli.ts serve`: a read-only page on 127.0.0.1 showing the run, the queue, the open backlog and today's
// journal. Every request reads the files afresh; nothing is cached and nothing is written.
import { readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { read } from "./brain.ts";
import { DEFAULTS, parseConfig } from "./config.ts";
import { parseState } from "./state.ts";
import { backlog } from "./trackers/backlog.ts";
import { pausedBy, readUsage } from "./usage.ts";

export type RunItem = { name: string; step: string; round: number; fixRound: number; denials: number; veto: string | null };

export type Status = {
  today: string;
  /** The pid in the lock file, as written. */
  lock: string | null;
  paused: string | null;
  run: (RunItem | { name: string; error: string })[];
  queue: ({ name: string; title: string; kind: string } | { name: string; error: string })[];
  backlog: string[];
  journal: string[];
};

const lines = (text: string | null, prefix: string) =>
  text?.split(/\r?\n/).flatMap((l) => (l.startsWith(prefix) ? [l.slice(prefix.length)] : [])) ?? [];

// The page puts file text only between tags, never in an attribute, so quotes need no escape.
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

const list = (items: string[]) => (items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "<p>none</p>");

function page(s: Status): string {
  const run = s.run.map((r) =>
    "error" in r
      ? `${esc(r.name)}: <em>${esc(r.error)}</em>`
      : `${esc(r.name)}: ${esc(r.step)}, round ${r.round}, fix round ${r.fixRound}, denials ${r.denials}, Beschau veto: ${esc(r.veto ?? "none")}`,
  );
  const queue = s.queue.map((q) => ("error" in q ? `${esc(q.name)}: <em>${esc(q.error)}</em>` : `${esc(q.name)}: ${esc(q.title)} (${esc(q.kind)})`));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>zunft status</title></head>
<body>
<h1>zunft status, ${esc(s.today)}</h1>
<h2>Run</h2>
<p>lock: ${esc(s.lock ?? "free")}</p>
<p>${esc(s.paused ?? "not paused")}</p>
${list(run)}
<h2>Queue</h2>
${list(queue)}
<h2>Backlog</h2>
${list(s.backlog.map(esc))}
<h2>Journal</h2>
${list(s.journal.map(esc))}
</body></html>
`;
}

/** Listens on 127.0.0.1 only; `port` 0 picks a free one. Two routes and no file served by path. */
export async function serve(repo: string, port: number, clock: () => Date): Promise<Server> {
  const server = createServer(async (req, res) => {
    const route = req.url === "/" ? "html" : req.url === "/state.json" ? "json" : null;
    if (!route) return res.writeHead(404).end();
    if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
    try {
      const s = await statusData(repo, clock);
      if (route === "json") res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(s));
      else res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page(s));
    } catch (e) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end((e as Error).message);
    }
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return server;
}

export async function statusData(repo: string, clock: () => Date): Promise<Status> {
  const dir = join(repo, ".zunft", "state");
  const now = clock();
  const today = now.toISOString().slice(0, 10);
  // `<name>.json.tmp` is a write in flight: the rename makes it whole, so only `.json` files are read.
  // Stryker disable next-line MethodExpression: the test's file systems list in name order already; others need the sort
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".json") && f !== "usage.json").sort();
  const run = await Promise.all(
    files.map(async (f) => {
      // Stryker disable next-line StringLiteral: a file removed since the listing reads as any text that is not JSON
      const s = parseState((await read(join(dir, f))) ?? "");
      if ("error" in s) return { name: f.slice(0, -5), error: s.error };
      const h = s.history;
      return { name: s.name, step: s.at.step, round: h.rounds, fixRound: h.fixRounds, denials: s.denials, veto: h.veto };
    }),
  );
  // Stryker disable next-line StringLiteral: no config and a config that does not parse both give the defaults
  const config = parseConfig((await read(join(repo, ".zunft", "config.json"))) ?? "{}");
  const threshold = "error" in config ? DEFAULTS.usageThreshold : config.usageThreshold;
  return {
    today,
    lock: await read(join(dir, "lock")),
    paused: pausedBy(await readUsage(dir), threshold, now.getTime()),
    run,
    queue: (await backlog.listReady(repo)).map((i) => ("error" in i ? i : { name: i.name, title: i.title, kind: i.kind })),
    backlog: lines(await read(join(repo, ".brain", "backlog.md")), "- [ ] "),
    journal: lines(await read(join(repo, ".brain", "journal", `${today}.md`)), "## "),
  };
}
