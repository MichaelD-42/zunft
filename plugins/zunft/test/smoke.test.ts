import { test } from "node:test";
import assert from "node:assert/strict";

test("the program's entry module loads under Node's type stripping", async () => {
  assert.equal(typeof (await import("../src/index.ts")), "object");
});
