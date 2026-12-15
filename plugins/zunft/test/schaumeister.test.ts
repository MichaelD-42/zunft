import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { DEFAULTS } from "../src/config.ts";
import { fresh, next } from "../src/route.ts";
import { onPreToolUse, planPaths, type Ctx } from "../src/schaumeister.ts";
import { temp, write } from "./helpers.ts";

const PLAN = `# Plan

The list under Every place the change reaches is checked; \`intro.ts\` is not in it.

## Every place the change reaches

- **\`plugins/zunft/src/\`.** New files:
  - \`sdk.ts\`
- **\`plugins/zunft/test/\`:** plus \`test/fixtures/streams/*.jsonl\`.
- Run \`npm ci --omit=dev\` once, with \`query\` injected.

## Tasks

- \`docs/elsewhere.md\` is not part of the list.
`;

function ctx(t: Parameters<typeof temp>[0], plan: string[] | null = planPaths(PLAN)): Ctx {
  const worktree = temp(t);
  write(worktree, "plugins/zunft/test/a.test.ts", "old\n");
  write(worktree, "tests/test_b.py", "old\n");
  return { worktree, protectedPaths: [".github/**"], planPaths: plan };
}

const writeTo = (file_path: string) => ({ tool: "Write", input: { file_path, content: "x" } });

test("the plan's file list is the backticked paths in its 'Every place the change reaches' section", () => {
  assert.deepEqual(planPaths(PLAN), ["plugins/zunft/src/", "sdk.ts", "plugins/zunft/test/", "test/fixtures/streams/*.jsonl"]);
  assert.deepEqual(planPaths("# Plan\n\nNo such section, `a.ts`.\n"), []);
  assert.deepEqual(planPaths("No such section, `a.ts`.\n"), []);
  assert.deepEqual(planPaths("# Plan\n\n### Every place the change reaches\n\n- `a.ts`"), ["a.ts"], "the last section runs to the end");
  assert.deepEqual(planPaths("## Every place the change reaches\n- `a.ts`\n"), ["a.ts"], "the section may open the plan");
  assert.deepEqual(planPaths("Before `b.ts`\n## Every place the change reaches\n## Next\n- `c.ts`\n"), [], "an empty section");
});

test("a write inside the worktree is allowed, one outside it is denied", (t) => {
  const c = ctx(t);
  assert.deepEqual(onPreToolUse(writeTo(join(c.worktree, "plugins/zunft/src/sdk.ts")), c), { allow: true, records: [] });
  assert.deepEqual(onPreToolUse(writeTo("plugins/zunft/src/new.ts"), c), { allow: true, records: [] }, "relative to the worktree");
  for (const path of [join(c.worktree, "..", "other", "a.ts"), "/etc/passwd", "../a.ts", ".."])
    for (const tool of ["Write", "Edit"]) {
      const v = onPreToolUse({ tool, input: { file_path: path } }, c);
      assert.deepEqual(v, { allow: false, reason: `${tool} outside the item's worktree: ${path}` }, `${tool} ${path}`);
    }
  const nb = onPreToolUse({ tool: "NotebookEdit", input: { notebook_path: "/tmp/x.ipynb" } }, c);
  assert.deepEqual(nb, { allow: false, reason: "NotebookEdit outside the item's worktree: /tmp/x.ipynb" });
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
    assert.deepEqual(onPreToolUse({ tool: "Bash", input: { command } }, c), { allow: true, records: [] }, command);
});

test("a write to a protected path is denied", (t) => {
  const c = ctx(t);
  const v = onPreToolUse({ tool: "Edit", input: { file_path: ".github/workflows/x.yml" } }, c);
  assert.deepEqual(v, { allow: false, reason: "Edit on protected path .github/workflows/x.yml" });
  assert.equal(onPreToolUse(writeTo("docs/.github/x.yml"), { ...c, planPaths: null }).allow, true, "matched from the worktree's root only");
  assert.equal(onPreToolUse(writeTo(".github/x.yml"), { ...c, protectedPaths: ["ci/*.yml", ".github/**"] }).allow, false, "any one pattern");
});

test("an edit to an existing test file is recorded, a new test file is not", (t) => {
  const c = ctx(t);
  assert.deepEqual(onPreToolUse({ tool: "Edit", input: { file_path: "plugins/zunft/test/a.test.ts" } }, c), {
    allow: true,
    records: [{ kind: "test-edit", path: "plugins/zunft/test/a.test.ts" }],
  });
  assert.deepEqual(onPreToolUse(writeTo(join(c.worktree, "tests/test_b.py")), { ...c, planPaths: null }), {
    allow: true,
    records: [{ kind: "test-edit", path: "tests/test_b.py" }],
  });
  assert.deepEqual(onPreToolUse(writeTo("plugins/zunft/test/new.test.ts"), c), { allow: true, records: [] });
  write(c.worktree, "plugins/zunft/test/helpers.ts", "old\n");
  assert.deepEqual(onPreToolUse(writeTo("plugins/zunft/test/helpers.ts"), c), {
    allow: true,
    records: [{ kind: "test-edit", path: "plugins/zunft/test/helpers.ts" }],
  }, "a file in a test/ directory");
});

test("a write to a path the plan does not list is recorded; with plan: none nothing is", (t) => {
  const c = ctx(t);
  assert.deepEqual(onPreToolUse(writeTo("docs/elsewhere.md"), c), { allow: true, records: [{ kind: "unplanned", path: "docs/elsewhere.md" }] });
  assert.deepEqual(onPreToolUse(writeTo("test/fixtures/streams/b.jsonl"), c), { allow: true, records: [] }, "a glob in the list");
  const unplanned = (path: string) => ({ allow: true, records: [{ kind: "unplanned", path }] });
  assert.deepEqual(onPreToolUse(writeTo("test/fixtures/streams/sub/b.jsonl"), c), unplanned("test/fixtures/streams/sub/b.jsonl"));
  assert.deepEqual(onPreToolUse(writeTo("plugins/zunft/src/sdk.tsx"), { ...c, planPaths: ["sdk.ts"] }), unplanned("plugins/zunft/src/sdk.tsx"));
  assert.deepEqual(onPreToolUse(writeTo("docs/elsewhere.md"), { ...c, planPaths: null }), { allow: true, records: [] });
  assert.deepEqual(onPreToolUse({ tool: "Read", input: { file_path: "/etc/hosts" } }, c), { allow: true, records: [] }, "reads are not writes");
});

test("three denials in a round make it fail: the round reruns instead of reaching the Beschau", (t) => {
  const c = ctx(t);
  const calls = ["git push", "git rebase main", "git reset --hard"].map((command) => onPreToolUse({ tool: "Bash", input: { command } }, c));
  const denials = calls.filter((v) => !v.allow).length;
  const report = { status: "pass", cause: "none", suite: { passed: 5, total: 5 } } as const;
  assert.equal(next({ step: "round" }, { report, ciGreen: true, denials }, fresh("011-a"), DEFAULTS).at?.step, "round");
  assert.equal(next({ step: "round" }, { report, ciGreen: true, denials: denials - 1 }, fresh("011-a"), DEFAULTS).at?.step, "beschau");
});
