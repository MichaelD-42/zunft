import { test } from "node:test";
import assert from "node:assert/strict";
import { findSecret, mask } from "../src/secrets.ts";

// Built from parts, so this file's own diff carries no token for the scan to refuse.
const patterns = ["sk-" + "ant-", "CLAUDE_CODE_OAUTH" + "_TOKEN=", "ANTHROPIC_API" + "_KEY="];

const diff = (added: string) =>
  `diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\n@@ -1 +1,2 @@\n context\n+${added}\n`;

test("each of the three token patterns is refused", () => {
  for (const p of patterns) assert.equal(findSecret(diff(`x ${p}abc123`)), p, p);
});

test("a clean diff passes", () => {
  assert.equal(findSecret(diff("const x = 1;")), null);
  assert.equal(findSecret(""), null);
});

test("a file header that names a pattern is not an added line", () => {
  const path = `notes/${patterns[0]}howto.md`;
  assert.equal(findSecret(`--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+new\n`), null);
});

test("a token only on a removed line passes: the commit takes it out", () => {
  assert.equal(findSecret(`--- a/.env\n+++ b/.env\n@@ -1 +0,0 @@\n-${patterns[0]}abc\n`), null);
});

test("a masked text passes the scan and keeps all but the credentials", () => {
  for (const p of patterns) {
    const masked = mask(`a ${p}abc-1.2 b ${p}x c`);
    assert.equal(masked, `a ${p.slice(0, -1)} *** b ${p.slice(0, -1)} *** c`);
    assert.equal(findSecret(diff(masked)), null);
  }
  assert.equal(mask(`${patterns[2]} is not set`), "ANTHROPIC_API" + "_KEY *** is not set");
  assert.equal(mask("nothing here"), "nothing here");
});
