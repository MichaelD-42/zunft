import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jsonLines, readLines, record } from "../src/steps.ts";
import { temp, write } from "./helpers.ts";

const TOKEN = "sk-" + "ant-abc123";

test("each line is kept in order, and a credential in any text is masked without breaking the line", async (t) => {
  const dir = temp(t);
  await record(dir, "011-a", { at: "2026-12-20T08:00:00.000Z", step: null, next: "build" });
  await record(dir, "011-a", { at: "2026-12-20T08:01:00.000Z", step: "build", next: "build", ci: [{ command: "x", ok: false, output: `key ${TOKEN}` }], rejected: TOKEN });
  assert.ok(!readFileSync(join(dir, "log/011-a/steps.jsonl"), "utf8").includes(TOKEN));
  const lines = await readLines(dir, "011-a");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], { at: "2026-12-20T08:00:00.000Z", step: null, next: "build" });
  assert.equal(lines[1].next, "build");
  assert.equal(lines[1].ci![0].ok, false);
  assert.match(lines[1].ci![0].output, /^key .*\*\*\*$/);
});

test("a line cut off by a crash is left out, and an item without a file has no lines", async (t) => {
  const dir = temp(t);
  write(dir, "log/011-a/steps.jsonl", '{"at":"x","step":null,"next":"build"}\n{"at":"y","st');
  assert.equal((await readLines(dir, "011-a")).length, 1);
  assert.deepEqual(await readLines(dir, "012-b"), []);
  assert.deepEqual(jsonLines("1\nnope\n2\n"), [1, 2]);
});
