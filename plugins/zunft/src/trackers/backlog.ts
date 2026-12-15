// The backlog tracker: ready items are `.brain/queue/<name>.md`, notes are `- [ ]` lines at the top of
// `.brain/backlog.md`, as `docs/agents/issue-tracker.md` describes. The ship commit itself removes a shipped item.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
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
    return Promise.all(names.map(async (f) => parseItem(f.slice(0, -3), (await read(join(queue(dir), f)))!)));
  },
  async markShipped(dir, item) {
    await rm(queueFile(dir, item.name), { force: true });
  },
  async markStuck(dir, item, why) {
    const title = "title" in item ? item.title : `.brain/queue/${item.name}.md`;
    await note(dir, `${title} (stuck: ${why}; branch factory/${item.name})`);
    await rm(queueFile(dir, item.name), { force: true });
  },
  async fileFollowUp(dir, item, f) {
    await note(dir, `${f.summary}: ${f.file}:${f.line} (${f.severity} ${f.tag}, ${f.reviewer}, item ${item.name})`);
  },
  async fileDefect(dir, d) {
    if ((await read(queueFile(dir, d.name))) !== null) return;
    await mkdir(queue(dir), { recursive: true });
    await writeFile(queueFile(dir, d.name), `# ${d.title}\nkind: defect\ndone when: ${d.doneWhen}\nspec: none\n\n${d.cause}\n`);
  },
};
