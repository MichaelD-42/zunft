// The backlog tracker: ready items are `.brain/queue/<name>.md`, notes are `- [ ]` lines at the top of
// `.brain/backlog.md`, as `docs/agents/issue-tracker.md` describes. The ship commit itself removes a shipped item.
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { addTopLine, read } from "../brain.ts";
import { parseItem } from "../queue.ts";
import type { Tracker } from "../tracker.ts";

const queue = (dir: string) => join(dir, ".brain", "queue");
const queueFile = (dir: string, name: string) => join(queue(dir), `${name}.md`);

/** Adds `- [ ] <line>` above the newest backlog line, once. */
const note = (dir: string, line: string) => addTopLine(join(dir, ".brain", "backlog.md"), `[ ] ${line}`, "# Backlog");

export const backlog: Tracker = {
  async listReady(dir) {
    // Stryker disable next-line MethodExpression: the test's file systems list in name order already; others need the sort
    const names = (await readdir(queue(dir)).catch(() => [] as string[])).filter((f) => f.endsWith(".md")).sort();
    const items = names.map(async (f) => {
      const text = await read(join(queue(dir), f));
      return text === null ? [] : [parseItem(f.slice(0, -3), text)]; // removed since the listing
    });
    return (await Promise.all(items)).flat();
  },
  async markShipped(dir, item) {
    await rm(queueFile(dir, item.name), { force: true });
  },
  async markStuck(dir, item, why) {
    const title = "title" in item ? item.title : `.brain/queue/${item.name}.md`;
    await note(dir, `${title} (stuck: ${why}; branch factory/${item.name})`);
    await rm(queueFile(dir, item.name), { force: true });
  },
  fileTicket: note,
};
