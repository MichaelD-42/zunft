import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLock, parseState, parseUsage, readState, releaseLock, writeState, type State } from "../src/state.ts";
import { fresh } from "../src/route.ts";

function tempDir(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "zunft-state-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, ".zunft", "state");
}

const state: State = {
  name: "011-x",
  at: { step: "fixCheck", fixRound: 2, from: "abc1234" },
  worktree: "/tmp/w",
  sessionId: "5f1c2a9e-0b7d-4e44-9a51-2f7c0e8d1b33",
  records: [
    { kind: "test-edit", path: "test/a.test.ts" },
    { kind: "unplanned", path: "src/b.ts" },
  ],
  skills: ["mattpocock-skills:tdd"],
  denials: 2,
  history: {
    ...fresh("011-x"),
    rounds: 3,
    lastPassed: 12,
    reviewerFailures: { "code-review": 1 },
    findings: [{ reviewer: "code-review", severity: "Important", tag: "fix", file: "a.ts", line: 3, summary: "s" }],
  },
  requeue: { title: "X", text: "# X\n", ruling: "do Y", followUps: ["split Z"] },
};

test("a written state reads back the same", async (t) => {
  const dir = tempDir(t);
  await writeState(dir, state);
  assert.deepEqual(await readState(dir, "011-x"), state);
  await writeState(dir, { ...state, at: { step: "ship" } });
  assert.deepEqual(await readState(dir, "011-x"), { ...state, at: { step: "ship" } });
  assert.deepEqual(readdirSync(dir), ["011-x.json"]);
});

test("no state file reads as null", async (t) => {
  assert.equal(await readState(tempDir(t), "011-x"), null);
});

test("a crash between the temp write and the rename leaves the old state", async (t) => {
  const dir = tempDir(t);
  await writeState(dir, state);
  // What a crash mid-write leaves: a half-written temp file beside the state.
  writeFileSync(join(dir, "011-x.json.tmp"), '{"name": "011-x", "at": {"st');
  assert.deepEqual(await readState(dir, "011-x"), state);
  const later = { ...state, history: { ...state.history, rounds: 4 } };
  await writeState(dir, later);
  assert.deepEqual(await readState(dir, "011-x"), later);
});

test("a state of the wrong shape is a typed error", () => {
  const good = JSON.parse(JSON.stringify(state));
  const broken = [
    "not json",
    "[]",
    JSON.stringify({ ...good, at: { step: "lunch" } }),
    JSON.stringify({ ...good, at: { step: "fix" } }),
    JSON.stringify({ ...good, at: { step: "fix", fixRound: 3, from: "a" } }),
    JSON.stringify({ ...good, at: { step: "fix", fixRound: 1 } }),
    JSON.stringify({ ...good, at: { step: "beschau", fixRound: 0, extra: 1 } }),
    JSON.stringify({ ...good, at: { step: "beschau", fixRound: 1 } }),
    JSON.stringify({ ...good, at: { step: "beschau", fixRound: 0, from: "a" } }),
    JSON.stringify({ ...good, at: { step: "stuck" } }),
    JSON.stringify({ ...good, at: { step: "stuck", why: { kind: "bored", step: "round", text: "" } } }),
    JSON.stringify({ ...good, at: { step: "close" } }),
    JSON.stringify({ ...good, at: { step: "close", after: "lunch" } }),
    JSON.stringify({ ...good, requeue: { title: "X", text: "", ruling: "", followUps: [1] } }),
    JSON.stringify({ ...good, notedHead: "abc" }),
    JSON.stringify({ ...good, worktree: undefined }),
    JSON.stringify({ ...good, colour: "red" }),
    JSON.stringify({ ...good, history: { ...good.history, rounds: "3" } }),
    JSON.stringify({ ...good, history: { ...good.history, findings: [{ file: "a.ts" }] } }),
    JSON.stringify({ ...good, history: { ...good.history, reviewerFailures: { a: "1" } } }),
    JSON.stringify({ ...good, records: ["edited test/a.test.ts"] }),
    JSON.stringify({ ...good, records: [{ kind: "lunch", path: "a" }] }),
    JSON.stringify({ ...good, skills: [1] }),
    JSON.stringify({ ...good, skills: undefined }),
    JSON.stringify({ ...good, denials: -1 }),
    JSON.stringify({ ...good, denials: undefined }),
  ];
  for (const json of broken) assert.ok("error" in parseState(json), json);
  assert.deepEqual(parseState(JSON.stringify(state)), state);
  for (const at of [
    { step: "beschau", fixRound: 0 },
    { step: "beschau", fixRound: 1, from: "a" },
    { step: "fix", fixRound: 2, from: "a" },
    { step: "close", after: "ship" },
  ] as const)
    assert.deepEqual(parseState(JSON.stringify({ ...good, at })), { ...state, at }, JSON.stringify(at));
  assert.deepEqual(parseState(JSON.stringify({ ...good, requeue: null })), { ...state, requeue: null });
});

test("every value the schema allows parses, and each error says which kind", () => {
  const kinds = ["needs-approval", "no-progress", "findings", "reviewer-failed", "vetoes", "stale-worktree", "ship-failed", "malformed", "red-baseline"] as const;
  for (const kind of kinds) {
    const s: State = { ...state, at: { step: "stuck", why: { kind, step: "round", text: "" } } };
    assert.deepEqual(parseState(JSON.stringify(s)), s, kind);
  }
  for (const severity of ["Critical", "Important", "Minor"] as const)
    for (const tag of ["fix", "follow-up"] as const) {
      const f = { ...state.history.findings[0], severity, tag };
      const s = { ...state, history: { ...state.history, followUps: [f] } };
      assert.deepEqual(parseState(JSON.stringify(s)), s, `${severity} ${tag}`);
    }
  const zero = { ...state, history: { ...state.history, rounds: 0, lastPassed: 0 } };
  assert.deepEqual(parseState(JSON.stringify(zero)), zero);
  assert.match((parseState("{") as { error: string }).error, /^state is not JSON: \S/);
  assert.deepEqual(parseState("{}"), { error: "state does not match its schema" });
});

test("values of the wrong shape inside the history are rejected", () => {
  const good = JSON.parse(JSON.stringify(state));
  const broken = [
    { ...good, at: null },
    { ...good, at: "round" },
    { ...good, history: { ...good.history, rounds: 1.5 } },
    { ...good, history: { ...good.history, rounds: -1 } },
    { ...good, history: { ...good.history, reviewerFailures: 5 } },
    { ...good, history: { ...good.history, reviewerFailures: [] } },
    { ...good, history: { ...good.history, reviewerFailures: { a: 1, b: "x" } } },
  ];
  for (const s of broken) assert.deepEqual(parseState(JSON.stringify(s)), { error: "state does not match its schema" }, JSON.stringify(s));
});

test("a state file that cannot be read throws rather than reading as missing", async (t) => {
  const dir = tempDir(t);
  mkdirSync(join(dir, "011-x.json"), { recursive: true });
  await assert.rejects(readState(dir, "011-x"));
});

test("a lock naming pid 0 or no pid is taken over; releasing no lock is harmless", async (t) => {
  const dir = tempDir(t);
  mkdirSync(dir, { recursive: true });
  for (const held of ["0", "", "x"]) {
    writeFileSync(join(dir, "lock"), held);
    assert.equal(await acquireLock(dir), null, held);
    await releaseLock(dir);
  }
  await releaseLock(dir);
});

test("a lock held by a live pid of another user is still held", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async (t) => {
  const dir = tempDir(t);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lock"), "1"); // init: alive, and signalling it is not permitted
  assert.deepEqual(await acquireLock(dir), { held: 1 });
});

test("a malformed state file reads as an error, not a guess", async (t) => {
  const dir = tempDir(t);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "011-x.json"), "{}");
  const read = await readState(dir, "011-x");
  assert.ok(read && "error" in read);
});

test("a second lock while the holder's pid is alive refuses", async (t) => {
  const dir = tempDir(t);
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);
  t.after(() => holder.kill());
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lock"), String(holder.pid));
  assert.deepEqual(await acquireLock(dir), { held: holder.pid });
  assert.equal(readFileSync(join(dir, "lock"), "utf8"), String(holder.pid));
});

test("a lock is taken, refused to a second run, and released", async (t) => {
  const dir = tempDir(t);
  assert.equal(await acquireLock(dir), null);
  assert.equal(readFileSync(join(dir, "lock"), "utf8"), String(process.pid));
  assert.deepEqual(await acquireLock(dir), { held: process.pid });
  await releaseLock(dir);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(await acquireLock(dir), null);
});

test("a lock whose pid is dead is taken over", async (t) => {
  const dir = tempDir(t);
  const dead = spawnSync(process.execPath, ["-e", "process.pid"]).pid!;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lock"), String(dead));
  assert.equal(await acquireLock(dir), null);
  assert.equal(readFileSync(join(dir, "lock"), "utf8"), String(process.pid));
});

test("the usage record parses, and one of the wrong shape is a typed error", () => {
  const usage = { rateLimitType: "five_hour", utilization: 0.85, resetsAt: 1797000000, status: "allowed_warning" };
  assert.deepEqual(parseUsage(JSON.stringify(usage)), usage);
  const partial = { rateLimitType: null, utilization: null, resetsAt: null, status: "rejected" };
  assert.deepEqual(parseUsage(JSON.stringify(partial)), partial);
  const bad = [JSON.stringify({ ...usage, utilization: "0.8" }), JSON.stringify({ ...usage, resetsAt: "soon" }), JSON.stringify({ ...usage, status: "fine" }), "{}", JSON.stringify({ ...usage, token: "x" })];
  for (const json of bad) assert.deepEqual(parseUsage(json), { error: "usage does not match its schema" }, json);
  assert.match((parseUsage("{") as { error: string }).error, /^usage is not JSON: /);
});
