import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { parseItem } from "../src/queue.ts";

const full = `# Build the thing
kind: feature
done when: \`npm test\` passes
spec: .brain/specs/x.md
plan: .brain/plans/x.md
source: backlog
resume: abc1234; a.ts:3 the first finding; b.ts:9 the second
ruled: schaumeister

Body line one.

Tests: more body.
`;

test("every header line, required and optional, is read", () => {
  assert.deepEqual(parseItem("011-x", full), {
    name: "011-x",
    title: "Build the thing",
    kind: "feature",
    doneWhen: "`npm test` passes",
    spec: ".brain/specs/x.md",
    plan: ".brain/plans/x.md",
    source: "backlog",
    resume: { head: "abc1234", findings: ["a.ts:3 the first finding", "b.ts:9 the second"] },
    ruled: "schaumeister",
    body: "Body line one.\n\nTests: more body.\n",
  });
});

test("optional header lines may be left out", () => {
  const item = parseItem("000-red", "# Fix it\nkind: defect\ndone when: green\nspec: none\n\nwhy\n");
  assert.deepEqual(item, {
    name: "000-red",
    title: "Fix it",
    kind: "defect",
    doneWhen: "green",
    spec: "none",
    plan: null,
    source: null,
    resume: null,
    ruled: null,
    body: "why\n",
  });
});

test("CRLF line ends read the same as LF", () => {
  assert.deepEqual(parseItem("011-x", full.replaceAll("\n", "\r\n")), parseItem("011-x", full));
});

test("a broken header is an error naming the line", () => {
  const cases: [string, RegExp][] = [
    ["kind: feature\ndone when: x\nspec: none\n", /line 1: .*title/],
    ["# T\nkind: chore\ndone when: x\nspec: none\n", /line 2: .*kind "chore"/],
    ["# T\nkind: feature\nspec: none\n", /done when/],
    ["# T\nkind: feature\ndone when: x\n", /spec/],
    ["# T\nkind: feature\ndone when: x\nspec: none\ncolour: red\n", /line 5: .*colour/],
    ["# T\nkind: feature\nkind: defect\ndone when: x\nspec: none\n", /line 3: .*kind.*twice/],
    ["# T\nkind: feature\ndone when: x\nspec: none\nno colon here\n", /line 5/],
    ["# T\nkind: feature\ndone when: x\nspec: none\nresume: abc1234\n", /line 5: .*resume/],
  ];
  for (const [text, error] of cases) {
    const parsed = parseItem("n", text);
    assert.ok("error" in parsed, text);
    assert.match(parsed.error, error, text);
    assert.equal(parsed.name, "n");
  }
});

test("each error says what is wrong", () => {
  const cases: [string, string][] = [
    ["#   \nkind: feature\n", "line 1: the first line must be the title, `# <title>`"],
    ["# T\n kind: feature\n", "line 2: expected a header line `<key>: <value>`"],
    ["# T\nkind: feature\ndone when: x\n\nbody", 'line 4: missing header line "spec:"'],
  ];
  for (const [text, error] of cases) assert.deepEqual(parseItem("n", text), { name: "n", error });
});

test("header values and the title are trimmed, and the header may end the file", () => {
  const item = parseItem("n", "# T  \nkind: defect \ndone when: x  \nspec: none");
  assert.ok(!("error" in item));
  assert.deepEqual([item.title, item.kind, item.doneWhen, item.body], ["T", "defect", "x", ""]);
});

test("a line of spaces ends the header like a blank one", () => {
  const item = parseItem("n", "# T\nkind: feature\ndone when: x\nspec: none\n   \nBody\n");
  assert.ok(!("error" in item));
  assert.equal(item.body, "Body\n");
});

test("every queue file in this repo's git history parses", () => {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", cwd: root });
  const log = git("log", "--all", "--diff-filter=A", "--format=%H", "--name-only", "--", ".brain/queue/*.md");
  let commit = "";
  let seen = 0;
  for (const line of log.split("\n")) {
    if (/^[0-9a-f]{40,64}$/.test(line)) commit = line;
    else if (line.trim()) {
      const text = git("show", `${commit}:${line}`);
      const parsed = parseItem(basename(line, ".md"), text);
      assert.ok(!("error" in parsed), `${line} at ${commit}: ${"error" in parsed ? parsed.error : ""}`);
      seen++;
    }
  }
  // CI's depth-1 clone holds only today's queue, which may be empty.
  if (git("rev-parse", "--is-shallow-repository").trim() === "false") assert.ok(seen > 0);
});
