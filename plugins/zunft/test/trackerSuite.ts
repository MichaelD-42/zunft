// The shared tracker suite: every Tracker implementation passes it (the backlog now, GitHub Issues in item 2).
import { test } from "node:test";
import assert from "node:assert/strict";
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

  test(`${label}: a ticket is filed once, whole, however long it is`, async (t) => {
    const h = await make(t);
    const long = `Defect: the retry ${"never ends ".repeat(40)}in src/a.ts`;
    for (let i = 0; i < 2; i++) for (const ticket of [long, "Cosmetics from 011-a: rename x"]) await h.tracker.fileTicket(h.dir, ticket);
    for (const ticket of [long, "Cosmetics from 011-a: rename x"]) assert.equal((await h.tickets()).filter((s) => s.includes(ticket)).length, 1, ticket);
  });
}
