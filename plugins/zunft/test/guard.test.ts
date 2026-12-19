import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { onPreToolUse, type Ctx } from "../src/guard.ts";
import { temp } from "./helpers.ts";

const ctx = (t: Parameters<typeof temp>[0]): Ctx => ({ worktree: temp(t), protectedPaths: [".github/**"] });
const writeTo = (file_path: string) => ({ tool: "Write", input: { file_path, content: "x" } });

test("a write inside the worktree is allowed, one outside it is denied", (t) => {
  const c = ctx(t);
  assert.deepEqual(onPreToolUse(writeTo(join(c.worktree, "plugins/zunft/src/sdk.ts")), c), { allow: true });
  assert.deepEqual(onPreToolUse(writeTo("plugins/zunft/src/new.ts"), c), { allow: true }, "relative to the worktree");
  for (const path of [join(c.worktree, "..", "other", "a.ts"), "/etc/passwd", "../a.ts", ".."])
    for (const tool of ["Write", "Edit"]) {
      const v = onPreToolUse({ tool, input: { file_path: path } }, c);
      assert.deepEqual(v, { allow: false, reason: `${tool} outside the item's worktree: ${path}` }, `${tool} ${path}`);
    }
  const nb = onPreToolUse({ tool: "NotebookEdit", input: { notebook_path: "/tmp/x.ipynb" } }, c);
  assert.deepEqual(nb, { allow: false, reason: "NotebookEdit outside the item's worktree: /tmp/x.ipynb" });
  assert.deepEqual(onPreToolUse({ tool: "Read", input: { file_path: "/etc/hosts" } }, c), { allow: true }, "reads are not writes");
});

test("git push, git reset --hard and git rebase are denied; other git is allowed", (t) => {
  const c = ctx(t);
  const denied: [string, string][] = [
    ["git push origin HEAD:main", "push"],
    ["npm test && git push", "push"],
    ["git reset --hard origin/main", "reset --hard"],
    ["git reset -q --hard", "reset --hard"],
    ["git rebase -i main", "rebase"],
    ["git -C some/dir push", "push"],
    ["git  -C  x  push", "push"],
    ["git --no-pager push", "push"],
  ];
  for (const [command, sub] of denied)
    assert.deepEqual(onPreToolUse({ tool: "Bash", input: { command } }, c), { allow: false, reason: `Bash runs git ${sub}, which only the program may run: ${command}` }, command);
  for (const command of ["git status", "git reset --soft HEAD~1", "git log --oneline", "npm test", "git commit -m 'rebased text'"])
    assert.deepEqual(onPreToolUse({ tool: "Bash", input: { command } }, c), { allow: true }, command);
});

test("a write to a protected path is denied, matched from the worktree's root", (t) => {
  const c = ctx(t);
  assert.deepEqual(onPreToolUse({ tool: "Edit", input: { file_path: ".github/workflows/x.yml" } }, c), { allow: false, reason: "Edit on protected path .github/workflows/x.yml" });
  assert.deepEqual(onPreToolUse(writeTo("docs/.github/x.yml"), c), { allow: true });
  assert.equal(onPreToolUse(writeTo(".github/x.yml"), { ...c, protectedPaths: ["ci/*.yml", ".github/**"] }).allow, false, "any one pattern");
  assert.equal(onPreToolUse(writeTo("ci/a.yml"), { ...c, protectedPaths: ["ci/*.yml"] }).allow, false, "a name glob");
  assert.equal(onPreToolUse(writeTo("ci/sub/a.yml"), { ...c, protectedPaths: ["ci/*.yml"] }).allow, true, "a name glob stays in its folder");
  assert.equal(onPreToolUse(writeTo("vendor/x/y.ts"), { ...c, protectedPaths: ["vendor/"] }).allow, false, "a trailing slash covers the folder");
  assert.equal(onPreToolUse(writeTo("a.b"), { ...c, protectedPaths: ["a.b"] }).allow, false);
  assert.equal(onPreToolUse(writeTo("axb"), { ...c, protectedPaths: ["a.b"] }).allow, true, "a dot is literal");
  assert.equal(onPreToolUse(writeTo("a.bc"), { ...c, protectedPaths: ["a.b"] }).allow, true, "a pattern without a trailing slash names one path");
  assert.equal(onPreToolUse({ tool: "Read", input: { file_path: "a.ts" } }, { ...c, protectedPaths: ["**"] }).allow, true, "only writes are checked");
});

test("every tool that runs a command is under the same list", (t) => {
  const c = ctx(t);
  for (const tool of ["PowerShell", "Monitor"]) {
    assert.deepEqual(onPreToolUse({ tool, input: { command: "git push" } }, c), { allow: false, reason: `${tool} runs git push, which only the program may run: git push` });
    assert.deepEqual(onPreToolUse({ tool, input: { command: "git status" } }, c), { allow: true });
  }
});
