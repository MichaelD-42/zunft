import { test } from "node:test";
import assert from "node:assert/strict";
import { KINDS, parseReport, ReportError, schema, type Kind, type Reports } from "../src/schemas.ts";

const finding = { reviewer: "code-review", severity: "Important", tag: "fix", file: "src/a.ts", line: 1, summary: "breaks the spec" } as const;

/** Every report shape the fake agent of 011's main.test.ts returns, per kind. */
const SAMPLES: { [K in Kind]: Reports[K][] } = {
  baseline: [{ status: "ready" }, { status: "red-baseline", cause: "a.test.ts fails" }],
  round: [
    { status: "pass", cause: "none", suite: { passed: 11, total: 11 } },
    { status: "fail", cause: "x fails", suite: { passed: 3, total: 4 } },
    { status: "needs-approval", cause: "departs", suite: { passed: 0, total: 0 } },
  ],
  review: [
    { status: "done", findings: [finding, { ...finding, severity: "Critical", tag: "follow-up" }, { ...finding, severity: "Minor", line: 0 }] },
    { status: "done", findings: [] },
    { status: "reviewer failed", reason: "no skill" },
  ],
  beschau: [{ inScope: true, reason: "in scope" }],
  ship: [
    { commitSubject: "Build A", commitBody: "What shipped.", capability: "Build A works", learned: "Learned a thing." },
    { commitSubject: "Build A", commitBody: "", capability: null, learned: "" },
  ],
  ruling: [{ rule: true, ruling: "fix it", openFindings: ["src/a.ts:1 x"], followUps: [] }, { rule: false, why: "no" }],
};

type Obj = { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };

test("each report kind's schema is one object holding the report, so the API takes it as a tool input", () => {
  assert.deepEqual(KINDS.toSorted(), ["baseline", "beschau", "review", "round", "ruling", "ship"]);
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
    ["round", { report: { status: "pass", cause: "none" } }],
    ["round", { report: { status: "won", cause: "", suite: { passed: 1, total: 1 } } }],
    ["round", { report: { status: "pass", cause: "", suite: { passed: 1.5, total: 2 } } }],
    ["round", { report: { status: "pass", cause: "", suite: { passed: -1, total: 2 } } }],
    ["round", { status: "pass", cause: "", suite: { passed: 1, total: 1 } }],
    ["baseline", { report: { status: "ready", cause: "extra" } }],
    ["review", { report: { status: "done", findings: [{ ...finding, severity: "Blocker" }] } }],
    ["review", { report: { status: "done", findings: "none" } }],
    ["beschau", { report: { inScope: "yes", reason: "" } }],
    ["ship", { report: { commitSubject: "x", commitBody: "", capability: 7, learned: "" } }],
    ["ruling", { report: { rule: true, why: "no" } }],
    ["ruling", null],
    ["ruling", undefined],
    ["beschau", { report: [] }],
  ];
  for (const [kind, value] of bad) {
    assert.throws(() => parseReport(kind, value), (e) => e instanceof ReportError && e.message.startsWith(`${kind} report off its schema`), JSON.stringify(value));
  }
  const long = { report: { inScope: "x".repeat(1000), reason: "" } };
  assert.throws(() => parseReport("beschau", long), (e: Error) => e.message === `beschau report off its schema: ${JSON.stringify(long).slice(0, 300)}`);
});
