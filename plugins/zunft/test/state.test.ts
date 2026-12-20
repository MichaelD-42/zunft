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

const finding = { reviewer: "code-review", tag: "fix", file: "a.ts", line: 3, summary: "s" } as const;
const state: State = {
  name: "011-x",
  at: { step: "build", rejected: "CI failed: npm test" },
  worktree: "/tmp/w",
  sessionId: "5f1c2a9e-0b7d-4e44-9a51-2f7c0e8d1b33",
  history: { ...fresh("011-x"), rounds: 3, open: [finding], toFile: [{ ...finding, tag: "old-bug" }], reviewed: ["c0ffee"] },
};

test("a written state reads back the same", async (t) => {
  const dir = tempDir(t);
  await writeState(dir, state);
  assert.deepEqual(await readState(dir, "011-x"), state);
  await writeState(dir, { ...state, at: { step: "ship", commit: "c0ffee" } });
  assert.deepEqual(await readState(dir, "011-x"), { ...state, at: { step: "ship", commit: "c0ffee" } });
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

test("every step and reason the schema allows parses", () => {
  const ats = [
    { step: "build", rejected: null },
    { step: "review" },
    { step: "ship", commit: "c0ffee" },
    ...(["needs-approval", "cap", "reviewer-failed", "ship-failed", "no-item"] as const).map((kind) => ({ step: "stuck", why: { kind, step: "review", text: "" } })),
  ] as State["at"][];
  for (const at of ats) assert.deepEqual(parseState(JSON.stringify({ ...state, at })), { ...state, at }, JSON.stringify(at));
  for (const tag of ["fix", "old-bug", "cosmetic"] as const) {
    const s = { ...state, sessionId: null, history: { ...state.history, rounds: 0, open: [{ ...finding, tag }], closing: "x" } };
    assert.deepEqual(parseState(JSON.stringify(s)), s, tag);
  }
});

test("a state of the wrong shape is a typed error", () => {
  const good = JSON.parse(JSON.stringify(state));
  const broken = [
    "[]",
    "null",
    JSON.stringify({ ...good, at: null }),
    JSON.stringify({ ...good, at: "build" }),
    JSON.stringify({ ...good, at: { step: "build" } }),
    JSON.stringify({ ...good, at: { step: "build", rejected: 7 } }),
    JSON.stringify({ ...good, at: { step: "review", rejected: null } }),
    JSON.stringify({ ...good, at: { step: "ship" } }),
    JSON.stringify({ ...good, at: { step: "ship", commit: 7 } }),
    JSON.stringify({ ...good, at: { step: "review", commit: "c0ffee" } }),
    JSON.stringify({ ...good, at: { step: "stuck" } }),
    JSON.stringify({ ...good, at: { step: "stuck", why: { kind: "bored", step: "build", text: "" } } }),
    JSON.stringify({ ...good, at: { step: "stuck", why: { kind: "cap", step: "round", text: "" } } }),
    JSON.stringify({ ...good, worktree: undefined }),
    JSON.stringify({ ...good, colour: "red" }),
    JSON.stringify({ ...good, sessionId: 7 }),
    JSON.stringify({ ...good, history: { ...good.history, rounds: "3" } }),
    JSON.stringify({ ...good, history: { ...good.history, rounds: 1.5 } }),
    JSON.stringify({ ...good, history: { ...good.history, rounds: -1 } }),
    JSON.stringify({ ...good, history: { ...good.history, open: [{ file: "a.ts" }] } }),
    JSON.stringify({ ...good, history: { ...good.history, toFile: [{ ...finding, tag: "follow-up" }] } }),
    JSON.stringify({ ...good, history: { ...good.history, closing: 1 } }),
  ];
  for (const json of broken) assert.deepEqual(parseState(json), { error: "state does not match its schema" }, json);
  assert.match((parseState("{") as { error: string }).error, /^state is not JSON: \S/);
});

test("a state from an older zunft says so, whatever else it holds", () => {
  for (const step of ["round", "fixCheck", "beschau", "close", "lunch"])
    assert.deepEqual(parseState(JSON.stringify({ name: "011-x", at: { step } })), {
      error: "state is from an older zunft: delete it to start the item over; its branch keeps the work",
    });
});

test("a state of 0.5.0 at a step this version also has is from an older zunft too", () => {
  for (const at of [{ step: "review", commit: "c0ffee" }, { step: "ship" }, { step: "stuck", why: "x" }])
    assert.deepEqual(parseState(JSON.stringify({ name: "011-x", at, worktree: "/w", sessionId: null, records: [], skills: [], denials: 0, history: {}, requeue: null })), {
      error: "state is from an older zunft: delete it to start the item over; its branch keeps the work",
    });
});

test("a state of 0.7.0, which does not say what was reviewed, is from an older zunft", () => {
  const { reviewed: _, ...history } = state.history;
  assert.deepEqual(parseState(JSON.stringify({ ...state, history })), {
    error: "state is from an older zunft: delete it to start the item over; its branch keeps the work",
  });
  assert.deepEqual(parseState(JSON.stringify({ ...state, history: { ...history, reviewed: [7] } })), { error: "state does not match its schema" });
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
  const window = { utilization: 0.85, resetsAt: 1797000000, status: "allowed_warning" };
  const usage = { five_hour: window, seven_day: { utilization: null, resetsAt: null, status: "rejected" } };
  assert.deepEqual(parseUsage(JSON.stringify(usage)), usage);
  const changed = [{ utilization: "0.8" }, { resetsAt: "soon" }, { status: "fine" }, { token: "x" }].map((change) => JSON.stringify({ ...usage, five_hour: { ...window, ...change } }));
  const bad = [...changed, "[]", "null", JSON.stringify({ five_hour: 1 })];
  for (const json of bad) assert.deepEqual(parseUsage(json), { error: "usage does not match its schema" }, json);
  assert.match((parseUsage("{") as { error: string }).error, /^usage is not JSON: /);
});
