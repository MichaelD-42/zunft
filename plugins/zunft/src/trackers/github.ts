// The GitHub Issues tracker through `gh`, run through an injected exec. Ready items stay queue files in
// `.brain/queue/`; an item's `source: #<n>` (or issue URL) names its issue. Every write checks the issue first, so
// running an operation twice changes nothing more (decision 2026-12-13: never retried, checked before writing).
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { read } from "../brain.ts";
import type { Config } from "../config.ts";
import type { Item, ParseError } from "../queue.ts";
import type { Tracker } from "../tracker.ts";
import { backlog } from "./backlog.ts";

/** Runs `gh <args>` in `cwd` and gives its stdout; a failure throws. */
export type Gh = (cwd: string, args: string[]) => Promise<string>;

// Stryker disable next-line all: runs the real gh, which the tests replace with a fake; item 3's live run checks it
export const realGh: Gh = async (cwd, args) => (await promisify(execFile)("gh", args, { cwd, encoding: "utf8" })).stdout;

type Listed = { number: number; title: string; body: string; state: string };
type Viewed = { state: string; labels: { name: string }[]; comments: { body: string }[] };

const unqueue = (dir: string, item: Item | ParseError) => rm(join(dir, ".brain", "queue", `${item.name}.md`), { force: true });

/** The issue number in `source: #<n>` or an issue URL, a `#issuecomment-` fragment ignored. */
const issueOf = (item: Item | ParseError) => /(?:#|\/issues\/)(\d+)/.exec(String((item as Partial<Item>).source))?.[1] ?? null;

export function github(gh: Gh, labels: Config["labels"]): Tracker {
  const view = async (dir: string, n: string) => JSON.parse(await gh(dir, ["issue", "view", n, "--json", "state,labels,comments"])) as Viewed;
  const list = async (dir: string) =>
    JSON.parse(await gh(dir, ["issue", "list", "--state", "all", "--limit", "1000", "--json", "number,title,body,state"])) as Listed[];
  /** The number of an open issue with this title (and body, when given), created when there is none. */
  async function ensure(dir: string, title: string, body: string, label: string, sameBody: boolean): Promise<string> {
    const found = (await list(dir)).find((i) => i.state === "OPEN" && i.title === title && (!sameBody || i.body === body));
    if (found) return String(found.number);
    const url = await gh(dir, ["issue", "create", "--title", title, "--body", body, "--label", label]);
    return url.trim().split("/").at(-1)!;
  }

  return {
    listReady: backlog.listReady,
    async markShipped(dir, item, sha) {
      await unqueue(dir, item);
      const n = issueOf(item);
      if (n && (await view(dir, n)).state === "OPEN") await gh(dir, ["issue", "close", n, "--comment", `shipped at ${sha}`]);
    },
    async markStuck(dir, item, why) {
      await unqueue(dir, item);
      const branch = `branch factory/${item.name}`;
      const note = `stuck: ${why}; ${branch}`;
      // The branch as a whole name, wherever an edit left it: an item whose name extends this one's never counts.
      // shortcut: the name goes into the pattern unescaped, as queue names are slugs; escape it if names ever are not.
      const names = (body: string) => new RegExp(`${branch}(?![\\w-])`).test(body);
      const n = issueOf(item);
      if (!n) {
        // No source issue: the note becomes one, unless an open issue already names the branch.
        const title = "title" in item ? `${item.title} (stuck)` : `.brain/queue/${item.name}.md (stuck)`;
        if (!(await list(dir)).some((i) => i.state === "OPEN" && names(i.body)))
          await gh(dir, ["issue", "create", "--title", title, "--body", note, "--label", labels.needsTriage]);
        return;
      }
      const issue = await view(dir, n);
      if (!issue.comments.some((c) => names(c.body))) await gh(dir, ["issue", "comment", n, "--body", note]);
      if (issue.labels.some((l) => l.name === labels.readyForAgent))
        await gh(dir, ["issue", "edit", n, "--add-label", labels.needsTriage, "--remove-label", labels.readyForAgent]);
    },
    async fileFollowUp(dir, item, f) {
      const body = `${f.file}:${f.line} (${f.severity} ${f.tag}, ${f.reviewer}, item ${item.name})`;
      await ensure(dir, f.summary, body, labels.needsTriage, true);
    },
    async fileDefect(dir, d) {
      const file = join(dir, ".brain", "queue", `${d.name}.md`);
      if ((await read(file)) !== null) return;
      const n = await ensure(dir, d.title, d.cause, labels.readyForAgent, false);
      await mkdir(join(dir, ".brain", "queue"), { recursive: true });
      await writeFile(file, `# ${d.title}\nkind: defect\ndone when: ${d.doneWhen}\nspec: none\nsource: #${n}\n\n${d.cause}\n`);
    },
  };
}
