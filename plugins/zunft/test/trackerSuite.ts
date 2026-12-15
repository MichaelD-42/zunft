// The shared tracker suite: every Tracker implementation passes it (the backlog now, GitHub Issues in item 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Finding } from "../src/agent.ts";
import { parseItem, type Item } from "../src/queue.ts";
import type { Tracker } from "../src/tracker.ts";
import type { T } from "./helpers.ts";

/** What a suite needs from an implementation: a checkout to work in, a way to make an item ready, and its tickets. */
export type Harness = {
  tracker: Tracker;
  dir: string;
  ready(name: string, text: string): Promise<void>;
  /** Every open ticket's text. */
  tickets(): Promise<string[]>;
};

const text = (title: string, kind = "feature") => `# ${title}\nkind: ${kind}\ndone when: green\nspec: none\n\nBody.\n`;
const item = (name: string, title: string) => parseItem(name, text(title)) as Item;
const finding: Finding = {
  reviewer: "code-review",
  severity: "Important",
  tag: "follow-up",
  file: "src/a.ts",
  line: 7,
  summary: "the retry has no cap",
};

export function trackerSuite(label: string, make: (t: T) => Promise<Harness>): void {
  test(`${label}: lists ready items lowest name first, a malformed one as its error`, async (t) => {
    const h = await make(t);
    assert.deepEqual(await h.tracker.listReady(h.dir), []);
    await h.ready("012-b", text("B"));
    await h.ready("011-a", text("A"));
    await h.ready("013-c", "no title\n");
    const ready = await h.tracker.listReady(h.dir);
    assert.deepEqual(ready.slice(0, 2), [item("011-a", "A"), item("012-b", "B")]);
    assert.equal(ready[2].name, "013-c");
    assert.ok("error" in ready[2]);
  });

  test(`${label}: a shipped item is no longer ready, and shipping twice is harmless`, async (t) => {
    const h = await make(t);
    await h.ready("011-a", text("A"));
    assert.equal((await h.tracker.listReady(h.dir)).length, 1);
    await h.tracker.markShipped(h.dir, item("011-a", "A"), "abc1234");
    await h.tracker.markShipped(h.dir, item("011-a", "A"), "abc1234");
    assert.deepEqual(await h.tracker.listReady(h.dir), []);
  });

  test(`${label}: a stuck item leaves one note naming the why and its branch, and is no longer ready`, async (t) => {
    const h = await make(t);
    await h.ready("011-a", text("A"));
    for (let i = 0; i < 2; i++) await h.tracker.markStuck(h.dir, item("011-a", "A"), "3 rounds without progress");
    assert.deepEqual(await h.tracker.listReady(h.dir), []);
    const notes = (await h.tickets()).filter((s) => s.includes("stuck: 3 rounds without progress; branch factory/011-a"));
    assert.equal(notes.length, 1);
  });

  test(`${label}: a follow-up is filed once, naming the finding, its reviewer and the item`, async (t) => {
    const h = await make(t);
    for (let i = 0; i < 2; i++) await h.tracker.fileFollowUp(h.dir, item("011-a", "A"), finding);
    const filed = (await h.tickets()).filter((s) => s.includes("the retry has no cap"));
    assert.equal(filed.length, 1);
    for (const part of ["src/a.ts:7", "code-review", "011-a"]) assert.ok(filed[0].includes(part), part);
  });

  test(`${label}: a defect is filed once, as a ready defect item`, async (t) => {
    const h = await make(t);
    const defect = { name: "000-red-suite", title: "The suite is red on main", doneWhen: "the suite passes", cause: "a.test.ts fails" };
    await h.tracker.fileDefect(h.dir, defect);
    await h.tracker.fileDefect(h.dir, { ...defect, cause: "another cause" });
    const ready = await h.tracker.listReady(h.dir);
    assert.equal(ready.length, 1);
    const [d] = ready as Item[];
    assert.deepEqual([d.name, d.title, d.kind, d.doneWhen], ["000-red-suite", defect.title, "defect", "the suite passes"]);
    assert.match(d.body, /a\.test\.ts fails/);
  });
}
