// Ported case by case from the Python test_fix_lines.py, deleted at the cutover. Its usage case has no port: the typed signature takes exactly two refs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeFinding, written } from "../src/fixLines.ts";
import { git, repo, write, type T } from "./helpers.ts";

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);

/** A base commit, then on factory/x: a.py line 3 changed, old line 8 deleted, docs/b.md added. */
function setUp(t: T) {
  const dir = repo(t);
  write(dir, "a.py", lines(10).join("\n") + "\n");
  git(dir, "add", "a.py");
  git(dir, "commit", "-qm", "base");
  const noted = git(dir, "rev-parse", "--short", "HEAD");
  git(dir, "switch", "-qc", "factory/x");
  const changed = lines(10);
  changed[2] = "changed";
  changed.splice(7, 1); // old line 8, so the hunk is +7,0
  write(dir, "a.py", changed.join("\n") + "\n");
  write(dir, "docs/b.md", "new\nfile\n");
  git(dir, "add", "a.py", "docs/b.md");
  git(dir, "commit", "-qm", "fix");
  git(dir, "switch", "-q", "main");
  return { dir, noted };
}

async function marks(t: T, findings: string[]) {
  const { dir, noted } = setUp(t);
  const w = await written(dir, noted, "factory/x");
  return findings.map((f) => placeFinding(f, w));
}

test("marks each finding in or out", async (t) => {
  const findings = [
    "Important fix: breaks the spec a.py:3 changed line",
    "Minor follow-up a.py:5 untouched line",
    "Important fix: breaks decision 2026-12-13 docs/b.md:2 new file",
    "Important fix: breaks done-when a.py:8 next to a deleted line",
    "Critical fix: breaks done-when c.py:1 file the round never touched",
    "Important fix: breaks the spec no location given",
  ];
  assert.deepEqual(await marks(t, findings), [true, false, true, true, false, false]);
});

test("any location in the finding places it", async (t) => {
  const findings = [
    "Important fix: breaks .brain/spec.md:12 a.py:3 changed line",
    "Important fix: breaks the spec a.py:3, the changed line",
    "Important fix: breaks the spec (a.py:3) the changed line",
    "Minor follow-up a.py:5; at 18:47 the run stopped",
  ];
  assert.deepEqual(await marks(t, findings), [true, true, true, false]);
});

test("a deletion marks the lines on both sides of it", async (t) => {
  const { dir, noted } = setUp(t);
  assert.deepEqual((await written(dir, noted, "factory/x"))["a.py"].toSorted((a, b) => a - b), [3, 7, 8]);
});

test("a non-ASCII path is read", async (t) => {
  const { dir, noted } = setUp(t);
  git(dir, "switch", "-q", "factory/x");
  write(dir, "café.py", "x\n");
  git(dir, "add", "café.py");
  git(dir, "commit", "-qm", "umlaut");
  git(dir, "switch", "-q", "main");
  assert.equal(placeFinding("Minor follow-up café.py:1 y", await written(dir, noted, "factory/x")), true);
});

test("a line just past a hunk is out", async (t) => {
  assert.deepEqual(await marks(t, ["Important fix: x a.py:4 after the change"]), [false]);
});

test("a blank finding is out", async (t) => {
  assert.deepEqual(await marks(t, ["", "Minor follow-up a.py:3 y"]), [false, true]);
});

test("lines past 9, long hunks, hunk-like text and a deleted file read right", async (t) => {
  const { dir } = setUp(t);
  git(dir, "switch", "-q", "factory/x");
  write(dir, "long.py", lines(30).join("\n") + "\n");
  git(dir, "add", "long.py");
  git(dir, "commit", "-qm", "long");
  const base = git(dir, "rev-parse", "HEAD");
  const changed = lines(30);
  for (let i = 11; i < 23; i++) changed[i] = `changed ${i}`; // lines 12 to 23: a 12-line hunk
  changed[25] = "x @@ -1 +90 @@ not a hunk";
  write(dir, "long.py", changed.join("\n") + "\n");
  git(dir, "rm", "-q", "a.py");
  git(dir, "commit", "-qam", "change");
  const w = await written(dir, base, "HEAD");
  assert.deepEqual(Object.keys(w).sort(), ["long.py"]);
  assert.deepEqual(w["long.py"], [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26]);
  assert.equal(placeFinding("Important fix: x long.py:12 y", w), true);
  assert.equal(placeFinding("Important fix: x long.py:1 y", w), false);
});

test("an unknown ref fails loudly", async (t) => {
  const { dir, noted } = setUp(t);
  await assert.rejects(written(dir, noted, "factory/missing"), /factory\/missing/);
});
