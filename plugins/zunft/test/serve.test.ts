import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, rmSync, utimesSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DEFAULTS } from "../src/config.ts";
import { fresh } from "../src/route.ts";
import { serve, statusData, type ItemView } from "../src/serve.ts";
import type { State } from "../src/state.ts";
import type { Line } from "../src/steps.ts";
import { git, temp, write, type T } from "./helpers.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 8, minute)).toISOString();
const ms = (minute: number) => Date.parse(at(minute));
const clock = () => new Date(at(60));
const MIN = 60_000;

const state = (name: string, step: "build" | "review" = "review"): State => ({
  name,
  at: step === "build" ? { step, rejected: null } : { step },
  worktree: "/tmp/w",
  sessionId: null,
  history: { ...fresh(name), rounds: 3 },
});

const ITEM = "# Item A\nkind: feature\ndone when: x\nspec: s.md\n\nbody\n";
const usage = (utilization: number) => JSON.stringify({ five_hour: { utilization, resetsAt: ms(120) / 1000, status: "allowed_warning" } });
const says = (minute: number, id: string) => JSON.stringify({ type: "assistant", timestamp: at(minute), session_id: id, message: { content: [{ type: "text", text: "x" }] } });
const ends = (id: string, total: number) => JSON.stringify({ type: "result", session_id: id, total_cost_usd: total });

const steps = (repo: string, name: string, ...lines: Line[]) => write(repo, `.zunft/state/log/${name}/steps.jsonl`, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
/** A session's log from `from` to `to`; without a cost it has not ended. */
const log = (repo: string, name: string, file: string, id: string, from: number, to: number, cost?: number) =>
  write(repo, `.zunft/state/log/${name}/${file}.jsonl`, [says(from, id), says(to, id), ...(cost === undefined ? [] : [ends(id, cost)])].join("\n"));

function repoWith(t: T, config = "{}"): string {
  const repo = temp(t);
  write(repo, ".zunft/config.json", config);
  return repo;
}

/** A repo whose item 012-b is in review, with a broken queue file, a good one, a backlog and usage past the threshold. */
function fixture(t: T): string {
  const repo = repoWith(t, JSON.stringify({ usageThreshold: 0.5, reviewers: ["code-review"] }));
  write(repo, ".zunft/state/012-b.json", JSON.stringify(state("012-b")));
  write(repo, ".zunft/state/012-b.json.tmp", "{half");
  write(repo, ".zunft/state/usage", usage(0.7));
  write(repo, ".brain/queue/011-a.md", ITEM);
  write(repo, ".brain/queue/010-bad.md", "no title\n");
  write(repo, ".brain/queue/012-b.md", ITEM);
  write(repo, ".brain/backlog.md", "# Backlog\n\n- [ ] open one\n- [x] done one\n- [ ] open two\n");
  return repo;
}

const running = (repo: string) => write(repo, ".zunft/state/lock", String(process.pid));
const currentOf = async (repo: string) => (await statusData(repo, clock)).current as ItemView;

test("statusData shows the item in progress, the rest of the queue in pick order, and the open backlog", async (t) => {
  const s = await statusData(fixture(t), clock);
  assert.equal(s.current!.name, "012-b");
  assert.deepEqual(s.queue.map((q) => [q.name, "error" in q]), [["010-bad", true], ["011-a", false]], "the item in progress does not wait as well");
  assert.deepEqual(s.backlog, ["open one", "open two"]);
  assert.deepEqual([s.threshold, s.reviewers, s.now], [0.5, ["code-review"], ms(60)]);
  assert.equal(s.usage.five_hour!.utilization, 0.7);
  assert.equal(s.paused, "paused: usage five_hour at 70%, resets 2026-12-20T10:00:00.000Z");
});

test("an empty repo has nothing to show, and a config that cannot be read gives the defaults", async (t) => {
  const repo = repoWith(t, "nope");
  assert.deepEqual(await statusData(repo, clock), {
    run: "idle", paused: null, usage: {}, threshold: DEFAULTS.usageThreshold, reviewers: DEFAULTS.reviewers, now: ms(60), current: null, backlog: [], queue: [], done: [],
  });
});

test("queue, backlog and config are the ones on origin/main, which the loop reads, not the checkout's", async (t) => {
  const repo = fixture(t);
  const origin = join(temp(t), "origin.git");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "init", "-q", "--bare", "-b", "main", origin);
  for (const args of [["config", "user.email", "t@example.invalid"], ["config", "user.name", "t"], ["remote", "add", "origin", origin]]) git(repo, ...args);
  write(repo, ".brain/queue/notes.txt", "not an item");
  git(repo, "add", ".brain", ".zunft/config.json");
  git(repo, "commit", "-qm", "x");
  git(repo, "push", "-q", "origin", "main");
  // The checkout goes its own way: an item taken out, one not pushed yet, another backlog, another config.
  rmSync(join(repo, ".brain/queue/011-a.md"));
  write(repo, ".brain/queue/013-local.md", ITEM);
  write(repo, ".brain/backlog.md", "- [ ] local\n");
  write(repo, ".zunft/config.json", "{}");
  const s = await statusData(repo, clock);
  assert.deepEqual(s.queue.map((q) => [q.name, "error" in q]), [["010-bad", true], ["011-a", false]]);
  assert.deepEqual([s.backlog, s.threshold, s.reviewers], [["open one", "open two"], 0.5, ["code-review"]]);
});

test("a run is going only while the process in the lock lives; without one it is paused, stopped or idle", async (t) => {
  const repo = fixture(t);
  const run = async () => (await statusData(repo, clock)).run;
  assert.equal(await run(), "paused");
  write(repo, ".zunft/state/usage", usage(0.1));
  assert.equal(await run(), "stopped", "no lock file, and an item in progress");
  write(repo, ".zunft/state/lock", "999999999");
  assert.equal(await run(), "stopped", "a lock left by a run that died");
  running(repo);
  assert.equal(await run(), "running");
  write(repo, ".zunft/state/usage", usage(0.7));
  assert.equal(await run(), "running", "the run that goes on is what the user asks about");
  rmSync(join(repo, ".zunft/state/012-b.json"));
  rmSync(join(repo, ".zunft/state/lock"));
  write(repo, ".zunft/state/usage", usage(0.1));
  assert.equal(await run(), "idle");
});

test("a state file that does not fit its schema shows as its error", async (t) => {
  const repo = fixture(t);
  write(repo, ".zunft/state/012-b.json", "{}");
  assert.deepEqual((await statusData(repo, clock)).current, { name: "012-b", error: "state does not match its schema" });
});

test("the item in progress: its builds with the decision after each, its path, its time and its cost", async (t) => {
  const repo = fixture(t);
  running(repo);
  const item = { name: "012-b", title: "Item B", kind: "feature" as const } as Line["item"];
  steps(
    repo,
    "012-b",
    { at: at(0), step: null, next: "build" },
    { at: at(5), step: "stuck", next: null, closing: "012-b stuck: x" },
    { at: at(10), step: null, next: "build", item },
    { at: at(21), step: "build", next: "build", rejected: "red" },
    { at: at(31), step: "build", next: "review", ci: [] },
  );
  log(repo, "012-b", "build-1", "s1", 11, 20, 1);
  log(repo, "012-b", "build-2", "s1", 22, 30, 1.5);
  log(repo, "012-b", "review-code-review-1", "s2", 32, 40);
  const v = await currentOf(repo);
  assert.deepEqual([v.title, v.item, v.step], ["Item B", item, "review"]);
  assert.deepEqual(v.builds.map((b) => b.line?.rejected ?? b.line?.next), ["red", "review"]);
  assert.deepEqual(v.builds.map((b) => b.time / MIN), [10, 38], "the last build runs on; the first ended with its decision");
  assert.deepEqual(v.builds.map((b) => b.cost), [1, 0.5]);
  assert.deepEqual(v.path.map((l) => l.at), [at(10), at(21), at(31)], "since it was last picked");
  assert.equal(v.time / MIN, 5 + 50, "the first pick to its end, and the second until now");
  assert.deepEqual([v.cost, v.open, v.closing], [1.5, true, null]);
  assert.equal(v.sessions.length, 3);

  rmSync(join(repo, ".zunft/state/lock"));
  const stopped = await currentOf(repo);
  assert.equal(stopped.builds[1].time / MIN, 18, "no run goes on, so the time ends with the last message");
  assert.equal(stopped.time / MIN, 5 + 30);
});

test("a shipping item's last build no longer grows", async (t) => {
  const repo = fixture(t);
  running(repo);
  write(repo, ".zunft/state/012-b.json", JSON.stringify({ ...state("012-b"), at: { step: "ship", commit: "abc" } }));
  log(repo, "012-b", "build-1", "s1", 11, 20, 1);
  assert.equal((await currentOf(repo)).builds[0].time / MIN, 9);
  write(repo, ".zunft/state/012-b.json", JSON.stringify(state("012-b", "build")));
  assert.equal((await currentOf(repo)).builds[0].time / MIN, 49);
});

test("a run of a version before 0.7.0 has no lines: its sessions give the time, and its name the title", async (t) => {
  const repo = fixture(t);
  log(repo, "012-b", "build-1", "s1", 11, 20, 1);
  const v = await currentOf(repo);
  assert.deepEqual([v.title, v.item, v.path, v.builds[0].line, v.time / MIN, v.open], ["012-b", null, [], null, 9, false]);
  rmSync(join(repo, ".zunft/state/log"), { recursive: true });
  assert.deepEqual([(await currentOf(repo)).time, (await currentOf(repo)).builds], [0, []]);
});

test("an item whose queue file could not be read keeps that error, and its name as the title", async (t) => {
  const repo = fixture(t);
  steps(repo, "012-b", { at: at(0), step: null, next: "build", item: { name: "012-b", error: "line 1: x" } });
  const v = await currentOf(repo);
  assert.deepEqual([v.title, v.item], ["012-b", { name: "012-b", error: "line 1: x" }]);
});

test("done holds the last ten that ended, stuck ones first, without the queued and the current one", async (t) => {
  const repo = fixture(t);
  const end = (name: string, minute: number, closing?: string) => {
    steps(repo, name, { at: at(0), step: null, next: "build" }, { at: at(minute), step: "ship", next: null, closing });
    const when = new Date(at(minute));
    utimesSync(join(repo, `.zunft/state/log/${name}/steps.jsonl`), when, when);
  };
  for (let i = 1; i <= 11; i++) end(`1${String(i).padStart(2, "0")}-x`, i, `1${String(i).padStart(2, "0")}-x shipped at abc`);
  end("105-x", 5, "105-x stuck at review: y");
  end("104-x", 4, "104-x closed: already there");
  end("011-a", 20, "011-a stuck: queued again");
  end("012-b", 21, "012-b stuck: picked again");
  log(repo, "100-old", "build-1", "s", 1, 2, 1); // a run before 0.7.0 wrote no lines
  const { done } = await statusData(repo, clock);
  assert.deepEqual(done.map((d) => d.name), ["105-x", "111-x", "110-x", "109-x", "108-x", "107-x", "106-x", "104-x", "103-x", "102-x"]);
  assert.deepEqual([done[0], done[1], done[7]].map((d) => d.closing!.result), ["stuck", "shipped", "closed"]);
  assert.deepEqual(done[0].closing, { at: at(5), text: "105-x stuck at review: y", result: "stuck" });
  assert.deepEqual([done[0].step, done[0].time / MIN], [null, 5]);
});

test("an item that was cut off and is not in progress any more is not done", async (t) => {
  const repo = repoWith(t);
  steps(repo, "001-x", { at: at(0), step: null, next: "build" });
  assert.deepEqual((await statusData(repo, clock)).done, []);
});

/** The page server over `repo` on a free port, closed after the test; its base URL. */
async function started(t: T, repo: string): Promise<{ url: string; address: string; port: number }> {
  const server = await serve(repo, 0, clock);
  t.after(() => server.close());
  const a = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${a.port}`, address: a.address, port: a.port };
}

test("GET / is the page, /item a side panel, /state.json the data", async (t) => {
  const repo = fixture(t);
  const { url } = await started(t, repo);
  const page = await fetch(`${url}/`);
  assert.deepEqual([page.status, page.headers.get("content-type")], [200, "text/html; charset=utf-8"]);
  assert.match(await page.text(), /^<!DOCTYPE html>[^]*012-b/);
  const item = await fetch(`${url}/item?name=011-a&doc=item`);
  assert.deepEqual([item.status, item.headers.get("content-type")], [200, "text/html; charset=utf-8"]);
  assert.match(await item.text(), /^<div class="dh">[^]*Item A/);
  assert.match(await (await fetch(`${url}/item`)).text(), /This item is no longer here/);
  const data = await fetch(`${url}/state.json`);
  assert.deepEqual([data.status, data.headers.get("content-type")], [200, "application/json; charset=utf-8"]);
  assert.deepEqual(await data.json(), JSON.parse(JSON.stringify(await statusData(repo, clock))));
});

test("/item opens the field asked for", async (t) => {
  const repo = fixture(t);
  log(repo, "012-b", "build-1", "s1", 11, 20, 1);
  const { url } = await started(t, repo);
  assert.match(await (await fetch(`${url}/item?name=012-b&doc=1-build`)).text(), /<h3>Builder, build 1/);
});

test("a request under another host name is refused, so no website can read the page through its own name", async (t) => {
  const { port } = await started(t, fixture(t));
  const ask = (host: string) =>
    new Promise<[number, string]>((done, fail) => {
      const r = request({ host: "127.0.0.1", port, headers: { host } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d)).on("end", () => done([res.statusCode!, body]));
      });
      r.on("error", fail).end();
    });
  for (const host of ["evil.example", `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, `x127.0.0.1:${port}`, `127.0.0.1:${port}x`, "127a0b0c1"])
    assert.deepEqual(await ask(host), [403, "wrong Host header"], host);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, "localhost"]) assert.equal((await ask(host))[0], 200, host);
});

test("a file that cannot be read answers 500 with the error", async (t) => {
  const repo = fixture(t);
  rmSync(join(repo, ".brain", "backlog.md"));
  write(repo, ".brain/backlog.md/x", "");
  const r = await fetch((await started(t, repo)).url);
  assert.deepEqual([r.status, r.headers.get("content-type")], [500, "text/plain; charset=utf-8"]);
  assert.match(await r.text(), /EISDIR/);
});

test("a port in use rejects", async (t) => {
  const repo = fixture(t);
  const { port } = await started(t, repo);
  await assert.rejects(serve(repo, port, clock), /EADDRINUSE/);
});

test("each request reads the files afresh", async (t) => {
  const repo = fixture(t);
  const { url } = await started(t, repo);
  await fetch(url + "/state.json").then((r) => r.json());
  write(repo, ".brain/backlog.md", "- [ ] new line\n");
  assert.deepEqual((await (await fetch(url + "/state.json")).json()).backlog, ["new line"]);
});

test("another method is 405, another path 404, nothing is written, and the server listens on 127.0.0.1 only", async (t) => {
  const repo = fixture(t);
  const before = readdirSync(join(repo, ".zunft", "state")).sort();
  const { url, address } = await started(t, repo);
  assert.equal(address, "127.0.0.1");
  for (const path of ["/", "/item", "/state.json"])
    for (const method of ["POST", "PUT", "DELETE"]) {
      const r = await fetch(url + path, { method });
      assert.deepEqual([r.status, r.headers.get("allow")], [405, "GET"], `${method} ${path}`);
    }
  for (const path of ["/x", "/state.json/", "/../config.json", "/.zunft/state/012-b.json"]) assert.equal((await fetch(url + path)).status, 404, path);
  assert.deepEqual(readdirSync(join(repo, ".zunft", "state")).sort(), before);
});
