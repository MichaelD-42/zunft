// `node src/cli.ts serve`: a read-only page on 127.0.0.1 showing the run, the queue, the open backlog and today's
// journal. Every request reads the files afresh; nothing is cached and nothing is written.
import { readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { read } from "./brain.ts";
import { DEFAULTS, parseConfig } from "./config.ts";
import { STEPS } from "./route.ts";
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

// Stryker disable next-line StringLiteral: the stylesheet is presentation; a test on its text would pin every rule
const CSS = `
:root{--bg:#0e1116;--panel:#151a21;--line:#252c36;--text:#d9dee5;--dim:#7c8693;--ember:#ff8a3d;--ok:#3fb68b;--warn:#e8b339;--err:#ef5b5b}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
header{display:flex;align-items:center;gap:28px;padding:18px 28px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#141920,#0e1116)}
.brand{font-weight:700;font-size:20px;letter-spacing:.02em}
.brand span{color:var(--ember)}
.date{color:var(--dim)}
.lights{display:flex;gap:22px;margin-left:auto}
.light{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--dim)}
.light b{color:var(--text);font-weight:600}
.dot{width:10px;height:10px;border-radius:50%;background:var(--dim)}
.dot.ok{background:var(--ok);box-shadow:0 0 8px var(--ok)}
.dot.busy{background:var(--ember);box-shadow:0 0 10px var(--ember)}
.dot.err{background:var(--err);box-shadow:0 0 10px var(--err)}
.alert{margin:16px 28px 0;padding:12px 16px;border:1px solid var(--warn);border-left-width:4px;border-radius:6px;background:#2a2312;color:var(--warn)}
main{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:18px;padding:18px 28px 28px}
section{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:16px 18px}
h2{margin:0 0 12px;font-size:13px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);display:flex;justify-content:space-between}
h2 b{color:var(--text)}
.flight{grid-row:span 2}
.item{border:1px solid var(--line);border-radius:6px;padding:14px;margin-bottom:12px;background:#11161c}
.item h3{margin:0 0 10px;font-size:16px;display:flex;gap:10px;align-items:baseline}
.item h3 small{color:var(--ember);font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.track{display:flex;gap:3px;margin-bottom:12px}
.step{flex:1;min-width:0;padding-top:8px;border-top:4px solid var(--line);font-size:11px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.step.done{border-color:#4a5563;color:#9aa4b1}
.step.now{border-color:var(--ember);color:var(--ember);font-weight:700}
.step.stuck{border-color:var(--err);color:var(--err);font-weight:700}
.stats{display:flex;gap:22px;flex-wrap:wrap;font-size:13px;color:var(--dim)}
.stats b{display:block;font-size:20px;color:var(--text);font-weight:600}
.veto{margin-top:10px;font-size:13px;color:var(--warn)}
.bad{color:var(--err)}
ul{list-style:none;margin:0;padding:0}
li{padding:8px 0;border-top:1px solid var(--line)}
li:first-child{border-top:0}
.next{color:var(--ember);font-weight:600}
.tag{display:inline-block;margin-left:8px;padding:1px 6px;border:1px solid var(--line);border-radius:3px;font-size:11px;color:var(--dim);text-transform:uppercase;letter-spacing:.05em}
.name{color:var(--dim);margin-right:8px}
.empty{color:var(--dim)}
.scroll{max-height:320px;overflow:auto}
`;

const empty = (text: string) => `<p class="empty">${text}</p>`;

/** The item's place on the loop: every step before the current one done, the current one lit. */
function track(step: string): string {
  const at = STEPS.indexOf(step as (typeof STEPS)[number]);
  return `<div class="track">${STEPS.map((name, i) => {
    const cls = i < at ? "done" : i > at ? "" : step === "stuck" ? "stuck" : "now";
    return `<div class="step ${cls}">${name}</div>`;
  }).join("")}</div>`;
}

function flight(r: Status["run"][number]): string {
  if ("error" in r) return `<div class="item"><h3>${esc(r.name)}</h3><p class="bad">${esc(r.error)}</p></div>`;
  const stat = (label: string, value: number) => `<div><b>${value}</b>${label}</div>`;
  return `<div class="item"><h3>${esc(r.name)} <small>${esc(r.step)}</small></h3>${track(r.step)}<div class="stats">${stat("rounds", r.round)}${stat("fix rounds", r.fixRound)}${stat("denials", r.denials)}</div>${r.veto ? `<p class="veto">Beschau veto: ${esc(r.veto)}</p>` : ""}</div>`;
}

const light = (state: string, label: string, value: string) => `<div class="light"><span class="dot ${state}"></span>${label} <b>${value}</b></div>`;

function page(s: Status): string {
  const ready = s.queue.filter((q) => !("error" in q)).length;
  const queue = s.queue.map((q, i) =>
    "error" in q
      ? `<li><span class="name">${esc(q.name)}</span><span class="bad">${esc(q.error)}</span></li>`
      : `<li${i === s.queue.findIndex((x) => !("error" in x)) ? ' class="next"' : ""}><span class="name">${esc(q.name)}</span>${esc(q.title)}<span class="tag">${esc(q.kind)}</span></li>`,
  );
  const items = (xs: string[]) => `<ul>${xs.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5"><meta name="viewport" content="width=device-width,initial-scale=1"><title>zunft mission control</title><style>${CSS}</style></head>
<body>
<header><div class="brand">zunft <span>mission control</span></div><div class="date">${esc(s.today)}</div>
<div class="lights">${light(s.lock ? "busy" : "ok", "lock", s.lock ? `held by ${esc(s.lock)}` : "free")}${light(s.paused ? "err" : "ok", "usage", s.paused ? "paused" : "not paused")}${light(s.run.length ? "busy" : "", "in flight", String(s.run.length))}${light(ready ? "ok" : "", "queued", String(ready))}</div></header>
${s.paused ? `<div class="alert">${esc(s.paused)}</div>` : ""}
<main>
<section class="flight"><h2>In flight <b>${s.run.length}</b></h2>${s.run.length ? s.run.map(flight).join("") : empty("No item in flight.")}</section>
<section><h2>Queue <b>${s.queue.length}</b></h2>${queue.length ? `<ul>${queue.join("")}</ul>` : empty("Queue empty.")}</section>
<section><h2>Shipped and noted today <b>${s.journal.length}</b></h2>${s.journal.length ? items(s.journal.map(esc)) : empty("Nothing yet today.")}</section>
<section><h2>Backlog <b>${s.backlog.length}</b></h2>${s.backlog.length ? `<div class="scroll">${items(s.backlog.map(esc))}</div>` : empty("Backlog empty.")}</section>
</main>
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
