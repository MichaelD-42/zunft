import { test } from "node:test";
import assert from "node:assert/strict";
import { KINDS, parseReport, ReportError, schema, type Kind, type Reports } from "../src/schemas.ts";

const finding = { reviewer: "code-review", tag: "fix", file: "src/a.ts", line: 1, summary: "breaks the spec" } as const;

/** Every report shape the fake agent of 011's main.test.ts returns, per kind. */
const SAMPLES: { [K in Kind]: Reports[K][] } = {
  round: [
    { status: "pass", cause: "none" },
    { status: "fail", cause: "x fails" },
    { status: "needs-approval", cause: "departs" },
  ],
  review: [
    { status: "done", findings: [finding, { ...finding, tag: "old-bug" }, { ...finding, tag: "cosmetic", line: 0 }] },
    { status: "done", findings: [] },
    { status: "reviewer failed", reason: "no skill" },
  ],
  ship: [
    { commitSubject: "Build A", commitBody: "What shipped.", learned: "Learned a thing." },
    { commitSubject: "Build A", commitBody: "", learned: "" },
  ],
};

type Obj = { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };

test("each report kind's schema is one object holding the report, so the API takes it as a tool input", () => {
  assert.deepEqual(KINDS.toSorted(), ["review", "round", "ship"]);
  for (const kind of KINDS) {
    const s = schema(kind) as Obj;
    assert.equal(s.type, "object", kind);
    assert.deepEqual(s.required, ["report"], kind);
    assert.equal(s.additionalProperties, false, kind);
  }
});

test("every sample report has a schema variant whose required and properties are exactly its keys", () => {
  for (const kind of KINDS) {
    const variants = ((schema(kind) as Obj).properties.report as { anyOf: Obj[] }).anyOf;
    for (const sample of SAMPLES[kind]) {
      const keys = Object.keys(sample).sort();
      const match = variants.filter((v) => v.required.toSorted().join() === keys.join() && Object.keys(v.properties).sort().join() === keys.join());
      assert.ok(match.length >= 1, `${kind}: ${JSON.stringify(sample)}`);
      for (const v of variants) assert.equal(v.additionalProperties, false, kind);
    }
  }
});

test("every sample report parses back to itself", () => {
  for (const kind of KINDS) for (const sample of SAMPLES[kind]) assert.deepEqual(parseReport(kind, { report: sample }), sample, kind);
});

test("a report off its schema is a typed error naming the kind", () => {
  const bad: [Kind, unknown][] = [
    ["round", { report: { status: "pass" } }],
    ["round", { report: { status: "won", cause: "" } }],
    ["round", { report: { status: "pass", cause: "", suite: { passed: 1, total: 1 } } }],
    ["round", { status: "pass", cause: "" }],
    ["review", { report: { status: "done", findings: [{ ...finding, tag: "follow-up" }] } }],
    ["review", { report: { status: "done", findings: [{ ...finding, severity: "Minor" }] } }],
    ["review", { report: { status: "done", findings: [{ ...finding, line: -1 }] } }],
    ["review", { report: { status: "done", findings: [{ ...finding, line: 1.5 }] } }],
    ["review", { report: { status: "done", findings: "none" } }],
    ["review", { report: { status: "reviewer failed", findings: [] } }],
    ["ship", { report: { commitSubject: "x", commitBody: "", capability: "c", learned: "" } }],
    ["ship", { report: { commitSubject: 7, commitBody: "", learned: "" } }],
    ["ship", null],
    ["ship", undefined],
    ["ship", { report: [] }],
  ];
  for (const [kind, value] of bad) {
    assert.throws(() => parseReport(kind, value), (e) => e instanceof ReportError && e.message.startsWith(`${kind} report off its schema`), JSON.stringify(value));
  }
  const long = { report: { status: "x".repeat(1000), cause: "" } };
  assert.throws(() => parseReport("round", long), (e: Error) => e.message === `round report off its schema: ${JSON.stringify(long).slice(0, 300)}`);
});
