// One case per row of the spec's table (.brain/specs/2026-12-18-simple-loop-design.md), then EDGES held to next().
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config.ts";
import { EDGES, STEPS, fresh, next, type At, type Build, type Decision, type History, type Outcomes, type Step } from "../src/route.ts";
import type { Finding } from "../src/agent.ts";

const h = (over: Partial<History> = {}): History => ({ ...fresh("011-x"), ...over });
const go = <S extends Step>(at: At & { step: S }, outcome: Outcomes[S], history = h()) => next(at, outcome, history, DEFAULTS);
const why = (d: Decision) => (d.at?.step === "stuck" ? d.at.why : null);

const built = (status: "pass" | "fail" | "needs-approval", ci: string | null = null): Build => ({ report: { status, cause: `cause of ${status}` }, ci });
const finding = (over: Partial<Finding> = {}): Finding => ({
  reviewer: "code-review",
  tag: "fix",
  file: "src/a.ts",
  line: 3,
  summary: "breaks the spec",
  ...over,
});
const done = (...findings: Finding[]) => ({ reviewer: "code-review", report: { status: "done" as const, findings } });
const failed = (reviewer = "code-review") => ({ reviewer, report: { status: "reviewer failed" as const, reason: "no report twice" } });
const BUILD: At = { step: "build", rejected: null };

test("fresh: no rounds, nothing open", () => {
  assert.deepEqual(fresh("011-x"), { name: "011-x", rounds: 0, open: [], toFile: [], reviewed: [], closing: null });
});

test("a review adds the commit it read, whatever it found; a build keeps them", () => {
  for (const found of [[], [finding()], [finding({ tag: "cosmetic" })]])
    assert.deepEqual(go({ step: "review" }, { reports: [done(...found)], commit: "c2" }, h({ rounds: 2, reviewed: ["c1"] })).history.reviewed, ["c1", "c2"]);
  for (const ci of [null, "CI failed: x"]) assert.deepEqual(go(BUILD, built("pass", ci), h({ rounds: 1, reviewed: ["c1"] })).history.reviewed, ["c1"]);
});

test("the full review and the first fix check may send the item back, the second fix check no more", () => {
  const review = (reviewed: string[], ...found: Finding[]) => next({ step: "review" }, { reports: [done(...found)], commit: "now" }, h({ rounds: 3, reviewed }), { ...DEFAULTS, maxRounds: 9 });
  assert.deepEqual(review([], finding()).at, { step: "build", rejected: null });
  assert.deepEqual(review(["c1"], finding()).at, { step: "build", rejected: null });
  assert.deepEqual(why(review(["c1", "c2"], finding())), {
    kind: "cap",
    step: "review",
    text: "3 builds and review still finds: src/a.ts:3 breaks the spec (code-review)",
  });
  for (const before of [[], ["c1"], ["c1", "c2"]]) assert.deepEqual(review(before, finding({ tag: "cosmetic" })).at, { step: "ship", commit: "now" });
});

test("build -> review: CI green and a pass, counted", () => {
  const d = go(BUILD, built("pass"));
  assert.deepEqual(d.at, { step: "review" });
  assert.equal(d.history.rounds, 1);
});

test("build -> build: red CI carries the CI failure to the next build", () => {
  const d = go(BUILD, built("pass", "CI failed: npm test: 2 failing"));
  assert.deepEqual(d.at, { step: "build", rejected: "CI failed: npm test: 2 failing" });
  assert.equal(d.history.rounds, 1);
});

test("build -> build: a report that is not pass carries its cause, even on green CI", () => {
  assert.deepEqual(go(BUILD, built("fail")).at, { step: "build", rejected: "the builder reported fail: cause of fail" });
});

test("build -> stuck: needs-approval, at once", () => {
  const d = go(BUILD, built("needs-approval"));
  assert.deepEqual(why(d), { kind: "needs-approval", step: "build", text: "cause of needs-approval" });
  assert.equal(d.history.rounds, 1);
});

test("build -> stuck: the cap, when the last allowed build does not pass", () => {
  const last = h({ rounds: DEFAULTS.maxRounds - 1 });
  assert.deepEqual(why(go(BUILD, built("pass", "CI failed: x"), last)), {
    kind: "cap",
    step: "build",
    text: `${DEFAULTS.maxRounds} builds and still not green: CI failed: x`,
  });
  assert.deepEqual(go(BUILD, built("pass"), last).at, { step: "review" }, "the last build may still pass");
  assert.deepEqual(go(BUILD, built("fail"), h({ rounds: DEFAULTS.maxRounds - 2 })).at?.step, "build", "one build left");
});

test("build: open findings stay open through a red rebuild", () => {
  const open = [finding()];
  assert.deepEqual(go(BUILD, built("fail"), h({ open })).history.open, open);
});

test("review -> ship: old bugs and cosmetic remarks send nothing back, and both are kept for the ship", () => {
  const rest = [finding({ tag: "old-bug", summary: "f loses the last row" }), finding({ tag: "cosmetic", summary: "rename it" })];
  const d = go({ step: "review" }, { reports: [done(...rest)], commit: "c0ffee" }, h({ open: [finding()] }));
  assert.deepEqual(d.at, { step: "ship", commit: "c0ffee" });
  assert.deepEqual(d.history.open, []);
  assert.deepEqual(d.history.toFile, rest);
});

test("findings to file add up over the item's reviews, without exact repeats", () => {
  const older = finding({ tag: "old-bug", summary: "older" });
  const near = [{ file: "src/b.ts" }, { line: 4 }, { summary: "newer" }].map((over) => ({ ...older, ...over }));
  const repeat = { ...older, reviewer: "mattpocock-skills:code-review" };
  const d = go({ step: "review" }, { reports: [done(repeat, ...near, near[0])], commit: "c0ffee" }, h({ toFile: [older] }));
  assert.deepEqual(d.history.toFile, [older, ...near]);
});

test("review -> build: fix findings from every reviewer open", () => {
  const a = finding();
  const b = finding({ reviewer: "mattpocock-skills:code-review", line: 9 });
  const c = finding({ summary: "no test" });
  const d = go({ step: "review" }, { reports: [done(a, c), { reviewer: b.reviewer, report: { status: "done", findings: [b] } }], commit: "c0ffee" }, h({ rounds: 1 }));
  assert.deepEqual(d.at, { step: "build", rejected: null });
  assert.deepEqual(d.history.open, [a, c, b]);
});

test("review -> build: a review with fixes and others opens the fixes and keeps only the others", () => {
  const fix = finding();
  const other = finding({ tag: "cosmetic", summary: "later" });
  const d = go({ step: "review" }, { reports: [done(fix, other)], commit: "c0ffee" }, h({ rounds: 1 }));
  assert.deepEqual(d.history.open, [fix]);
  assert.deepEqual(d.history.toFile, [other]);
});

test("review -> stuck: fix findings when no build is left, each cited", () => {
  const d = go({ step: "review" }, { reports: [done(finding(), finding({ line: 9, summary: "no test" }))], commit: "c0ffee" }, h({ rounds: DEFAULTS.maxRounds }));
  assert.deepEqual(why(d), {
    kind: "cap",
    step: "review",
    text: `${DEFAULTS.maxRounds} builds and review still finds: src/a.ts:3 breaks the spec (code-review); src/a.ts:9 no test (code-review)`,
  });
});

test("review -> stuck: a reviewer that failed its retry", () => {
  const d = go({ step: "review" }, { reports: [done(finding()), failed("mattpocock-skills:code-review")], commit: "c0ffee" });
  assert.deepEqual(why(d), { kind: "reviewer-failed", step: "review", text: "mattpocock-skills:code-review failed twice: no report twice" });
});

test("ship ends the item when the commit is on origin/main", () => {
  const d = go({ step: "ship", commit: "c0ffee" }, { kind: "pushed", sha: "abc1234", onOrigin: true });
  assert.equal(d.at, null);
  assert.equal(d.history.closing, "011-x shipped at abc1234");
});

test("ship -> stuck: a failed push, or a pushed commit missing from origin/main", () => {
  assert.deepEqual(why(go({ step: "ship", commit: "c0ffee" }, { kind: "failed", reason: "rebase onto origin/main conflicts" })), {
    kind: "ship-failed",
    step: "ship",
    text: "rebase onto origin/main conflicts",
  });
  assert.deepEqual(why(go({ step: "ship", commit: "c0ffee" }, { kind: "pushed", sha: "abc1234", onOrigin: false })), {
    kind: "ship-failed",
    step: "ship",
    text: "pushed abc1234 is missing from origin/main",
  });
});

test("stuck ends the item with its reason", () => {
  const d = go({ step: "stuck", why: { kind: "cap", step: "review", text: "still finds" } }, {});
  assert.equal(d.at, null);
  assert.equal(d.history.closing, "011-x stuck at review: still finds");
});

/** Every outcome each step can meet, in the histories that change where it goes. */
function everyDecision(): [Step, Decision][] {
  const histories = [h(), h({ rounds: DEFAULTS.maxRounds - 1 }), h({ rounds: DEFAULTS.maxRounds })];
  const outcomes: { [S in Step]: [At & { step: S }, Outcomes[S]][] } = {
    build: (["pass", "fail", "needs-approval"] as const).flatMap((s) => [null, "CI failed"].map((ci) => [BUILD as At & { step: "build" }, built(s, ci)] as [At & { step: "build" }, Build])),
    review: [[{ step: "review" }, { reports: [done()], commit: "c0ffee" }], [{ step: "review" }, { reports: [done(finding())], commit: "c0ffee" }], [{ step: "review" }, { reports: [failed()], commit: "c0ffee" }]],
    ship: [
      [{ step: "ship", commit: "c0ffee" }, { kind: "pushed", sha: "a", onOrigin: true }],
      [{ step: "ship", commit: "c0ffee" }, { kind: "pushed", sha: "a", onOrigin: false }],
      [{ step: "ship", commit: "c0ffee" }, { kind: "failed", reason: "x" }],
    ],
    stuck: [[{ step: "stuck", why: { kind: "cap", step: "build", text: "x" } }, {}]],
  };
  return STEPS.flatMap((s) => histories.flatMap((hist) => (outcomes[s] as [At, never][]).map(([at, o]) => [s, next(at as never, o, hist, DEFAULTS)] as [Step, Decision])));
}

test("EDGES holds every transition next() takes, and next() takes every edge", () => {
  const taken = new Set(everyDecision().flatMap(([from, d]) => (d.at ? [`${from}>${d.at.step}`] : [])));
  assert.deepEqual([...taken].sort(), EDGES.map(([a, b]) => `${a}>${b}`).sort());
});
