import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addCapability, addJournal, addTopLine } from "../src/brain.ts";
import { temp, write } from "./helpers.ts";

test("a capability goes above the newest one, once, and a new file gets its heading", async (t) => {
  const dir = temp(t);
  const path = join(dir, ".brain/capabilities.md");
  await addCapability(dir, "2026-12-14", "first");
  await addCapability(dir, "2026-12-15", "second");
  await addCapability(dir, "2026-12-15", "second");
  assert.equal(readFileSync(path, "utf8"), "# Capabilities\n\n- 2026-12-15: second\n- 2026-12-14: first\n");
});

test("a line goes on top of a list that starts right under the heading", async (t) => {
  const path = join(temp(t), "list.md");
  write(path, "", "# H\n- old\n");
  await addTopLine(path, "new", "# H");
  assert.equal(readFileSync(path, "utf8"), "# H\n- new\n- old\n");
});

test("a journal entry is appended once, under the day's heading", async (t) => {
  const dir = temp(t);
  for (let i = 0; i < 2; i++) await addJournal(dir, "2026-12-14", "Build A", "Learned.", "1 rounds");
  await addJournal(dir, "2026-12-14", "Build A", "Learned more.", "2 rounds");
  assert.equal(
    readFileSync(join(dir, ".brain/journal/2026-12-14.md"), "utf8"),
    "# 2026-12-14\n\n## Build A\nLearned.\nfactory: 1 rounds\n\n## Build A\nLearned more.\nfactory: 2 rounds\n",
  );
});
