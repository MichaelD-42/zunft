// One case per edge of the plan's Routing table, then the backlog's dead ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config.ts";
import { fresh, next, rulingAllowed, type At, type Build, type Decision, type History, type Outcomes, type Step } from "../src/route.ts";
import type { Finding } from "../src/agent.ts";

const h = (over: Partial<History> = {}): History => ({ ...fresh("011-x"), ...over });
const go = <S extends Step>(at: At & { step: S }, outcome: Outcomes[S], history = h()) =>
  next(at, outcome, history, DEFAULTS);
/** The stuck step's reason, or null when the decision is not stuck. */
const why = (d: Decision) => (d.at?.step === "stuck" ? d.at.why : null);

/** The head a fix round started from, and the worktree's head after a review pass. */
const FROM = "f0f0f0f";
const HEAD = "a1a1a1a";

const build = (status: "pass" | "fail" | "needs-approval", passed = 5, over: Partial<Build> = {}): Build => ({
  report: { status, cause: `cause ${passed}`, suite: { passed, total: 10 } },
  ciGreen: true,
  denials: 0,
  ...over,
});
const finding = (over: Partial<Finding> = {}): Finding => ({
  reviewer: "code-review",
  severity: "Important",
  tag: "fix",
  file: "src/a.ts",
  line: 3,
  summary: "breaks the spec",
  ...over,
});
const done = (...findings: Finding[]) => ({ reviewer: "code-review", report: { status: "done" as const, findings } });
const failed = (reviewer = "code-review") => ({ reviewer, report: { status: "reviewer failed" as const, reason: "no skill" } });
const reviews = (...reports: ReturnType<typeof done | typeof failed>[]) => ({ reports, head: HEAD });
const checked = (written: Record<string, number[]>, ...reports: ReturnType<typeof done | typeof failed>[]) => ({ reports, written, head: HEAD });
const fix = (fixRound: 1 | 2) => ({ step: "fix" as const, fixRound, from: FROM });
const fixCheck = (fixRound: 1 | 2) => ({ step: "fixCheck" as const, fixRound, from: FROM });

test("sync: no .zunft/config.json on origin/main closes", () => {
  const d = go({ step: "sync" }, { kind: "no-config", error: "no .zunft/config.json" });
  assert.deepEqual(d.at, { step: "close", after: "sync" });
  assert.equal(d.history.closing, "no .zunft/config.json");
});

test("sync: no reviewer installed closes", () => {
  const d = go({ step: "sync" }, { kind: "no-reviewer" });
  assert.deepEqual(d.at, { step: "close", after: "sync" });
  assert.equal(d.history.closing, "no reviewer installed");
});

test("sync: otherwise ci", () => {
  assert.deepEqual(go({ step: "sync" }, { kind: "ok" }).at, { step: "ci" });
});

test("ci: always pick", () => {
  assert.deepEqual(go({ step: "ci" }, { kind: "ok" }).at, { step: "pick" });
});

test("pick: queue empty closes", () => {
  const d = go({ step: "pick" }, { kind: "empty" });
  assert.deepEqual(d.at, { step: "close", after: "pick" });
  assert.equal(d.history.closing, "queue empty");
});

test("pick: item found goes to recovery", () => {
  assert.deepEqual(go({ step: "pick" }, { kind: "found" }).at, { step: "recovery" });
});

test("pick: a malformed queue file is stuck with its parse error", () => {
  const d = go({ step: "pick" }, { kind: "malformed", error: "line 2: kind" });
  assert.deepEqual(d.at, { step: "stuck", why: { kind: "malformed", step: "pick", text: "line 2: kind" } });
});

test("recovery: a stale worktree that refuses removal is stuck", () => {
  const d = go({ step: "recovery" }, { kind: "stale-worktree", path: "/w" });
  assert.deepEqual(why(d), { kind: "stale-worktree", step: "recovery", text: "stale worktree /w refuses removal" });
});

test("recovery: otherwise baseline", () => {
  assert.deepEqual(go({ step: "recovery" }, { kind: "ok" }).at, { step: "baseline" });
});

test("baseline: red on a 000- item goes to round", () => {
  assert.deepEqual(go({ step: "baseline" }, { kind: "red", cause: "x", filed: false }, h({ name: "000-red" })).at, {
    step: "round",
  });
});

test("baseline: red on another item closes, with 000-red-suite filed", () => {
  const d = go({ step: "baseline" }, { kind: "red", cause: "x", filed: true });
  assert.deepEqual(d.at, { step: "close", after: "baseline" });
  assert.equal(d.history.closing, "red baseline: filed 000-red-suite: x");
});

test("baseline: ready and resuming goes to fix 1 with the resumed findings, from the resumed head", () => {
  const resumed = [finding({ reviewer: "resume" })];
  const d = go({ step: "baseline" }, { kind: "ready", resume: { findings: resumed, head: HEAD } });
  assert.deepEqual(d.at, { step: "fix", fixRound: 1, from: HEAD });
  assert.deepEqual(d.history.open, resumed);
  assert.equal(d.history.fixRounds, 1);
});

test("baseline: ready and not resuming goes to round", () => {
  assert.deepEqual(go({ step: "baseline" }, { kind: "ready", resume: null }).at, { step: "round" });
});

test("round: needs-approval is stuck", () => {
  const d = go({ step: "round" }, build("needs-approval"));
  assert.deepEqual(why(d), { kind: "needs-approval", step: "round", text: "cause 5" });
});

test("round: three rounds in a row passing no more tests are stuck", () => {
  let history = h({ lastPassed: 5 });
  for (const passed of [5, 4]) {
    const d = go({ step: "round" }, build("fail", passed), history);
    history = d.history;
    assert.deepEqual(d.at, { step: "round" });
  }
  const d = go({ step: "round" }, build("fail", 4), history);
  assert.equal(why(d)?.kind, "no-progress");
  assert.equal(d.history.rounds, 3);
});

test("round: a round that passes more tests resets the count", () => {
  const d = go({ step: "round" }, build("fail", 6), h({ lastPassed: 5, noProgress: 2 }));
  assert.deepEqual(d.at, { step: "round" });
  assert.equal(d.history.noProgress, 0);
  assert.equal(d.history.lastPassed, 6);
});

test("round: fail, or a pass that does not count, goes to round", () => {
  assert.deepEqual(go({ step: "round" }, build("fail")).at, { step: "round" });
  const red = go({ step: "round" }, build("pass", 9, { ciGreen: false }), h({ lastPassed: 5 }));
  assert.deepEqual(red.at, { step: "round" });
  assert.equal(red.history.noProgress, 1, "a pass that does not count makes no progress");
  assert.equal(red.history.lastPassed, 5);
});

test("round: 3 denials make it a fail, so round", () => {
  assert.deepEqual(go({ step: "round" }, build("pass", 5, { denials: 3 })).at, { step: "round" });
  assert.deepEqual(go({ step: "round" }, build("pass", 5, { denials: 2 })).at, { step: "beschau", fixRound: 0 });
});

test("round: pass goes to beschau", () => {
  const d = go({ step: "round" }, build("pass"), h({ veto: "old" }));
  assert.deepEqual(d.at, { step: "beschau", fixRound: 0 });
  assert.equal(d.history.veto, null);
});

test("beschau: a first veto sends one more round, with the reason; a vetoed fix round reruns from its head", () => {
  const d = go({ step: "beschau", fixRound: 0 }, { inScope: false, reason: "edits the CI" });
  assert.deepEqual(d.at, { step: "round" });
  assert.equal(d.history.veto, "edits the CI");
  assert.deepEqual(go({ step: "beschau", fixRound: 2, from: FROM }, { inScope: false, reason: "x" }).at, fix(2));
});

test("beschau: a second veto is stuck", () => {
  const d = go({ step: "beschau", fixRound: 0 }, { inScope: false, reason: "again" }, h({ vetoes: 1 }));
  assert.deepEqual(why(d), { kind: "vetoes", step: "beschau", text: "again" });
});

test("beschau: in scope after a round goes to review", () => {
  assert.deepEqual(go({ step: "beschau", fixRound: 0 }, { inScope: true, reason: "ok" }).at, { step: "review" });
});

test("beschau: in scope after a fix goes to its fix check, from the fix round's head", () => {
  assert.deepEqual(go({ step: "beschau", fixRound: 1, from: FROM }, { inScope: true, reason: "ok" }).at, fixCheck(1));
});

test("review: a reviewer failing once reruns the review, twice is stuck", () => {
  const once = go({ step: "review" }, reviews(failed(), done()));
  assert.deepEqual(once.at, { step: "review" });
  const twice = go({ step: "review" }, reviews(failed(), done()), once.history);
  assert.equal(why(twice)?.kind, "reviewer-failed");
});

test("review: a fix finding goes to fix 1, from the head after the review", () => {
  const found = finding();
  const minor = finding({ severity: "Minor", line: 9 });
  const followUp = finding({ tag: "follow-up", line: 7 });
  const d = go({ step: "review" }, reviews(done(found, minor, followUp)));
  assert.deepEqual(d.at, { step: "fix", fixRound: 1, from: HEAD });
  assert.deepEqual(d.history.open, [found]);
  assert.deepEqual(d.history.findings, [found]);
  assert.deepEqual(d.history.followUps, [followUp]);
  assert.equal(d.history.fixRounds, 1);
});

test("review: none goes to ship", () => {
  const d = go({ step: "review" }, reviews(done(finding({ severity: "Minor" })), done()));
  assert.deepEqual(d.at, { step: "ship" });
});

test("fix: as round, and a pass goes to beschau with the fix round's head", () => {
  const pass = go(fix(1), build("pass"), h({ rounds: 1, fixRounds: 1 }));
  assert.deepEqual(pass.at, { step: "beschau", fixRound: 1, from: FROM });
  assert.deepEqual([pass.history.rounds, pass.history.fixRounds], [1, 1], "a fix round counts as a fix round only");
  assert.deepEqual(go(fix(2), build("fail")).at, fix(2));
  assert.equal(why(go(fix(1), build("needs-approval")))?.kind, "needs-approval");
  const stalled = go(fix(1), build("fail", 5), h({ lastPassed: 5, noProgress: 2 }));
  assert.deepEqual(why(stalled), { kind: "no-progress", step: "fix", text: "3 rounds in a row passed no more tests: cause 5" });
});

const written = { "src/a.ts": [3, 4] };

test("fixCheck: a reviewer failing twice is stuck", () => {
  const d = go(fixCheck(1), checked(written, failed()), h({ reviewerFailures: { "code-review": 1 } }));
  assert.equal(why(d)?.kind, "reviewer-failed");
});

test("fixCheck: a repeated fix finding is stuck", () => {
  const d = go(fixCheck(1), checked(written, done(finding())), h({ findings: [finding()] }));
  assert.equal(why(d)?.kind, "findings");
  assert.match(why(d)!.text, /repeat/);
});

test("fixCheck: a fix finding outside the round's lines is stuck", () => {
  const d = go(fixCheck(1), checked(written, done(finding({ line: 40 }))));
  assert.match(why(d)!.text, /outside/);
});

test("fixCheck: a new in-lines fix finding in fix round 1 goes to fix 2, from the head after the check", () => {
  const fresh = finding({ line: 4, summary: "new" });
  const d = go(fixCheck(1), checked(written, done(fresh)), h({ findings: [finding()] }));
  assert.deepEqual(d.at, { step: "fix", fixRound: 2, from: HEAD });
  assert.deepEqual(d.history.open, [fresh]);
  assert.equal(d.history.fixRounds, 2);
});

test("fixCheck: any fix finding in fix round 2 is stuck", () => {
  const d = go(fixCheck(2), checked(written, done(finding({ line: 4, summary: "new" }))));
  assert.equal(why(d)?.kind, "findings");
});

test("fixCheck: with maxFixRounds 1, any fix finding in fix round 1 is stuck", () => {
  const d = next(fixCheck(1), checked(written, done(finding({ line: 4, summary: "new" }))), h(), { ...DEFAULTS, maxFixRounds: 1 });
  assert.equal(why(d)?.kind, "findings");
});

test("fixCheck: none goes to ship", () => {
  const d = go(fixCheck(1), checked(written, done(finding({ tag: "follow-up", line: 40 }))));
  assert.deepEqual(d.at, { step: "ship" });
  assert.equal(d.history.followUps.length, 1);
});

test("ship: pushed closes", () => {
  const d = go({ step: "ship" }, { kind: "pushed", sha: "abc1234", onOrigin: true });
  assert.deepEqual(d.at, { step: "close", after: "ship" });
  assert.equal(d.history.closing, "011-x shipped at abc1234");
});

test("ship: failed is stuck", () => {
  const d = go({ step: "ship" }, { kind: "failed", reason: "CI red" });
  assert.deepEqual(why(d), { kind: "ship-failed", step: "ship", text: "CI red" });
});

test("stuck: ruling allowed closes, requeued", () => {
  const d = go({ step: "stuck", why: { kind: "findings", step: "fixCheck", text: "repeated" } }, { kind: "requeued" });
  assert.deepEqual(d.at, { step: "close", after: "stuck" });
  assert.equal(d.history.closing, "011-x requeued with a ruling");
});

test("stuck: otherwise closes with the stuck note", () => {
  const d = go({ step: "stuck", why: { kind: "needs-approval", step: "round", text: "departs" } }, { kind: "noted" });
  assert.deepEqual(d.at, { step: "close", after: "stuck" });
  assert.equal(d.history.closing, "011-x stuck at round: departs");
});

test("close: always ends", () => {
  assert.equal(go({ step: "close", after: "ship" }, {}).at, null);
});

test("a ruling is allowed once, only on review findings or no progress", () => {
  assert.equal(rulingAllowed({ kind: "findings", step: "fixCheck", text: "" }, null), true);
  assert.equal(rulingAllowed({ kind: "no-progress", step: "round", text: "" }, null), true);
  for (const kind of ["needs-approval", "reviewer-failed", "vetoes", "stale-worktree", "ship-failed", "malformed", "red-baseline"] as const)
    assert.equal(rulingAllowed({ kind, step: "round", text: "" }, null), false, kind);
  assert.equal(rulingAllowed({ kind: "findings", step: "review", text: "" }, "schaumeister"), false);
});

test("a fail that passes more tests is progress, and the first round always is", () => {
  const fail = go({ step: "round" }, build("fail", 6, { ciGreen: false }), h({ lastPassed: 5, noProgress: 2 }));
  assert.deepEqual([fail.history.noProgress, fail.history.lastPassed], [0, 6]);
  const first = go({ step: "round" }, build("fail", 0));
  assert.deepEqual([first.history.noProgress, first.history.lastPassed], [0, 0]);
});

test("a finding repeats only when its file, line and summary all match", () => {
  const written = { "src/a.ts": [3, 4], "src/b.ts": [3] };
  for (const other of [finding({ file: "src/b.ts" }), finding({ line: 4 }), finding({ summary: "other" })]) {
    const d = go(fixCheck(1), checked(written, done(other)), h({ findings: [finding()] }));
    assert.equal(d.at?.step, "fix", JSON.stringify(other));
  }
});

test("a Minor follow-up is not filed", () => {
  const d = go({ step: "review" }, reviews(done(finding({ tag: "follow-up", severity: "Minor" }))));
  assert.deepEqual(d.history.followUps, []);
});

test("each stuck reason reads as one line naming its cause", () => {
  const texts = [
    go({ step: "round" }, build("fail", 5, { report: { status: "fail", cause: "red", suite: { passed: 5, total: 9 } } }), h({ lastPassed: 5, noProgress: 2 })),
    go({ step: "review" }, reviews(failed()), h({ reviewerFailures: { "code-review": 1 } })),
    go({ step: "baseline" }, { kind: "red", cause: "a.test fails", filed: false }),
    go(fixCheck(1), checked({}, done(finding()))),
    go(fixCheck(1), checked({ "src/a.ts": [3] }, done(finding())), h({ findings: [finding()] })),
    go(fixCheck(2), checked({ "src/a.ts": [3] }, done(finding()))),
    go({ step: "ship" }, { kind: "pushed", sha: "abc1234", onOrigin: false }),
  ].map(why);
  assert.deepEqual(texts.map((s) => s?.kind), ["no-progress", "reviewer-failed", "red-baseline", "findings", "findings", "findings", "ship-failed"]);
  assert.deepEqual(texts.map((s) => s?.text), [
    "3 rounds in a row passed no more tests: red",
    "code-review failed 2 times: no skill",
    "red baseline, and filing 000-red-suite failed: a.test fails",
    "fix findings outside the fix round's lines: src/a.ts:3 breaks the spec (code-review)",
    "repeated fix findings: src/a.ts:3 breaks the spec (code-review)",
    "fix check 2 still finds: src/a.ts:3 breaks the spec (code-review)",
    "pushed abc1234 is missing from origin/main",
  ]);
  const two = go(fixCheck(2), checked({ "src/a.ts": [3, 4] }, done(finding(), finding({ line: 4 }))));
  assert.equal(why(two)?.text, "fix check 2 still finds: src/a.ts:3 breaks the spec (code-review); src/a.ts:4 breaks the spec (code-review)");
});

test("ci logs nothing when its note went through", () => {
  assert.equal(go({ step: "ci" }, { kind: "ok" }).log, undefined);
  assert.equal(go({ step: "ci" }, { kind: "note-failed", error: "gh failed" }).log, "ci: the defect note failed: gh failed");
});

// The backlog's dead ends of the old blueprint.

test("dead end: a pushed sha missing from origin/main is stuck", () => {
  const d = go({ step: "ship" }, { kind: "pushed", sha: "abc1234", onOrigin: false });
  assert.match(why(d)!.text, /abc1234.*origin\/main/);
});

test("dead end: a red baseline whose defect filing failed is stuck", () => {
  const d = go({ step: "baseline" }, { kind: "red", cause: "x", filed: false });
  assert.equal(why(d)?.kind, "red-baseline");
});

test("dead end: a failed CI note is logged, and the run continues to pick", () => {
  const d = go({ step: "ci" }, { kind: "note-failed", error: "gh failed" });
  assert.deepEqual(d.at, { step: "pick" });
  assert.match(d.log!, /gh failed/);
});
