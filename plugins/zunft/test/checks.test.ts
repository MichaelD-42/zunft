import { test } from "node:test";
import assert from "node:assert/strict";
import { mutation, skillCheck, testsFirst } from "../src/checks.ts";
import { DEFAULTS } from "../src/config.ts";
import { git, repo, write, type T } from "./helpers.ts";

/** A repo with one commit; returns it and that commit, where the round starts. */
function start(t: T) {
  const dir = repo(t);
  write(dir, "README.md", "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  return { dir, from: git(dir, "rev-parse", "HEAD") };
}

function commit(dir: string, files: Record<string, string>, message = "c") {
  for (const [path, text] of Object.entries(files)) write(dir, path, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", message);
}

// Shell-neutral, so the checks run the same under cmd.exe: exits 1 until the source file exists.
const NEEDS_SRC = `node -e "process.exit(require('fs').existsSync('src/a.ts') ? 0 : 1)"`;
const worktrees = (dir: string) => git(dir, "worktree", "list").split("\n").length;

test("the skill check: a feature round needs a test-first skill, a defect round a debugging skill", () => {
  assert.equal(skillCheck("feature", ["ponytail:ponytail", "mattpocock-skills:tdd"], DEFAULTS), null);
  assert.equal(skillCheck("defect", ["mattpocock-skills:diagnosing-bugs"], DEFAULTS), null);
  assert.equal(skillCheck("feature", ["mattpocock-skills:diagnosing-bugs"], DEFAULTS), "no test-first skill ran (mattpocock-skills:tdd)");
  assert.equal(skillCheck("defect", ["mattpocock-skills:tdd"], DEFAULTS), "no debugging skill ran (mattpocock-skills:diagnosing-bugs)");
  assert.equal(skillCheck("feature", [], { ...DEFAULTS, testFirstSkills: ["a", "b"] }), "no test-first skill ran (a, b)");
  assert.equal(skillCheck("feature", ["b"], { ...DEFAULTS, testFirstSkills: ["a", "b"] }), null, "any one of them");
});

test("tests first: a red test-only first commit passes, and its temp worktree is gone", async (t) => {
  const { dir, from } = start(t);
  commit(dir, { "test/a.test.ts": "t\n" });
  commit(dir, { "src/a.ts": "s\n" });
  assert.equal(await testsFirst(dir, from, [NEEDS_SRC]), null);
  assert.equal(worktrees(dir), 1);
});

test("tests first: a first commit that mixes source and tests fails", async (t) => {
  const { dir, from } = start(t);
  commit(dir, { "test/a.test.ts": "t\n", "src/a.ts": "s\n", "src/b.ts": "s\n" });
  const first = git(dir, "rev-parse", "HEAD");
  assert.equal(await testsFirst(dir, from, [NEEDS_SRC]), `the round's first commit ${first.slice(0, 12)} changes more than test files: src/a.ts, src/b.ts`);
});

test("tests first: a test commit that is already green fails, and its temp worktree is gone", async (t) => {
  const { dir, from } = start(t);
  commit(dir, { "src/b.test.ts": "t\n" });
  const first = git(dir, "rev-parse", "HEAD");
  commit(dir, { "src/a.ts": "s\n" });
  assert.equal(await testsFirst(dir, from, ["exit 0", NEEDS_SRC.replace("src/a.ts", "README.md")]), `the round's new tests pass at ${first.slice(0, 12)}, before the code`);
  assert.equal(worktrees(dir), 1);
});

test("tests first: a round that changes no test file is not checked", async (t) => {
  const { dir, from } = start(t);
  commit(dir, { "src/a.ts": "s\n" });
  assert.equal(await testsFirst(dir, from, ["exit 1"]), null);
  assert.equal(await testsFirst(dir, from, ["exit 1"]), null);
});

test("mutation: exit 0 counts, exit 1 fails with the output's tail, no command is skipped", async (t) => {
  const { dir, from } = start(t);
  commit(dir, { "src/a.ts": "s\n" });
  assert.equal(await mutation(dir, from, "exit 0"), null);
  assert.equal(await mutation(dir, from, `node -e "console.log('2 survived\\n\\n  of 5'); process.exit(1)"`), "mutation failed: 2 survived of 5");
  const long = await mutation(dir, from, `node -e "console.log('x'.repeat(400) + ' end'); process.exit(1)"`);
  assert.equal(long, `mutation failed: ${"x".repeat(296)} end`);
  assert.equal(await mutation(dir, from, null), null);
});

test("mutation: a round with no source change skips it; one with source and tests runs it", async (t) => {
  const { dir, from } = start(t);
  assert.equal(await mutation(dir, from, "exit 1"), null, "no commit at all");
  commit(dir, { "test/a.test.ts": "t\n" });
  assert.equal(await mutation(dir, from, "exit 1"), null);
  commit(dir, { "src/a.ts": "s\n" });
  assert.match((await mutation(dir, from, "exit 1"))!, /^mutation failed/);
});
