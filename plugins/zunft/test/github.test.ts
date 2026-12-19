import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { Finding } from "../src/agent.ts";
import { DEFAULTS } from "../src/config.ts";
import { parseItem, type Item } from "../src/queue.ts";
import { github, realGh, type Gh } from "../src/trackers/github.ts";
import { repo, temp, write, type T } from "./helpers.ts";
import { trackerSuite } from "./trackerSuite.ts";

type Issue = { number: number; title: string; body: string; state: "OPEN" | "CLOSED"; labels: string[]; comments: string[] };

/** A fake `gh` holding issues in memory; it answers the commands the tracker runs, and counts the writes. */
function fakeGh(issues: Issue[] = []) {
  const writes: string[][] = [];
  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
  const find = (n: string) => {
    const issue = issues.find((i) => i.number === Number(n));
    if (!issue) throw new Error(`no issue ${n}`);
    return issue;
  };
  const gh: Gh = async (_cwd, args) => {
    const [noun, verb, n] = args;
    assert.equal(noun, "issue");
    if (verb === "view") {
      const i = find(n);
      return JSON.stringify({ state: i.state, labels: i.labels.map((name) => ({ name })), comments: i.comments.map((body) => ({ body })) });
    }
    if (verb === "list") return JSON.stringify(issues.map(({ number, title, body, state }) => ({ number, title, body, state })));
    writes.push(args);
    if (verb === "create") {
      const number = issues.length + 1;
      const labels = args.includes("--label") ? [flag(args, "--label")] : [];
      issues.push({ number, title: flag(args, "--title"), body: flag(args, "--body"), state: "OPEN", labels, comments: [] });
      return `https://github.com/o/r/issues/${number}\n`;
    }
    const i = find(n);
    if (verb === "comment") i.comments.push(flag(args, "--body"));
    else if (verb === "close") Object.assign(i, { state: "CLOSED", comments: [...i.comments, flag(args, "--comment")] });
    else if (verb === "edit") i.labels = [...i.labels.filter((l) => l !== flag(args, "--remove-label")), flag(args, "--add-label")];
    else throw new Error(`fake gh: ${args.join(" ")}`);
    return "";
  };
  return { gh, issues, writes };
}

async function harness(t: T) {
  const dir = repo(t);
  const { gh, issues } = fakeGh();
  return {
    tracker: github(gh, DEFAULTS.labels),
    dir,
    ready: async (name: string, text: string) => write(dir, `.brain/queue/${name}.md`, text),
    tickets: async () => issues.filter((i) => i.state === "OPEN").map((i) => [i.title, i.body, ...i.comments].join("\n")),
  };
}

trackerSuite("github", harness);

const sourced = (n: number) => parseItem("011-a", `# Build A\nkind: feature\ndone when: x\nspec: none\nsource: #${n}\n\nB\n`) as Item;
const open = (n: number, labels = ["ready-for-agent"]): Issue => ({ number: n, title: "Build A", body: "", state: "OPEN", labels, comments: [] });
const finding: Finding = { reviewer: "code-review", severity: "Important", tag: "follow-up", file: "src/a.ts", line: 7, summary: "the retry has no cap" };

test("github: shipping closes the source issue with a comment naming the sha, once", async (t) => {
  const dir = repo(t);
  write(dir, ".brain/queue/011-a.md", "x");
  const f = fakeGh([open(1)]);
  const tracker = github(f.gh, DEFAULTS.labels);
  for (let i = 0; i < 2; i++) await tracker.markShipped(dir, sourced(1), "abc1234");
  assert.deepEqual(f.writes, [["issue", "close", "1", "--comment", "shipped at abc1234"]]);
  assert.equal(existsSync(join(dir, ".brain/queue/011-a.md")), false);
});

test("github: stuck comments on the source issue and swaps ready-for-agent for needs-triage, once", async (t) => {
  const dir = repo(t);
  const f = fakeGh([open(4)]);
  const tracker = github(f.gh, DEFAULTS.labels);
  for (let i = 0; i < 2; i++) await tracker.markStuck(dir, sourced(4), "3 rounds without progress");
  assert.deepEqual(f.writes, [
    ["issue", "comment", "4", "--body", "stuck: 3 rounds without progress; branch factory/011-a"],
    ["issue", "edit", "4", "--add-label", "needs-triage", "--remove-label", "ready-for-agent"],
  ]);
  assert.deepEqual(f.issues[0].labels, ["needs-triage"]);
});

test("github: stuck leaves the labels alone when ready-for-agent is already off the issue", async (t) => {
  const dir = repo(t);
  const f = fakeGh([open(4, ["bug"])]);
  await github(f.gh, DEFAULTS.labels).markStuck(dir, sourced(4), "why");
  assert.deepEqual(f.writes.map((w) => w[1]), ["comment"]);
});

test("github: the source may be an issue URL, and the configured labels are used", async (t) => {
  const dir = repo(t);
  const f = fakeGh([open(9, ["ready"])]);
  const item = { ...sourced(9), source: "https://github.com/o/r/issues/9" };
  await github(f.gh, { readyForAgent: "ready", needsTriage: "triage" }).markStuck(dir, item, "why");
  assert.deepEqual(f.issues[0].labels, ["triage"]);
});

test("github: each operation run twice makes its writes once", async (t) => {
  const dir = repo(t);
  const f = fakeGh();
  const tracker = github(f.gh, DEFAULTS.labels);
  const item = parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item;
  for (let i = 0; i < 2; i++) {
    await tracker.fileFollowUp(dir, item, finding);
    await tracker.markStuck(dir, item, "why");
    await tracker.markShipped(dir, item, "abc");
  }
  assert.deepEqual(f.writes.map((w) => w[1]), ["create", "create"]);
  assert.deepEqual(f.issues.map((i) => [i.title, i.labels]), [
    ["the retry has no cap", ["needs-triage"]],
    ["Build A (stuck)", ["needs-triage"]],
  ]);
});

test("github: closed issues are never reused", async (t) => {
  const dir = repo(t);
  const body = "src/a.ts:7 (Important follow-up, code-review, item 011-a)";
  const closed = Array.from({ length: 10 }, (_, i) => ({ ...open(i + 1), title: finding.summary, state: "CLOSED" as const, body }));
  const branchNamed = { ...open(12), title: "Build A (stuck)", state: "CLOSED" as const, body: "stuck: why; branch factory/011-a" };
  const f = fakeGh([...closed, { ...open(11), title: "another finding at the same place", body }, branchNamed]);
  const tracker = github(f.gh, DEFAULTS.labels);
  const item = parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item;
  await tracker.fileFollowUp(dir, item, finding);
  assert.equal(f.issues.length, 13, "neither a closed issue with the same title and body nor an open one with another title is the follow-up");
  const broken = { name: "011-a", error: "line 1: no title" };
  await tracker.markStuck(dir, broken, "malformed");
  assert.deepEqual(f.issues.at(-1)?.title, ".brain/queue/011-a.md (stuck)", "a closed issue naming the branch is not the note");
});

test("github: a follow-up with the same summary but another place is its own issue", async (t) => {
  const dir = repo(t);
  const f = fakeGh();
  const tracker = github(f.gh, DEFAULTS.labels);
  const item = parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item;
  await tracker.fileFollowUp(dir, item, finding);
  await tracker.fileFollowUp(dir, item, { ...finding, line: 9 });
  assert.deepEqual(f.issues.map((i) => i.body), ["src/a.ts:7 (Important follow-up, code-review, item 011-a)", "src/a.ts:9 (Important follow-up, code-review, item 011-a)"]);
});

test("github: a source URL with a fragment still names its issue; stuck swaps the label among others", async (t) => {
  const dir = repo(t);
  const f = fakeGh([...Array.from({ length: 11 }, (_, i) => open(i + 1, [])), open(12, ["bug", "ready-for-agent"])]);
  const item = { ...sourced(12), source: "https://github.com/o/r/issues/12#issuecomment-3" };
  await github(f.gh, DEFAULTS.labels).markStuck(dir, item, "why");
  assert.deepEqual(f.issues[11].labels, ["bug", "needs-triage"]);
});

test("github: a stuck note for an item whose name another extends is still written", async (t) => {
  const dir = repo(t);
  const longer = "stuck: why; branch factory/011-ab";
  const dotted = "stuck: why; branch factory/011-a.b";
  const f = fakeGh([{ ...open(4), comments: [longer, dotted] }, { ...open(5), title: "Build AB (stuck)", body: longer }]);
  const tracker = github(f.gh, DEFAULTS.labels);
  await tracker.markStuck(dir, sourced(4), "why");
  await tracker.markStuck(dir, parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item, "why");
  assert.deepEqual(f.writes.map((w) => w.slice(0, 2).join(" ")), ["issue comment", "issue edit", "issue create"]);
});

test("github: a stuck note someone edited after its branch still counts, so a replay writes no second one", async (t) => {
  const dir = repo(t);
  const edited = "stuck: why; branch factory/011-a \n\n(looked at this, see #9)";
  const f = fakeGh([{ ...open(4), comments: [edited], labels: [] }, { ...open(5), title: "Build A (stuck)", body: edited }]);
  const tracker = github(f.gh, DEFAULTS.labels);
  await tracker.markStuck(dir, sourced(4), "why");
  await tracker.markStuck(dir, parseItem("011-a", "# Build A\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item, "why");
  assert.deepEqual(f.writes, []);
});

test("gh gets its arguments and gives its stdout; one that never answers is stopped, naming the keyring", { skip: process.platform === "win32" }, async (t) => {
  const bin = temp(t);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => void (process.env.PATH = path));
  write(bin, "gh", '#!/bin/sh\ncase "$1" in hang) exec sleep 60;; fail) echo "no such issue" >&2; exit 1;; esac\necho "$PWD $*"\n');
  chmodSync(join(bin, "gh"), 0o755);
  assert.equal(await realGh(bin, ["issue", "list"]), `${bin} issue list\n`);
  await assert.rejects(realGh(bin, ["fail"]), /no such issue/);
  await assert.rejects(realGh(bin, ["hang"], 200), /^Error: gh did not answer within 0\.2 s: a locked desktop keyring is a likely cause/);
});

test("github: an item stuck again for another reason gets a new note, with and without a source issue; a replay gets none", async (t) => {
  const dir = repo(t);
  const f = fakeGh([open(4)]);
  const tracker = github(f.gh, DEFAULTS.labels);
  const unsourced = parseItem("012-b", "# Build B\nkind: feature\ndone when: x\nspec: none\n\nB\n") as Item;
  for (const why of ["first reason", "second (reason)", "second (reason)"]) for (const i of [sourced(4), unsourced]) await tracker.markStuck(dir, i, why);
  assert.deepEqual(f.issues[0].comments, ["stuck: first reason; branch factory/011-a", "stuck: second (reason); branch factory/011-a"]);
  assert.deepEqual(f.issues.slice(1).map((i) => i.body), ["stuck: first reason; branch factory/012-b", "stuck: second (reason); branch factory/012-b"]);
});
