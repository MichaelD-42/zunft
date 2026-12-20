// The status page's HTML, made from statusData: the page, and the side panel's content, which the page's script fetches.
// Every text from a file goes through esc.
import type { Finding, Tag } from "./agent.ts";
import { EDGES, STEPS, type Step } from "./route.ts";
import { fileSafe } from "./sdk.ts";
import type { BuildView, ItemView, Status } from "./serve.ts";
import type { Session } from "./sessions.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A field's state: its colour, and the word that says the same. `none` is not a button, as there is nothing to open. */
type Chip = ["ok" | "warn" | "bad" | "run" | "none", string];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const money = (n: number) => `$${n.toFixed(2)}`;
/** A session reports its cost when it ends; one that was cut off never does. */
const cost = (known: number, open: boolean, live: boolean) => (open ? `${known ? `${money(known)}, ` : ""}${live ? "still open" : "part unknown"}` : money(known));
const when = (at: string) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const query = (name: string, doc = "item") => esc(`name=${encodeURIComponent(name)}&doc=${encodeURIComponent(doc)}`);

// The flow chart. A step needs its place here, and every transition in EDGES is drawn from the two places.
const PLACE: Record<Step, [x: number, y: number]> = { build: [110, 95], review: [350, 95], ship: [590, 95], stuck: [350, 235] };
const [W, H] = [62, 24];
const LABEL: Record<string, string> = { "build-build": "not green", "build-review": "green", "review-build": "to fix", "review-ship": "nothing to fix" };

function edge(from: Step, to: Step, count: number): string {
  const [[x, y], [u, v]] = [PLACE[from], PLACE[to]];
  const [d, lx, ly] =
    from === to
      ? [`M${x - 30} ${y - H}C${x - 50} ${y - 77} ${x + 50} ${y - 77} ${x + 30} ${y - H}`, x, y - 72]
      : v > y
        ? x === u
          ? [`M${x} ${y + H}V${v - H}`, 0, 0]
          : [`M${x} ${y + H}C${x} ${y + 100} ${(x + u) / 2} ${v} ${u + (x < u ? -W : W)} ${v}`, 0, 0]
        : u > x
          ? [`M${x + W} ${y}H${u - W}`, (x + u) / 2, y - 8]
          : [`M${x - 30} ${y - H}C${x - 60} ${y - 72} ${u + 80} ${y - 72} ${u + 42} ${y - H}`, (x + u) / 2 + 6, y - 70];
  const key = `${from}-${to}`;
  const text = [LABEL[key], count > 1 ? `×${count}` : ""].filter(Boolean).join(" ");
  // An edge to stuck has no words of its own; its count sits beside its start.
  const [tx, ty, anchor] = lx ? [lx, ly, "middle"] : [x + 10, y + H + 18, "start"];
  return `<g class="edge${count ? " taken" : ""}" data-edge="${key}"><path d="${d}" marker-end="url(#${count ? "taken" : "free"})"/>${text ? `<text x="${tx}" y="${ty}" text-anchor="${anchor}">${text}</text>` : ""}</g>`;
}

function flow(v: ItemView | null): string {
  const count = (from: Step, to: Step) => v?.path.filter((l) => l.step === from && l.next === to).length ?? 0;
  const taken = EDGES.filter(([a, b]) => count(a, b)).map(([a, b]) => `${a} to ${b} ${plural(count(a, b), "time")}`);
  const label = `Steps: ${STEPS.join(", ")}. ${v?.step ? `Now at ${v.step}.` : "Nothing is running."}${taken.length ? ` Taken: ${taken.join(", ")}.` : ""}`;
  const arrow = (id: string) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z"/></marker>`;
  const step = (s: Step) => {
    const [x, y] = PLACE[s];
    return `<g class="step${s === v?.step ? " here" : ""}" data-step="${s}"><rect x="${x - W}" y="${y - H}" width="${W * 2}" height="${H * 2}" rx="8"/><text x="${x}" y="${y + 5}" text-anchor="middle">${s[0].toUpperCase()}${s.slice(1)}</text></g>`;
  };
  return `<svg viewBox="0 0 700 285" role="img" aria-label="${label}"><defs>${arrow("free")}${arrow("taken")}</defs>${EDGES.map(([a, b]) => edge(a, b, count(a, b))).join("")}${STEPS.map(step).join("")}<text x="350" y="278" text-anchor="middle">needs you</text></svg>`;
}

const unfinished = (live: boolean, doing: string): Chip => (live ? ["run", doing] : ["warn", "Cut off"]);

function builderChip(b: BuildView, live: boolean): Chip {
  const { ended, round } = b.builder;
  if (!ended) return unfinished(live, "Building");
  if (!round) return ["bad", "No report"];
  return { pass: ["ok", "Built"], fail: ["bad", "Failed"], "needs-approval": ["bad", "Needs you"] }[round.status] as Chip;
}

/** `checking`: the item is at its build step in a run that is going on, so a finished builder means CI runs. */
function ciChip(b: BuildView, checking: boolean): Chip {
  if (b.line?.ci) return b.line.ci.some((c) => !c.ok) ? ["bad", "Failed"] : b.line.ci.length ? ["ok", "Passed"] : ["none", "None set"];
  if (b.line) return b.line.rejected ? ["bad", "Not run"] : ["none", "Not run"];
  if (b.reviews.size) return ["ok", "Passed"]; // a run before 0.7.0: no review starts before it passed
  return checking && b.builder.round?.status === "pass" ? ["run", "Running"] : ["none", "Not yet"];
}

/** `over`: the build did not count, or another followed it, so a review that has not started never will. */
function reviewChip(s: Session | undefined, live: boolean, over: boolean): Chip {
  if (!s) return ["none", over ? "Not run" : "Not yet"];
  if (!s.ended) return unfinished(live, "Reading");
  if (s.review?.status !== "done") return ["bad", "Failed"];
  const fixes = s.review.findings.filter((f) => f.tag === "fix").length;
  const others = s.review.findings.length - fixes;
  const noted = others ? `, ${others} noted` : "";
  return fixes ? ["warn", `${fixes} to fix${noted}`] : ["ok", `Nothing to fix${noted}`];
}

/** The fields of one build in their order: the panel's document, who it is about, and its state. */
function fields(s: Status, v: ItemView, b: BuildView, i: number): { doc: string; who: string; chip: Chip }[] {
  const live = s.run === "running" && v.step !== null && i === v.builds.length - 1;
  const names = new Map(s.reviewers.map((r) => [`review-${fileSafe(r)}`, r]));
  const configured = new Set(names.keys());
  // Once a review sent the item back, only a fix check reads its builds.
  const sentBack = v.path.some((l) => l.step === "review" && l.next === "build");
  // A reviewer since taken out of the config still shows on an item it read.
  for (const x of v.sessions) if (x.step.startsWith("review-") && !names.has(x.step)) names.set(x.step, x.step.slice(7));
  return [
    { doc: `${i + 1}-build`, who: "Builder", chip: builderChip(b, live) },
    { doc: `${i + 1}-ci`, who: "CI", chip: ciChip(b, live && v.step === "build") },
    ...[...names].map(([step, who]) => ({ doc: `${i + 1}-${step}`, who, chip: reviewChip(b.reviews.get(step), live, Boolean(b.line?.rejected) || i < v.builds.length - 1 || v.step === null || (sentBack && configured.has(step))) })),
  ];
}

function rows(s: Status, v: ItemView): string {
  if (!v.builds.length) return `<p class="sub">The first build has not started yet.</p>`;
  const all = v.builds.map((b, i) => fields(s, v, b, i));
  const head = all[0].map((f) => `<th scope="col">${esc(f.who).replace(":", ":<wbr>")}</th>`).join("");
  const chip = (f: (typeof all)[0][0]) =>
    f.chip[0] === "none"
      ? `<span class="chip none" data-who="${esc(f.who)}">${f.chip[1]}</span>`
      : `<button class="chip ${f.chip[0]}" data-who="${esc(f.who)}" data-q="${query(v.name, f.doc)}">${f.chip[1]}</button>`;
  const body = v.builds.map((b, i) => {
    const open = b.sessions.some((x) => x.cost === null);
    return `<tr><th scope="row">Build ${i + 1}</th>${all[i].map((f) => `<td>${chip(f)}</td>`).join("")}<td class="n" data-who="Time">${duration(b.time)}</td><td class="n" data-who="Cost">${cost(b.cost, open, s.run === "running")}</td></tr>`;
  });
  return `<table class="rows"><thead><tr><td></td>${head}<th scope="col" class="n">Time</th><th scope="col" class="n">Cost</th></tr></thead><tbody>${body.join("")}</tbody></table>`;
}

const who = (step: string, s: Status) => (step.startsWith("review-") ? (s.reviewers.find((r) => `review-${fileSafe(r)}` === step) ?? step.slice(7)) : "the builder");

function latest(s: Status, v: ItemView): string {
  const now = v.sessions.reduce<Session | null>((a, b) => (a && a.last > b.last ? a : b), null);
  if (!now || !(now.text || now.tool)) return "";
  return `<div class="now"><p class="sub">Latest from ${esc(who(now.step, s))}, ${duration(s.now - now.last)} ago</p>${now.text ? `<p class="say">${esc(now.text)}</p>` : ""}${now.tool ? `<p class="sub">${esc(now.tool)}</p>` : ""}</div>`;
}

function current(s: Status): string {
  const v = s.current;
  if (!v) {
    const ready = s.queue.filter((q) => !("error" in q)).length;
    const text = s.run === "running" ? "The run is getting the next item ready." : `${plural(ready, "item")} ready in the queue. Start with /zunft:work.`;
    return `<h2>${s.run === "running" ? "Between two items" : "Nothing is running"}</h2><p class="sub">${text}</p>${flow(null)}`;
  }
  if ("error" in v) return `<h2>${esc(v.name)}</h2><p class="error">${esc(v.error)}</p>`;
  return `<div class="top"><div><h2>${esc(v.title)}</h2><p class="sub">${esc(v.name)}</p></div><div class="sum"><b>${cost(v.cost, v.open, s.run === "running")}</b><p class="sub">${duration(v.time)} so far</p></div></div>
<div class="work">${flow(v)}<div>${rows(s, v)}${latest(s, v)}<button class="open" data-q="${query(v.name)}">Open everything about this item</button></div></div>`;
}

const RUN: Record<Status["run"], [dot: string, text: string]> = {
  running: ["run", "Running"],
  paused: ["warn", "Paused"],
  stopped: ["warn", "Stopped in the middle of an item. /zunft:work carries on"],
  idle: ["", "No run. Start one with /zunft:work"],
};

/** The loop's own line about a pause, in the page's words. */
const paused = (line: string) =>
  line
    .replace("paused: usage five_hour", "Paused: five-hour usage")
    .replace("paused: usage seven_day", "Paused: weekly usage")
    .replace(/resets (\d\S+)/, (_, at) => `resets ${when(at)}`);

function head(s: Status): string {
  const [dot, text] = RUN[s.run];
  const meter = (key: string, label: string) => {
    const w = s.usage[key];
    const stale = w?.resetsAt != null && w.resetsAt * 1000 <= s.now;
    const used = !w || w.utilization === null || stale ? null : Math.round(w.utilization * 100);
    const over = used !== null && used >= s.threshold * 100;
    const pause = `pauses at ${Math.round(s.threshold * 100)}%`;
    return `<div class="meter${over ? " over" : ""}">${label} <b>${used === null ? (stale ? "reset" : "unknown") : `${used}%`}</b> <span>${pause}</span><div class="bar"><i style="width:${Math.min(used ?? 0, 100)}%"></i><u style="left:${s.threshold * 100}%"></u></div></div>`;
  };
  return `<h1>zunft <span>status</span></h1><p class="state"><span class="dot ${dot}"></span>${s.run === "paused" ? esc(paused(s.paused!)) : text}</p><div class="usage">${meter("five_hour", "Five hours")}${meter("seven_day", "This week")}</div>`;
}

const END = { shipped: ["ok", "Shipped"], stuck: ["bad", "Stuck"], closed: ["", "Closed"] } as const;

function doneCard(v: ItemView): string {
  const { result, at, text } = v.closing!;
  const [dot, word] = END[result];
  const retro = result === "stuck" || v.builds.length > 1 ? `<span class="retro">Retro</span>` : "";
  const next = result === "stuck" ? `<span class="why">${esc(text.slice(v.name.length + 1))}</span><span class="next">Settle it in the item's text, then queue it again under the same name.</span>` : "";
  return `<button class="card ${dot}" data-q="${query(v.name)}">${retro}<span class="row"><span class="dot ${dot}"></span>${esc(v.title)}</span><small>${word} ${when(at)} · ${plural(v.builds.length, "build")} · ${duration(v.time)} · ${cost(v.cost, v.open, false)}</small>${next}</button>`;
}

/** The three lists' cards, by the id of the list they are in. */
function lists(s: Status): { id: string; title: string; count: string; cards: string[]; empty: string }[] {
  const queue = s.queue.map((q) =>
    "error" in q
      ? `<button class="card bad" data-q="${query(q.name)}">${esc(q.name)}<span class="next">${esc(q.error)}</span></button>`
      : `<button class="card" data-q="${query(q.name)}">${esc(q.title)}<small>${esc(q.name)} · ${q.kind}</small></button>`,
  );
  return [
    { id: "backlog", title: "Backlog", count: String(s.backlog.length), cards: s.backlog.map((b) => `<button class="card" data-q="${query(b)}"><span class="clip">${esc(b)}</span></button>`), empty: "The backlog is empty." },
    { id: "queue", title: "Queue", count: String(queue.length), cards: queue, empty: "Nothing is queued. /zunft:refine turns a backlog line into an item." },
    { id: "done", title: "Done", count: "last ten, stuck first", cards: s.done.map(doneCard), empty: "Nothing has ended yet." },
  ];
}

const TAG: Record<Tag, string> = { fix: "To fix", "old-bug": "Old bug, filed for later", cosmetic: "Smaller, filed for later" };
const finding = (f: Finding) => `<li class="${f.tag}"><b>${TAG[f.tag]}</b> <code>${esc(f.file)}:${f.line}</code><p>${esc(f.summary)}</p></li>`;
const said = (s: Session) => (s.text ? `<h4>Last message</h4><p class="text">${esc(s.text)}</p>` : "");

/** What a field of a build opens. */
function detail(b: BuildView, doc: string, live: boolean): string {
  if (doc === "build") {
    const { round } = b.builder;
    const result = round ? (round.status === "pass" ? "The builder reports that it is done." : `The builder reports ${round.status}: ${round.cause}`) : b.builder.ended ? "The session ended without a report." : live ? "No report yet." : "The session was cut off before its report.";
    return `<p class="text">${esc(result)}</p>${said(b.builder)}`;
  }
  if (doc === "ci") {
    const runs = (b.line?.ci ?? []).map((c) => `<h4>${c.ok ? "Passed" : "Failed"}: <code>${esc(c.command)}</code></h4><pre>${esc(c.output) || "No output."}</pre>`);
    const why = b.line?.rejected && !b.line.ci?.length ? `<p class="text">CI did not run. ${esc(b.line.rejected)}</p>` : "";
    return runs.join("") || why || `<p>No output is kept for this build.</p>`;
  }
  const s = b.reviews.get(doc);
  if (!s) return `<p>No review yet.</p>`;
  if (!s.review) return `<p>${s.ended ? "The session ended without a report." : live ? "Still reading." : "The session was cut off before its report."}</p>${said(s)}`;
  if (s.review.status !== "done") return `<p class="text">The review failed: ${esc(s.review.reason)}</p>`;
  return s.review.findings.length ? `<ul class="findings">${s.review.findings.map(finding).join("")}</ul>` : `<p>Nothing found.</p>`;
}

function itemText(item: Status["queue"][number] | null): string {
  if (!item) return `<p>The item's text was not kept: it was picked by a version before 0.7.0.</p>`;
  if ("error" in item) return `<p class="error">The queue file cannot be read: ${esc(item.error)}</p>`;
  const facts = [["Kind", item.kind], ["Done when", item.doneWhen], ["Spec", item.spec], ["Plan", item.plan], ["Source", item.source]];
  return `<dl>${facts.map(([k, v]) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "")).join("")}</dl><p class="text">${esc(item.body.trim())}</p>`;
}

/** The side panel's content: `name` is an item's, or a backlog line; `doc` is `item` or a field of a build. */
export function panel(s: Status, name: string, doc: string): string {
  const v = [s.current, ...s.done].find((x): x is ItemView => x !== null && x.name === name && "builds" in x);
  const queued = s.queue.find((q) => q.name === name) ?? null;
  const title = v?.title ?? (queued && "title" in queued ? queued.title : s.backlog.includes(name) ? "Backlog line" : name);
  const docs = v?.builds.map((b, i) => fields(s, v, b, i).filter((f) => f.chip[0] !== "none").map((f) => ({ ...f, b, i }))) ?? [];
  const at = docs.flat().find((f) => f.doc === doc);
  const link = (to: string, dot: string, text: string, on: boolean) => `<button data-q="${query(name, to)}"${on ? ' aria-current="true"' : ""}><span class="dot ${dot}"></span>${text}</button>`;
  const nav = v ? `<nav aria-label="Parts of this item">${link("item", "", "Item", !at)}${docs.map((fs, i) => `<p>Build ${i + 1}</p>${fs.map((f) => link(f.doc, f.chip[0], esc(f.who), f === at)).join("")}`).join("")}</nav>` : "";
  const ended = v?.closing ? `<p class="text">${esc(v.closing.text)}</p>` : "";
  const text = at
    ? `<h3>${esc(at.who)}, build ${at.i + 1}: ${at.chip[1].toLowerCase()}</h3>${detail(at.b, at.doc.slice(at.doc.indexOf("-") + 1), at.chip[0] === "run")}`
    : v || queued
      ? ended + itemText(v?.item ?? queued)
      : `<p class="text">${s.backlog.includes(name) ? esc(name) : "This item is no longer here."}</p>`;
  return `<div class="dh"><div><h2 id="dt">${esc(title)}</h2>${v || queued ? `<p class="sub">${esc(name)}</p>` : ""}</div><button class="open" data-close>Close</button></div><div class="db${nav ? "" : " alone"}">${nav}<article tabindex="0" aria-labelledby="dt">${text}</article></div>`;
}

// Stryker disable StringLiteral: the stylesheet is presentation and the script runs in a browser only, where a person checks it
const CSS = `
:root{color-scheme:dark;--bg:#15171c;--panel:#1c1f26;--card:#232730;--hover:#2a2f3a;--line:#333946;--text:#e6e8ec;--muted:#a0a7b5;--run:#6cb6ff;--ok:#5fd38a;--warn:#f2b45c;--bad:#ff7d79}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
button{font:inherit;color:inherit;text-align:left;cursor:pointer}
h1,h2,h3,h4,p,ul,dl,dd{margin:0}ul{padding:0;list-style:none}
h1{font-size:18px;font-weight:600}h1 span{color:var(--muted);font-weight:400}
:focus-visible{outline:2px solid var(--run);outline-offset:2px}
header{display:flex;gap:12px 40px;align-items:center;flex-wrap:wrap;padding:16px 28px;border-bottom:1px solid var(--line)}
.state{display:flex;align-items:center;gap:8px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--muted);flex:none}
.dot.run{background:var(--run);animation:p 1.8s infinite}.dot.ok{background:var(--ok)}.dot.warn{background:var(--warn)}.dot.bad{background:var(--bad)}
@keyframes p{50%{opacity:.35}}
.usage{display:flex;gap:28px;margin-left:auto;font-size:13px;color:var(--muted)}.usage b{color:var(--text);font-weight:600}.over b{color:var(--warn)}
.bar{position:relative;width:210px;height:6px;border-radius:3px;background:var(--line);margin-top:5px}
.bar i{position:absolute;inset:0 auto 0 0;border-radius:3px;background:var(--muted)}.over .bar i{background:var(--warn)}
.bar u{position:absolute;top:-3px;height:12px;width:2px;background:var(--text)}
main{padding:20px 28px 28px;display:grid;gap:24px}
.lists{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}
.lists h2{font-size:15px;font-weight:600;margin-bottom:10px}.lists h2 span{color:var(--muted);font-weight:400;margin-left:6px}
.list{height:max(230px,calc(50dvh - 130px));overflow:auto;scrollbar-width:thin;padding:2px 6px 2px 2px}
.card{display:block;width:100%;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 13px;margin-bottom:8px;overflow-wrap:anywhere}
.card:hover,.open:hover{background:var(--hover)}.card small{display:block}.card small,.sub{color:var(--muted);font-size:13px}.card.bad{border-color:var(--bad)}
.card .next,.card .why{display:block;font-size:13px;margin-top:4px}.card .next,.error{color:var(--bad)}
.clip,.why{display:-webkit-box!important;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}.why{-webkit-line-clamp:2}
.row{display:flex;gap:8px;align-items:baseline}
.retro{float:right;margin-left:8px;border:1px solid var(--warn);color:var(--warn);border-radius:4px;padding:0 7px;font-size:13px}
#run{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px 22px;min-width:0}
#run h2,.dh h2{font-size:20px;line-height:1.3;font-weight:600;overflow-wrap:anywhere}
.top{display:flex;justify-content:space-between;gap:20px}.sum{text-align:right;white-space:nowrap}.sum b{font-size:18px;font-weight:600}
.work{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:12px 36px;align-items:center}
svg{display:block;width:100%;max-width:700px;margin:12px auto 4px}svg text{font-size:13px;fill:var(--muted)}
.edge path{fill:none;stroke:#596274;stroke-width:1.3}.taken path{stroke:var(--text);stroke-width:2.2}.taken text{fill:var(--text)}#free path{fill:#596274}#taken path{fill:var(--text)}
.step rect{fill:var(--card);stroke:#596274;stroke-width:1.5}.step text{fill:var(--text);font-size:16px;font-weight:600}.step[data-step=stuck] rect{stroke:var(--bad)}
.here rect,.here[data-step=stuck] rect{fill:var(--run);stroke:var(--run)}.here[data-step=stuck] rect{fill:var(--bad);stroke:var(--bad)}.here text{fill:#10141b}
.rows{width:100%;border-collapse:separate;border-spacing:0 6px;font-size:14px}.rows th{text-align:left;font-weight:400;color:var(--muted);font-size:13px;vertical-align:bottom;padding:0 6px 0 0}
.rows tbody th{white-space:nowrap;vertical-align:middle}.rows td{padding:0 6px 0 0}.rows .n{text-align:right;color:var(--muted);padding:0 0 0 8px}
.chip{display:block;width:100%;border:1px solid transparent;background:none;border-radius:5px;padding:4px 10px;color:var(--muted)}
button.chip:hover{border-color:currentColor}.chip.ok{color:var(--ok);background:#5fd38a1c}.chip.warn{color:var(--warn);background:#f2b45c1f}.chip.bad{color:var(--bad);background:#ff7d791f}
.chip.run{color:var(--run);border-color:var(--run)}.chip.none{border:1px dashed var(--line)}
.now{border-left:3px solid var(--run);padding:2px 0 2px 14px;margin-top:14px;overflow-wrap:anywhere}.say{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;white-space:pre-line}
.open{background:none;border:1px solid var(--line);border-radius:6px;padding:5px 12px;margin-top:14px}
dialog{margin:0 0 0 auto;height:100dvh;max-height:none;width:min(860px,100vw);max-width:none;border:0;border-left:1px solid var(--line);background:var(--panel);color:var(--text);padding:0}
dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#0009}
.dh{padding:18px 24px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.dh .open{margin:0}
.db{display:grid;grid-template-columns:230px minmax(0,1fr);flex:1;min-height:0}.db.alone{grid-template-columns:1fr}
nav{border-right:1px solid var(--line);padding:14px 10px;overflow:auto}nav p{color:var(--muted);font-size:13px;padding:10px 10px 3px}
nav button{display:flex;gap:9px;align-items:baseline;width:100%;border:0;background:none;border-radius:5px;padding:5px 10px;overflow-wrap:anywhere}nav button:hover,nav [aria-current]{background:var(--hover)}
article{padding:20px 26px;overflow:auto;overflow-wrap:anywhere}article h3{font-size:16px;font-weight:600;margin-bottom:12px}article h4{font-size:14px;font-weight:600;margin:16px 0 6px}
.text{white-space:pre-wrap;margin-bottom:14px}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin-bottom:16px}dt{color:var(--muted)}
pre{background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:12px;margin:0;font-size:13px;white-space:pre-wrap}code{font-size:13px}
.findings li{border:1px solid var(--line);border-radius:6px;padding:10px 12px;margin-bottom:10px}.findings b{font-weight:600}.findings .fix b{color:var(--warn)}.findings code{color:var(--muted);margin-left:6px}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
@media(max-width:1050px){.work{grid-template-columns:minmax(0,1fr)}.usage{margin-left:0}}
@media(max-width:700px){header{padding:14px}main{padding:16px 14px}#run{order:-1;padding:16px 14px}.lists{grid-template-columns:minmax(0,1fr)}.list{height:auto;max-height:340px}.usage{flex-wrap:wrap;gap:12px 28px}.meter,.bar{width:100%}
.db{grid-template-columns:minmax(0,1fr);overflow:auto;display:block}nav{border-right:0;border-bottom:1px solid var(--line)}.rows,.rows tbody{display:block}.rows thead{display:none}.rows tr{display:grid;gap:5px;margin-bottom:16px}.rows td{padding:0}.rows .n{text-align:left;padding:0}[data-who]::before{content:attr(data-who) ": "}}
`;

// Refreshes by fetching the page again and swapping what changed, so that an open panel, the focus and each list's scroll stay.
const SCRIPT = `
const panel = document.querySelector("dialog");
let shown = null, opener = null;
function put(el, html) {
  if (el.innerHTML === html) return;
  const q = el.contains(document.activeElement) ? document.activeElement.dataset.q : null;
  const scrolled = el.querySelector("article")?.scrollTop;
  el.innerHTML = html;
  if (q) find(el, q)?.focus();
  if (scrolled) el.querySelector("article").scrollTop = scrolled;
}
const find = (el, q) => el.querySelector('[data-q="' + CSS.escape(q) + '"]');
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return new DOMParser().parseFromString(await r.text(), "text/html");
};
async function load() {
  const q = shown, html = (await get("/item?" + q)).body.innerHTML;
  if (shown === q) put(panel, html);
}
async function tick() {
  try {
    const next = await get("/");
    for (const el of document.querySelectorAll("[data-live]")) put(el, next.getElementById(el.id).innerHTML);
    if (shown) await load();
  } catch (e) {
    document.querySelector(".state").textContent = e instanceof TypeError ? "No connection: the run that served this page has ended, or was stopped." : "Error: " + e.message;
  }
  setTimeout(tick, 3000);
}
addEventListener("click", async (e) => {
  if (e.target === panel || e.target.closest("[data-close]")) return panel.close();
  const b = e.target.closest("[data-q]");
  if (!b) return;
  shown = b.dataset.q;
  if (panel.open) {
    await load();
    panel.querySelector("article").scrollTop = 0;
    return;
  }
  opener = shown;
  await load();
  if (!panel.open) panel.showModal();
});
panel.addEventListener("close", () => {
  shown = null;
  find(document.querySelector("main"), opener)?.focus();
});
setTimeout(tick, 3000);
`;
// Stryker restore StringLiteral

export function page(s: Status): string {
  const list = (l: ReturnType<typeof lists>[0]) =>
    `<section><h2 id="${l.id}-title" data-live>${l.title}<span>${l.count}</span></h2><div class="list" id="${l.id}" data-live tabindex="0" role="region" aria-labelledby="${l.id}-title">${l.cards.join("") || `<p class="sub">${l.empty}</p>`}</div></section>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>zunft status</title><link rel="icon" href="data:,"><style>${CSS}</style></head>
<body><header id="head" data-live>${head(s)}</header>
<main><div class="lists">${lists(s).map(list).join("")}</div><section id="run" data-live aria-label="The running item">${current(s)}</section></main>
<dialog aria-labelledby="dt"></dialog><script>${SCRIPT}</script></body></html>
`;
}
