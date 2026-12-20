import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { builds, parseSession, readSessions, spent } from "../src/sessions.ts";
import { temp, write } from "./helpers.ts";

const at = (minute: number) => `2026-12-20T08:${String(minute).padStart(2, "0")}:00.000Z`;
const says = (minute: number, id: string, ...content: object[]) => JSON.stringify({ type: "assistant", timestamp: at(minute), session_id: id, message: { content } });
const ends = (id: string, total: number, report?: object) => JSON.stringify({ type: "result", session_id: id, total_cost_usd: total, structured_output: report && { report } });
const text = (s: string) => ({ type: "text", text: s });
const tool = (name: string, input: object = {}) => ({ type: "tool_use", name, input });
const PASS = { status: "pass", cause: "none" };
const file = (...lines: string[]) => `${lines.join("\n")}\n`;

test("a build and a ship that share a session count its cost once", async (t) => {
  const dir = temp(t);
  write(dir, "log/a/build-1.jsonl", file(says(1, "s1", text("x")), ends("s1", 1.5, PASS)));
  write(dir, "log/a/review-code-review-1.jsonl", file(says(2, "s2", text("x")), ends("s2", 0.25, { status: "done", findings: [] })));
  write(dir, "log/a/ship-1.jsonl", file(says(3, "s1", text("x")), ends("s1", 2)));
  const s = await readSessions(dir, "a");
  assert.deepEqual(s.map((x) => [x.step, x.cost]), [["build", 1.5], ["review-code-review", 0.25], ["ship", 0.5]]);
  assert.equal(spent(s), 2.25);
});

test("sessions come in the order they started, whatever their number, and other files are left out", async (t) => {
  const dir = temp(t);
  write(dir, "log/a/build-10.jsonl", file(says(1, "s1")));
  write(dir, "log/a/build-2.jsonl", file(says(5, "s1")));
  write(dir, "log/a/steps.jsonl", "{}\n");
  write(dir, "log/a/build-1.jsonl.bak", "{}\n");
  assert.deepEqual((await readSessions(dir, "a")).map((s) => s.started), [Date.parse(at(1)), Date.parse(at(5))]);
  assert.deepEqual(await readSessions(dir, "none"), []);
});

test("a session that still runs has no cost, and shows up to date as its file grows", async (t) => {
  const dir = temp(t);
  write(dir, "log/a/build-1.jsonl", file(says(1, "s1", text("first"))));
  const [before] = await readSessions(dir, "a");
  assert.deepEqual([before.ended, before.cost, before.text, before.round], [false, null, "first", null]);
  appendFileSync(join(dir, "log/a/build-1.jsonl"), file(says(4, "s1", text(" second\n")), ends("s1", 3, PASS)));
  const [after] = await readSessions(dir, "a");
  assert.deepEqual([after.ended, after.cost, after.text, after.round], [true, 3, "second", PASS]);
  assert.deepEqual([after.started, after.last], [Date.parse(at(1)), Date.parse(at(4))]);
});

test("the latest message and tool call are the last ones with words, and the report's own call is not one", () => {
  const s = parseSession("build", file(says(1, "s", text("hello"), tool("Bash", { description: "Run the tests", command: "x" })), says(2, "s", text("  "), tool("StructuredOutput"))), 0);
  assert.deepEqual([s.text, s.tool], ["hello", "Bash: Run the tests"]);
  const last = (...b: object[]) => parseSession("build", file(says(1, "s", ...b)), 0).tool;
  assert.equal(last(tool("Read", { file_path: "a.ts" })), "Read: a.ts");
  assert.equal(last(tool("Skill", { skill: "tdd" })), "Skill: tdd");
  assert.equal(last(tool("Grep", { pattern: "x" })), "Grep: x");
  assert.equal(last(tool("TodoWrite")), "TodoWrite");
});

test("a report counts only under its own step and schema; a file without times takes its own", () => {
  const done = { status: "done", findings: [] };
  const review = parseSession("review-x", file(ends("s", 1, done)), 7);
  assert.deepEqual([review.review, review.round, review.started, review.last], [done, null, 7, 7]);
  const off = parseSession("build", file(ends("s", 1, done)), 7);
  assert.deepEqual([off.ended, off.round, off.review], [true, null, null]);
});

test("a build cut off and begun again is one build; a repeated review replaces the first; the ship is no build's", async (t) => {
  const dir = temp(t);
  write(dir, "log/a/build-1.jsonl", file(says(1, "s1")));
  write(dir, "log/a/build-2.jsonl", file(says(2, "s2"), ends("s2", 1, PASS)));
  write(dir, "log/a/review-r-1.jsonl", file(says(3, "s3"), ends("s3", 1, { status: "reviewer failed", reason: "x" })));
  write(dir, "log/a/review-r-2.jsonl", file(says(4, "s4"), ends("s4", 1, { status: "done", findings: [] })));
  write(dir, "log/a/build-3.jsonl", file(says(5, "s2"), ends("s2", 3, PASS)));
  write(dir, "log/a/ship-1.jsonl", file(says(6, "s2"), ends("s2", 4)));
  const all = builds(await readSessions(dir, "a"));
  assert.equal(all.length, 2);
  assert.equal(all[0].builder.id, "s2");
  assert.equal(all[0].reviews.get("review-r")!.review!.status, "done");
  assert.deepEqual(all.map((b) => spent(b.sessions)), [3, 2]);
});
