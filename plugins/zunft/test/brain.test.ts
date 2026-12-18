import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addJournal, addTopLine } from "../src/brain.ts";
import { temp, write } from "./helpers.ts";

test("a line goes above the newest one, once, and a new file gets its heading", async (t) => {
  const path = join(temp(t), ".brain/backlog.md");
  await addTopLine(path, "first", "# Backlog");
  await addTopLine(path, "second", "# Backlog");
  await addTopLine(path, "second", "# Backlog");
  assert.equal(readFileSync(path, "utf8"), "# Backlog\n\n- second\n- first\n");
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
