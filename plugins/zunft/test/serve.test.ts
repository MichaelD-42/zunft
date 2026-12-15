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
    "<p>lock: 4242</p>\n<p>paused: usage five_hour at 70%, resets 2026-12-15T09:00:00.000Z</p>",
    "<li>011-z: round, round 0, fix round 0, denials 0, Beschau veto: none</li>",
    "<li>012-b: fix, round 3, fix round 1, denials 2, Beschau veto: touches the CLI</li>",
    "<li>013-broken: <em>state does not match its schema</em></li>",
    "<li>010-bad: <em>line 1: the first line must be the title, `# &lt;title&gt;`</em></li><li>011-a: Item A (feature)</li>",
    "<li>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</li><li>second</li>",
    "<li>Shipped A</li><li>Shipped B</li>",
  ])
    assert.ok(html.includes(s), s);
  assert.ok(!html.includes("<script"));
});

test("GET / with no state, lock or usage shows a free lock, no pause and empty lists", async (t) => {
  const repo = temp(t);
  write(repo, ".zunft/config.json", "{}");
  const html = await (await fetch((await started(t, repo)).url)).text();
  assert.ok(html.includes("<h2>Run</h2>\n<p>lock: free</p>\n<p>not paused</p>\n<p>none</p>\n<h2>Queue</h2>\n<p>none</p>"), html);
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
