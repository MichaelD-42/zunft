import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "../src/agent.ts";
import { duration, page, panel } from "../src/page.ts";
import { EDGES, STEPS, type Step } from "../src/route.ts";
import type { BuildView, ItemView, Status } from "../src/serve.ts";
import type { Session } from "../src/sessions.ts";
import type { Line } from "../src/steps.ts";

process.env.TZ = "UTC"; // the page shows local times

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 8, minute)).toISOString();
const ms = (minute: number) => Date.parse(at(minute));
const PASS = { status: "pass", cause: "none" } as const;

const session = (step: string, over: Partial<Session> = {}): Session => ({
  step, started: ms(1), last: ms(2), id: "s", ended: true, cost: 1, round: step === "build" ? PASS : null, review: null, text: null, tool: null, ...over,
});
const reviewed = (reviewer: string, ...findings: Finding[]) => session(`review-${reviewer}`, { review: { status: "done", findings } });
const finding = (tag: Finding["tag"], summary = "x"): Finding => ({ reviewer: "r", tag, file: "a.ts", line: 7, summary });
const build = (builder: Session, reviews: Session[] = [], line: Partial<Line> | null = null): BuildView => ({
  builder, reviews: new Map(reviews.map((r) => [r.step, r])), sessions: [builder, ...reviews],
  line: line && { at: at(3), step: "build", next: "review", ...line }, time: 125_000, cost: 2.5,
});
const item = (over: Partial<ItemView> = {}): ItemView => {
  const builds = over.builds ?? [build(session("build"))];
  return { name: "012-b", title: "Item B", item: null, step: "review", builds, sessions: builds.flatMap((b) => b.sessions), path: [], time: 3_900_000, cost: 2.5, open: false, closing: null, ...over };
};
const status = (over: Partial<Status> = {}): Status => ({
  run: "running", paused: null, usage: {}, threshold: 0.8, reviewers: ["a:b", "c"], now: ms(60), current: null, backlog: [], queue: [], done: [], ...over,
});
const ready = { name: "011-a", title: "Item A", kind: "feature", doneWhen: "it works", spec: "s.md", plan: null, source: "brain", body: "\nThe body.\n" } as unknown as Extract<Status["queue"][0], { title: string }>;

/** What the first row of fields says, in order: the state's colour and its words. */
const chips = (html: string) => [...html.matchAll(/class="chip (\w+)"[^>]*>([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`);
const fieldsOf = (b: BuildView, over: Partial<Status> = {}, v: Partial<ItemView> = {}) => chips(page(status({ ...over, current: item({ builds: [b], ...v }) })));
const doc = (b: BuildView, name: string, over: Partial<Status> = {}) => panel(status({ current: item({ builds: [b] }), ...over }), "012-b", name).replace(/[^]*<article[^>]*>/, "").replace("</article></div>", "");

test("a duration has its two largest units", () => {
  assert.deepEqual([-5, 0, 59_499, 60_000, 3_599_000, 3_600_000, 90_061_000].map(duration), ["0s", "0s", "59s", "1m 0s", "59m 59s", "1h 0m", "25h 1m"]);
});

test("the chart draws every step and every transition the loop has, and no other", () => {
  const html = page(status());
  assert.deepEqual([...html.matchAll(/data-edge="([^"]+)"/g)].map((m) => m[1]), EDGES.map((e) => e.join("-")));
  assert.deepEqual([...html.matchAll(/data-step="([^"]+)"/g)].map((m) => m[1]), [...STEPS]);
});

test("the chart fills the current step, and marks and counts the transitions taken", () => {
  const line = (step: Step | null, next: Step | null): Line => ({ at: at(1), step, next });
  const html = page(status({ current: item({ path: [line(null, "build"), line("build", "review"), line("review", "build"), line("build", "review")] }) }));
  assert.deepEqual([...html.matchAll(/class="step here" data-step="(\w+)"/g)].map((m) => m[1]), ["review"]);
  assert.deepEqual([...html.matchAll(/class="edge taken" data-edge="([^"]+)"/g)].map((m) => m[1]), ["build-review", "review-build"]);
  assert.match(html, />green ×2</);
  assert.match(html, />to fix</);
  assert.match(html, /aria-label="Steps: build, review, ship, stuck\. Now at review\. Taken: build to review 2 times, review to build 1 time\."/);
  assert.match(page(status()), /aria-label="Steps: build, review, ship, stuck\. Nothing is running\."/);
  assert.match(page(status({ current: item({ step: "stuck", path: [line("build", "stuck"), line("build", "stuck")] }) })), /text-anchor="start">×2</);
});

test("the builder's field", () => {
  const b = (over: Partial<Session>) => build(session("build", over));
  assert.equal(fieldsOf(b({}))[0], "ok Built");
  assert.equal(fieldsOf(b({ ended: false, round: null }))[0], "run Building");
  assert.equal(fieldsOf(b({ ended: false, round: null }), { run: "stopped" })[0], "warn Cut off");
  assert.equal(fieldsOf(b({ round: null }))[0], "bad No report");
  assert.equal(fieldsOf(b({ round: { status: "fail", cause: "x" } }))[0], "bad Failed");
  assert.equal(fieldsOf(b({ round: { status: "needs-approval", cause: "x" } }))[0], "bad Needs you");
});

test("CI's field", () => {
  const ran = (...ok: boolean[]) => ok.map((o) => ({ command: "x", ok: o, output: "" }));
  const ci = (line: Partial<Line> | null, over = {}, v = {}, b = session("build"), reviews: Session[] = []) => fieldsOf(build(b, reviews, line), over, v)[1];
  assert.equal(ci({ ci: ran(true, true) }), "ok Passed");
  assert.equal(ci({ ci: ran(true, false) }), "bad Failed");
  assert.equal(ci({ ci: [] }), "none None set");
  assert.equal(ci({ rejected: "not committed" }), "bad Not run");
  assert.equal(ci({}), "none Not run");
  assert.equal(ci(null, {}, {}, undefined, [reviewed("c")]), "ok Passed", "a run before 0.7.0");
  assert.equal(ci(null, {}, { step: "build" }), "run Running");
  assert.equal(ci(null, { run: "stopped" }, { step: "build" }), "none Not yet");
  assert.equal(ci(null), "none Not yet");
  assert.equal(ci(null, {}, { step: "build" }, session("build", { ended: false, round: null })), "none Not yet");
});

test("a reviewer's field", () => {
  const last = (r: Session | null, over = {}, line: Partial<Line> | null = null, v = {}) => fieldsOf(build(session("build"), r ? [r] : [], line), over, v).at(-1);
  assert.equal(last(null), "none Not yet");
  assert.equal(last(null, {}, { rejected: "red" }), "none Not run");
  assert.equal(last(null, {}, null, { step: null }), "none Not run");
  assert.equal(last(session("review-c", { ended: false })), "run Reading");
  assert.equal(last(session("review-c", { ended: false }), { run: "stopped" }), "warn Cut off");
  assert.equal(last(session("review-c")), "bad Failed");
  assert.equal(last(session("review-c", { review: { status: "reviewer failed", reason: "x" } })), "bad Failed");
  assert.equal(last(reviewed("c")), "ok Nothing to fix");
  assert.equal(last(reviewed("c", finding("cosmetic"), finding("old-bug"))), "ok Nothing to fix, 2 noted");
  assert.equal(last(reviewed("c", finding("fix"), finding("fix"))), "warn 2 to fix");
  assert.equal(last(reviewed("c", finding("fix"), finding("cosmetic"))), "warn 1 to fix, 1 noted");
});

test("only the last build is under way, and a reviewer no longer configured keeps its field", () => {
  const open = session("review-old_one", { ended: false });
  const html = page(status({ current: item({ builds: [build(session("build")), build(session("build"), [open])] }) }));
  assert.deepEqual(chips(html), ["ok Built", "none Not yet", "none Not run", "none Not run", "none Not run", "ok Built", "ok Passed", "none Not yet", "none Not yet", "run Reading"]);
  assert.deepEqual([...html.matchAll(/<th scope="col">([^<]*(?:<wbr>[^<]*)?)</g)].map((m) => m[1]), ["Builder", "CI", "a:<wbr>b", "c", "old_one"]);
});

test("after a review sent the item back, the configured reviewers do not run on the new build", () => {
  const back: Line = { at: at(1), step: "review", next: "build" };
  const builds = [build(session("build"), [reviewed("a_b", finding("fix")), reviewed("c")]), build(session("build"))];
  const last = (path: Line[], more: Session[] = []) => chips(page(status({ current: item({ path, builds: [builds[0], build(session("build"), more)] }) }))).slice(more.length ? 5 : 4);
  assert.deepEqual(last([back]), ["ok Built", "none Not yet", "none Not run", "none Not run"]);
  assert.deepEqual(last([back], [session("review-fix-check", { ended: false })]), ["ok Built", "ok Passed", "none Not run", "none Not run", "run Reading"]);
  assert.deepEqual(last([{ ...back, next: "ship" }, { ...back, step: "build" }]), ["ok Built", "none Not yet", "none Not yet", "none Not yet"], "no review sent it back in this run");
});

test("a cost still missing says why", () => {
  const b = { ...build(session("build", { cost: null })), cost: 0 };
  assert.match(page(status({ current: item({ builds: [b], open: true }) })), /<b>\$2\.50, still open<\/b>[^]*data-who="Cost">still open</);
  assert.match(page(status({ run: "stopped", current: item({ builds: [b], open: true }) })), /<b>\$2\.50, part unknown<\/b>/);
  assert.match(page(status({ current: item() })), /<b>\$2\.50<\/b>[^]*data-who="Cost">\$2\.50</);
});

test("the latest message is the one of the session that spoke last", () => {
  const v = item({ sessions: [session("review-a_b", { last: ms(50), text: "newest", tool: "Read: a.ts" }), session("build", { last: ms(40), text: "older" })] });
  const html = page(status({ current: v }));
  assert.match(html, /Latest from a:b, 10m 0s ago<\/p><p class="say">newest<\/p><p class="sub">Read: a\.ts</);
  assert.ok(!html.includes("older"));
  const of = (s: Session) => page(status({ current: item({ sessions: [s] }) }));
  assert.match(of(session("build", { text: "t" })), /Latest from the builder, 58m 0s ago<\/p><p class="say">t<\/p><\/div>/);
  assert.match(of(session("review-gone", { tool: "Grep: x" })), /Latest from gone, 58m 0s ago<\/p><p class="sub">Grep: x</);
  assert.ok(!of(session("build")).includes("Latest from"));
});

test("without an item in progress the page says what comes next", () => {
  const broken = { name: "010-x", error: "line 1: x" };
  assert.match(page(status({ run: "idle", queue: [ready, broken] })), /<h2>Nothing is running<\/h2><p class="sub">1 item ready in the queue\. Start with \/zunft:work\.</);
  assert.match(page(status({ run: "idle" })), />0 items ready in the queue/);
  assert.match(page(status()), /<h2>Between two items<\/h2><p class="sub">The run is getting the next item ready\.</);
  assert.match(page(status({ current: { name: "012-b", error: "bad <state>" } })), /<h2>012-b<\/h2><p class="error">bad &#60;state&#62;<\/p>/);
  assert.match(page(status({ current: item({ builds: [] }) })), /The first build has not started yet\./);
});

test("the top bar says how the run stands and how full each window is", () => {
  const bar = (over: Partial<Status>) => /<header[^>]*>([^]*)<\/header>/.exec(page(status(over)))![1];
  assert.match(bar({}), /<span class="dot run"><\/span>Running</);
  assert.match(bar({ run: "stopped" }), /<span class="dot warn"><\/span>Stopped in the middle of an item\. \/zunft:work carries on</);
  assert.match(bar({ run: "idle" }), /<span class="dot "><\/span>No run\. Start one with \/zunft:work</);
  assert.match(bar({ run: "paused", paused: "paused: usage five_hour at 82%, resets 2026-12-20T10:00:00.000Z" }), /<span class="dot warn"><\/span>Paused: five-hour usage at 82%, resets 20 Dec, 10:00</);
  assert.match(bar({ run: "paused", paused: "paused: usage seven_day at ?%, resets ?" }), />Paused: weekly usage at \?%, resets \?</);
  const w = (utilization: number | null, resetsAt: number | null = ms(90) / 1000) => ({ utilization, resetsAt, status: "allowed" as const });
  const meters = (usage: Status["usage"]) => [...bar({ usage }).matchAll(/class="meter( over)?">([^<]*) <b>([^<]*)<\/b> <span>([^<]*)<\/span><div class="bar"><i style="width:(\d+)%"><\/i><u style="left:80%">/g)].map((m) => m.slice(1));
  assert.deepEqual(meters({ five_hour: w(0.799), seven_day: w(1.2, null) }), [[" over", "Five hours", "80%", "pauses at 80%", "80"], [" over", "This week", "120%", "pauses at 80%", "100"]]);
  assert.deepEqual(meters({ five_hour: w(0.79), seven_day: w(0.9, ms(60) / 1000) }), [[undefined, "Five hours", "79%", "pauses at 80%", "79"], [undefined, "This week", "reset", "pauses at 80%", "0"]]);
  assert.deepEqual(meters({ five_hour: w(null) }).map((m) => m[2]), ["unknown", "unknown"]);
});

const ended = (result: "shipped" | "stuck" | "closed", builds = 1) =>
  item({ name: "010-d", title: "Item D", step: null, builds: Array.from({ length: builds }, () => build(session("build"))), closing: { at: at(5), text: `010-d ${result}: why`, result } });

test("a done card says how it ended; a stuck item tells what to do; a retro is due after more than one build", () => {
  const card = (v: ItemView) => /<div class="list" id="done"[^>]*>([^]*?)<\/div>/.exec(page(status({ done: [v] })))![1];
  assert.match(card(ended("shipped")), /^<button class="card ok" data-q="name=010-d&#38;doc=item"><span class="row"><span class="dot ok"><\/span>Item D<\/span><small>Shipped 20 Dec, 08:05 · 1 build · 1h 5m · \$2\.50<\/small><\/button>$/);
  assert.match(card(ended("shipped", 2)), /<span class="retro">Retro<\/span>[^]*2 builds/);
  assert.match(card(ended("closed")), /class="card "[^]*class="dot "[^]*Closed 20 Dec/);
  const stuck = card(ended("stuck"));
  assert.match(stuck, /class="card bad"[^]*Retro[^]*Stuck 20 Dec, 08:05[^]*<span class="why">stuck: why<\/span><span class="next">Settle it in the item's text, then queue it again under the same name\.</);
  assert.match(card({ ...ended("shipped"), open: true, cost: 0 }), /· part unknown</);
});

test("every list says when it is empty, and else holds its cards and their count", () => {
  const none = page(status());
  for (const s of ["The backlog is empty.", "Nothing is queued. /zunft:refine turns a backlog line into an item.", "Nothing has ended yet."]) assert.ok(none.includes(`<p class="sub">${s}</p>`), s);
  const html = page(status({ backlog: ["one", "two"], queue: [ready, { name: "010-x", error: "line 1" }] }));
  assert.match(html, /Backlog<span>2<\/span>[^]*<span class="clip">one<\/span><\/button><button class="card" data-q="name=two&#38;doc=item">/);
  assert.match(html, /Queue<span>2<\/span>[^]*Item A<small>011-a · feature<\/small><\/button><button class="card bad" data-q="name=010-x&#38;doc=item">010-x<span class="next">line 1</);
});

test("text from a file never becomes markup, on the page or in the panel", () => {
  const evil = `<img src=x onerror="alert(1)">&'`;
  const r = session("review-c", { text: evil, tool: evil, review: { status: "done", findings: [{ ...finding("fix", evil), file: evil }] } });
  const b = build(session("build", { text: evil, round: { status: "fail", cause: evil } }), [r], { ci: [{ command: evil, ok: false, output: evil }] });
  const v = item({ name: evil, title: evil, builds: [b], item: { ...ready, title: evil, body: evil, doneWhen: evil, spec: evil } });
  const s = status({ reviewers: ["c", evil], current: v, backlog: [evil], queue: [{ name: evil, error: evil }], done: [{ ...v, closing: { at: at(1), text: evil, result: "stuck" } }], run: "paused", paused: evil });
  const docs = ["item", "1-build", "1-ci", "1-review-c", evil].map((d) => panel(s, evil, d));
  for (const html of [page(s), ...docs, panel(s, "other", evil), panel(status({ backlog: [evil] }), evil, "")]) {
    assert.ok(!html.includes("<img"), html.slice(0, 200));
    assert.ok(!html.includes('onerror="'), "nor ends an attribute");
  }
});

test("the panel of an item lists its builds' fields, and opens the one asked for", () => {
  const s = status({ current: item({ item: ready, builds: [build(session("build"), [reviewed("a_b", finding("fix"))], { ci: [] })] }) });
  const nav = (html: string) => [...html.matchAll(/<button data-q="([^"]*)"( aria-current="true")?><span class="dot (\w*)"><\/span>([^<]*)</g)].map((m) => [m[1], Boolean(m[2]), m[3], m[4]]);
  const q = (d: string) => `name=012-b&#38;doc=${d}`;
  assert.deepEqual(nav(panel(s, "012-b", "1-review-a_b")), [[q("item"), false, "", "Item"], [q("1-build"), false, "ok", "Builder"], [q("1-review-a_b"), true, "warn", "a:b"]], "a field with nothing behind it is left out");
  assert.deepEqual(nav(panel(s, "012-b", "1-ci")).map((n) => n[1]), [true, false, false], "and cannot be opened");
  assert.match(panel(s, "012-b", "1-review-a_b"), /<p>Build 1<\/p>[^]*<h3>a:b, build 1: 1 to fix<\/h3>/);
});

test("the item's text, its closing line and its facts", () => {
  const text = (over: Partial<ItemView>) => panel(status({ done: [{ ...ended("shipped"), ...over }] }), "010-d", "item");
  assert.match(text({ item: ready }), /<h2 id="dt">Item D<\/h2><p class="sub">010-d<\/p>[^]*<p class="text">010-d shipped: why<\/p><dl><dt>Kind<\/dt><dd>feature<\/dd><dt>Done when<\/dt><dd>it works<\/dd><dt>Spec<\/dt><dd>s\.md<\/dd><dt>Source<\/dt><dd>brain<\/dd><\/dl><p class="text">The body\.<\/p>/);
  assert.match(text({}), /The item's text was not kept: it was picked by a version before 0\.7\.0\./);
  assert.match(text({ item: { name: "010-d", error: "line 1" } }), /<p class="error">The queue file cannot be read: line 1<\/p>/);
  const queued = panel(status({ queue: [ready] }), "011-a", "item");
  assert.match(queued, /<h2 id="dt">Item A<\/h2><p class="sub">011-a<\/p>[^]*<div class="db alone"><article[^>]*><dl>/);
  assert.match(panel(status({ queue: [{ name: "010-x", error: "e" }] }), "010-x", "item"), /<h2 id="dt">010-x<\/h2>/);
  assert.match(panel(status({ backlog: ["a line"] }), "a line", "item"), /<h2 id="dt">Backlog line<\/h2><\/div>[^]*<p class="text">a line<\/p>/);
  assert.match(panel(status(), "gone", "item"), /<h2 id="dt">gone<\/h2><\/div>[^]*<p class="text">This item is no longer here\.<\/p>/);
  assert.match(panel(status({ current: { name: "012-b", error: "x" } }), "012-b", "item"), /no longer here/);
});

test("what a field opens", () => {
  const b = (over: Partial<Session>) => doc(build(session("build", over)), "1-build");
  assert.equal(b({ text: "Done." }), `<h3>Builder, build 1: built</h3><p class="text">The builder reports that it is done.</p><h4>Last message</h4><p class="text">Done.</p>`);
  assert.match(b({ round: { status: "fail", cause: "no key" } }), /The builder reports fail: no key</);
  assert.match(b({ round: null }), /The session ended without a report\.</);
  assert.match(b({ ended: false, round: null }), /No report yet\.</);
  assert.match(doc(build(session("build", { ended: false, round: null })), "1-build", { run: "stopped" }), /cut off before its report\.</);

  const ci = (line: Partial<Line> | null, reviews: Session[] = []) => doc(build(session("build"), reviews, line), "1-ci");
  assert.equal(ci({ ci: [{ command: "npm test", ok: true, output: "fine" }, { command: "npm run lint", ok: false, output: "" }], rejected: "red" }), `<h3>CI, build 1: failed</h3><h4>Passed: <code>npm test</code></h4><pre>fine</pre><h4>Failed: <code>npm run lint</code></h4><pre>No output.</pre>`);
  assert.match(ci({ rejected: "Not committed: a.ts" }), /<p class="text">CI did not run\. Not committed: a\.ts<\/p>$/);
  assert.match(ci(null, [reviewed("c")]), /<p>No output is kept for this build\.<\/p>$/);

  const r = (over: Partial<Session>, s = {}) => doc(build(session("build"), [session("review-c", over)]), "1-review-c", s);
  assert.match(r({ ended: false, text: "I read" }), /<p>Still reading\.<\/p><h4>Last message<\/h4><p class="text">I read<\/p>$/);
  assert.match(r({ ended: false }, { run: "stopped" }), /<p>The session was cut off before its report\.<\/p>$/);
  assert.match(r({}), /<p>The session ended without a report\.<\/p>$/);
  assert.match(r({ review: { status: "reviewer failed", reason: "no diff" } }), /<p class="text">The review failed: no diff<\/p>$/);
  assert.match(r({ review: { status: "done", findings: [] } }), /<p>Nothing found\.<\/p>$/);
  const all = r({ review: { status: "done", findings: [finding("fix", "one"), finding("old-bug", "two"), finding("cosmetic", "three")] } });
  assert.match(all, /<ul class="findings"><li class="fix"><b>To fix<\/b> <code>a\.ts:7<\/code><p>one<\/p><\/li><li class="old-bug"><b>Old bug, filed for later<\/b>[^]*<li class="cosmetic"><b>Smaller, filed for later<\/b>[^]*<\/ul>$/);
});

// The markup as a whole, which the rules above only touch in places. After a change that is meant: look at the page in
// a browser, then run `UPDATE=1 node --test test/page.test.ts` and read the diff.
test("the page and the panel of a run in review are the stored ones", () => {
  const line = (minute: number, step: Step | null, next: Step | null, over: Partial<Line> = {}): Line => ({ at: at(minute), step, next, ...over });
  const red = line(9, "build", "build", { ci: [{ command: "npm test", ok: false, output: "1 failing" }], rejected: "red" });
  const green = line(19, "build", "review", { ci: [{ command: "npm test", ok: true, output: "ok" }] });
  const v = item({
    item: ready,
    path: [line(1, null, "build"), red, green],
    builds: [{ ...build(session("build")), line: red }, { ...build(session("build"), [reviewed("a_b", finding("fix")), session("review-c", { ended: false, cost: null, text: "I read the diff.", tool: "Read: a.ts", last: ms(59) })]), line: green }],
    open: true,
  });
  const s = status({
    usage: { five_hour: { utilization: 0.46, resetsAt: ms(90) / 1000, status: "allowed" }, seven_day: { utilization: 0.85, resetsAt: null, status: "allowed" } },
    current: v, backlog: ["a line"], queue: [ready], done: [ended("stuck", 2), ended("shipped")],
  });
  const html = `${page(s).replace(/<style>[^]*?<\/style>/, "<style></style>").replace(/<script>[^]*?<\/script>/, "<script></script>")}\n${panel(s, "012-b", "2-review-a_b")}\n`.replace(/></g, ">\n<");
  // Not .html: Stryker writes a comment into the scripts of every HTML file it copies.
  const stored = join(import.meta.dirname, "fixtures", "status-page.txt");
  if (process.env.UPDATE) writeFileSync(stored, html);
  assert.equal(html, readFileSync(stored, "utf8").replace(/\r\n/g, "\n"));
});
