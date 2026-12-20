import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { backlog } from "../src/trackers/backlog.ts";
import { parseItem, type Item } from "../src/queue.ts";
import { repo, temp, write, type T } from "./helpers.ts";
import { trackerSuite } from "./trackerSuite.ts";

const header = "# Backlog\n\n<!-- `- [ ] item`, newest at the top. -->\n";

async function harness(t: T) {
  const dir = repo(t);
  write(dir, ".brain/backlog.md", header + "- [ ] an older line\n");
  return {
    tracker: backlog,
    dir,
    ready: async (name: string, text: string) => write(dir, `.brain/queue/${name}.md`, text),
    tickets: async () => readFileSync(join(dir, ".brain/backlog.md"), "utf8").split("\n").filter((l) => l.startsWith("- [ ] ")),
  };
}

trackerSuite("backlog", harness);

const item = parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item;
const lines = (dir: string) => readFileSync(join(dir, ".brain/backlog.md"), "utf8");

test("backlog: notes go to the top of the list, in today's wording", async (t) => {
  const h = await harness(t);
  await h.ready("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n");
  await backlog.markStuck(h.dir, item, "needs-approval: departs from the spec");
  await backlog.fileTicket(h.dir, "Defect: the retry has no cap");
  assert.equal(
    lines(h.dir),
    header +
      "- [ ] Defect: the retry has no cap\n" +
      "- [ ] Build A (stuck: needs-approval: departs from the spec; branch factory/011-a)\n" +
      "- [ ] an older line\n",
  );
});

test("backlog: a malformed item's stuck note names it by its file", async (t) => {
  const h = await harness(t);
  await h.ready("013-c", "no title\n");
  const [bad] = await backlog.listReady(h.dir);
  await backlog.markStuck(h.dir, bad, "line 1: no title");
  assert.match(lines(h.dir), /- \[ \] \.brain\/queue\/013-c\.md \(stuck: line 1: no title; branch factory\/013-c\)\n/);
});

test("backlog: only .md files are items, in name order", async (t) => {
  const h = await harness(t);
  const names = Array.from({ length: 12 }, (_, i) => `0${String(40 - i).padStart(2, "0")}-x`);
  for (const name of names) await h.ready(name, "# T\nkind: feature\ndone when: x\nspec: none\n");
  write(h.dir, ".brain/queue/.gitkeep", "");
  assert.deepEqual((await backlog.listReady(h.dir)).map((i) => i.name), names.toSorted());
});

test("backlog: a repo with no backlog or queue yet gets them", async (t) => {
  const dir = repo(t);
  assert.deepEqual(await backlog.listReady(dir), []);
  await backlog.markStuck(dir, item, "why");
  assert.equal(lines(dir), "# Backlog\n\n- [ ] Build A (stuck: why; branch factory/011-a)\n");
});

test("a queue file removed while the queue is read is left out", async (t) => {
  const dir = temp(t);
  write(dir, ".brain/queue/011-a.md", "# A\nkind: feature\ndone when: x\nspec: none\n");
  // Listed but not readable: what a file removed since the listing looks like.
  symlinkSync(join(dir, "gone.md"), join(dir, ".brain/queue/010-gone.md"));
  assert.deepEqual((await backlog.listReady(dir)).map((i) => i.name), ["011-a"]);
});
