import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fresh } from "../src/route.ts";
import { serve, statusData } from "../src/serve.ts";
import type { State } from "../src/state.ts";
import { temp, write, type T } from "./helpers.ts";

const clock = () => new Date("2026-12-15T08:00:00Z");

const state: State = {
  name: "012-b",
  at: { step: "fix", fixRound: 1, from: "abc1234" },
  worktree: "/tmp/w",
  sessionId: null,
  records: [],
  skills: [],
  denials: 2,
  history: { ...fresh("012-b"), rounds: 3, fixRounds: 1, veto: "touches the CLI" },
  requeue: null,
};

const ITEM = "# Item A\nkind: feature\ndone when: x\nspec: s.md\n\nbody\n";

const usage = (utilization: number) => JSON.stringify({ rateLimitType: "five_hour", utilization, resetsAt: 1797325200, status: "allowed_warning" });

/** A repo with states, a usage record past the config's threshold, the lock, a queue, a backlog and today's journal. */
function fixture(t: T): string {
  const repo = temp(t);
  write(repo, ".zunft/config.json", JSON.stringify({ usageThreshold: 0.5 }));
  write(repo, ".zunft/state/012-b.json", JSON.stringify(state));
  write(repo, ".zunft/state/012-b.json.tmp", "{half");
  write(repo, ".zunft/state/011-z.json", JSON.stringify({ ...state, name: "011-z", at: { step: "round" }, denials: 0, history: fresh("011-z") }));
  write(repo, ".zunft/state/013-broken.json", "{}");
  write(repo, ".zunft/state/usage.json", usage(0.7));
  write(repo, ".zunft/state/lock", "4242");
  write(repo, ".brain/queue/011-a.md", ITEM);
  write(repo, ".brain/queue/010-bad.md", "no title\n");
  write(repo, ".brain/backlog.md", "# Backlog\n\n- [ ] open one\n- [x] done one\n- [ ] open two\n");
  write(repo, ".brain/journal/2026-12-15.md", "# 2026-12-15\n\n## Shipped A\ntext\n## Shipped B\n");
  write(repo, ".brain/journal/2026-12-14.md", "## Yesterday\n");
  return repo;
}

test("statusData shows the run, the queue in pick order, the open backlog and today's journal", async (t) => {
  const data = await statusData(fixture(t), clock);
  assert.deepEqual(data, {
    today: "2026-12-15",
    lock: "4242",
    paused: "paused: usage five_hour at 70%, resets 2026-12-15T09:00:00.000Z",
    run: [
      { name: "011-z", step: "round", round: 0, fixRound: 0, denials: 0, veto: null },
      { name: "012-b", step: "fix", round: 3, fixRound: 1, denials: 2, veto: "touches the CLI" },
      { name: "013-broken", error: "state does not match its schema" },
    ],
    queue: [
      { name: "010-bad", error: "line 1: the first line must be the title, `# <title>`" },
      { name: "011-a", title: "Item A", kind: "feature" },
    ],
    backlog: ["open one", "open two"],
    journal: ["Shipped A", "Shipped B"],
  });
});

/** The page server over `repo` on a free port, closed after the test; its base URL. */
async function started(t: T, repo: string): Promise<{ url: string; address: string }> {
  const server = await serve(repo, 0, clock);
  t.after(() => server.close());
  const a = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${a.port}`, address: a.address };
}

test("GET / is the page: names, the refresh tag, escaped file text, and no script", async (t) => {
  const repo = fixture(t);
  write(repo, ".brain/backlog.md", "- [ ] <script>alert(1)</script> & co\n- [ ] second\n");
  const { url } = await started(t, repo);
  const r = await fetch(url + "/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type")!, /^text\/html; charset=utf-8/);
  const html = await r.text();
  for (const s of [
    '<meta http-equiv="refresh" content="5">',
    "lock <b>held by 4242</b>",
    '<div class="alert">paused: usage five_hour at 70%, resets 2026-12-15T09:00:00.000Z</div>',
    '<h3>011-z <small>round</small></h3>',
    '<div class="step now">round</div>',
    '<h3>012-b <small>fix</small></h3>',
    '<div class="step done">review</div><div class="step now">fix</div><div class="step ">fixCheck</div>',
    "<div><b>3</b>rounds</div><div><b>1</b>fix rounds</div><div><b>2</b>denials</div>",
    '<p class="veto">Beschau veto: touches the CLI</p>',
    '<h3>013-broken</h3><p class="bad">state does not match its schema</p>',
    '<span class="bad">line 1: the first line must be the title, `# &lt;title&gt;`</span>',
    '<li class="next"><span class="name">011-a</span>Item A<span class="tag">feature</span></li>',
    "<li>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</li><li>second</li>",
    "<li>Shipped A</li><li>Shipped B</li>",
    // The lights: a held lock and a run are busy, a pause is an error, and only readable items count as queued.
    '<span class="dot busy"></span>lock <b>held by 4242</b>',
    '<span class="dot err"></span>usage <b>paused</b>',
    '<span class="dot busy"></span>in flight <b>3</b>',
    '<span class="dot ok"></span>queued <b>1</b>',
    // Items sit side by side with nothing between them, and an item without a veto ends on its stats.
    '<div><b>0</b>denials</div></div></div><div class="item"><h3>012-b',
    '</span></li><li class="next">',
  ])
    assert.ok(html.includes(s), s);
  assert.ok(!html.includes("<script"));
});

test("GET / with no state, lock or usage shows a free lock, no pause and empty lists", async (t) => {
  const repo = temp(t);
  write(repo, ".zunft/config.json", "{}");
  const html = await (await fetch((await started(t, repo)).url)).text();
  for (const s of [
    '<span class="dot ok"></span>lock <b>free</b>',
    '<span class="dot ok"></span>usage <b>not paused</b>',
    '<span class="dot "></span>in flight <b>0</b>',
    '<span class="dot "></span>queued <b>0</b>',
    "</header>\n\n<main>",
    "No item in flight.",
    "Queue empty.",
    "Nothing yet today.",
    "Backlog empty.",
  ])
    assert.ok(html.includes(s), s);
});

test("only the first readable queue item is marked next, and a stuck item's step is lit as stuck", async (t) => {
  const repo = fixture(t);
  write(repo, ".brain/queue/012-c.md", ITEM.replace("Item A", "Item C"));
  const stuck: State = { ...state, name: "014-s", at: { step: "stuck", why: { kind: "findings", step: "review", text: "x" } } };
  write(repo, ".zunft/state/014-s.json", JSON.stringify(stuck));
  const html = await (await fetch((await started(t, repo)).url)).text();
  assert.ok(html.includes('<li><span class="name">012-c</span>Item C'), "a later item is not next");
  assert.ok(html.includes("queued <b>2</b>"), "two readable items next to one broken one");
  assert.ok(html.includes('<div class="step done">ship</div><div class="step stuck">stuck</div><div class="step ">close</div>'), html);
});

test("a malformed config gives the default usage threshold", async (t) => {
  const repo = fixture(t);
  write(repo, ".zunft/config.json", "nope");
  assert.equal((await statusData(repo, clock)).paused, null, "0.7 is under the default 0.8");
});

test("a file that cannot be read answers 500 with the error", async (t) => {
  const repo = fixture(t);
  rmSync(join(repo, ".brain", "backlog.md"));
  write(repo, ".brain/backlog.md/x", "");
  const r = await fetch((await started(t, repo)).url);
  assert.equal(r.status, 500);
  assert.match(r.headers.get("content-type")!, /^text\/plain/);
  assert.match(await r.text(), /EISDIR/);
});

test("a port in use rejects", async (t) => {
  const repo = fixture(t);
  const { url } = await started(t, repo);
  await assert.rejects(serve(repo, Number(new URL(url).port), clock), /EADDRINUSE/);
});

test("GET /state.json is statusData as JSON", async (t) => {
  const repo = fixture(t);
  const { url } = await started(t, repo);
  const r = await fetch(url + "/state.json");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type")!, /^application\/json/);
  assert.deepEqual(await r.json(), await statusData(repo, clock));
});

test("each request reads the files afresh", async (t) => {
  const repo = fixture(t);
  const { url } = await started(t, repo);
  await fetch(url + "/state.json").then((r) => r.json());
  write(repo, ".brain/backlog.md", "- [ ] new line\n");
  assert.deepEqual((await (await fetch(url + "/state.json")).json()).backlog, ["new line"]);
});

test("another method is 405, another path 404, and the server listens on 127.0.0.1 only", async (t) => {
  const repo = fixture(t);
  const before = readdirSync(join(repo, ".zunft", "state")).sort();
  const { url, address } = await started(t, repo);
  assert.equal(address, "127.0.0.1");
  for (const method of ["POST", "PUT", "DELETE"]) {
    const r = await fetch(url + "/", { method });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get("allow"), "GET");
  }
  assert.equal((await fetch(url + "/state.json", { method: "POST" })).status, 405);
  for (const path of ["/x", "/state.json/", "/../config.json", "/.zunft/state/012-b.json"]) assert.equal((await fetch(url + path)).status, 404, path);
  assert.deepEqual(readdirSync(join(repo, ".zunft", "state")).sort(), before, "nothing written");
});

test("statusData with no state shows an empty run", async (t) => {
  const repo = temp(t);
  write(repo, ".zunft/config.json", "{}");
  assert.deepEqual(await statusData(repo, clock), { today: "2026-12-15", lock: null, paused: null, run: [], queue: [], backlog: [], journal: [] });
});
