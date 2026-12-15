import type { BeschauReport, Finding, ReviewReport, RoundReport } from "./agent.ts";
import type { Config } from "./config.ts";
import { placeFinding, type Written } from "./fixLines.ts";

export const STEPS = [
  "sync",
  "ci",
  "pick",
  "recovery",
  "baseline",
  "round",
  "beschau",
  "review",
  "fix",
  "fixCheck",
  "ship",
  "stuck",
  "close",
] as const;
export type Step = (typeof STEPS)[number];
export type FixRound = 1 | 2;

type Plain = Exclude<Step, "fix" | "fixCheck" | "beschau" | "stuck" | "close">;
/**
 * Where the loop is. A fix round, its Beschau and its check carry the round and `from`, the head the round started at:
 * they read only what it wrote. A Beschau of a plain round has round 0. Stuck carries why; close the step it came from.
 */
export type At =
  | { [S in Plain]: { step: S } }[Plain]
  | { step: "fix"; fixRound: FixRound; from: string }
  | { step: "fixCheck"; fixRound: FixRound; from: string }
  | { step: "beschau"; fixRound: 0 }
  | { step: "beschau"; fixRound: FixRound; from: string }
  | { step: "stuck"; why: Why }
  | { step: "close"; after: Step };

export type WhyKind =
  | "needs-approval"
  | "no-progress"
  | "findings"
  | "reviewer-failed"
  | "vetoes"
  | "stale-worktree"
  | "ship-failed"
  | "malformed"
  | "red-baseline";
/** Why an item went to stuck, and from which step. */
export type Why = { kind: WhyKind; step: Step; text: string };

/** The item's history as routing reads and updates it. */
export type History = {
  name: string;
  rounds: number;
  fixRounds: number;
  noProgress: number;
  lastPassed: number | null;
  reviewerFailures: Record<string, number>;
  vetoes: number;
  veto: string | null;
  findings: Finding[];
  open: Finding[];
  followUps: Finding[];
  closing: string | null;
};

export type Build = { report: RoundReport; ciGreen: boolean; denials: number };
export type Reviews = { reviewer: string; report: ReviewReport }[];

export type Outcomes = {
  sync: { kind: "ok" } | { kind: "no-config"; error: string } | { kind: "no-reviewer" };
  ci: { kind: "ok" } | { kind: "note-failed"; error: string };
  pick: { kind: "empty" } | { kind: "found" } | { kind: "malformed"; error: string };
  recovery: { kind: "ok" } | { kind: "stale-worktree"; path: string };
  /** `resume`: the resumed findings and the head they start from, when the item has a resume line and its branch was found. */
  baseline: { kind: "ready"; resume: { findings: Finding[]; head: string } | null } | { kind: "red"; cause: string; filed: boolean };
  round: Build;
  fix: Build;
  beschau: BeschauReport;
  /** `head`: the worktree's head after the pass, where a fix round would start. */
  review: { reports: Reviews; head: string };
  fixCheck: { reports: Reviews; written: Written; head: string };
  ship: { kind: "pushed"; sha: string; onOrigin: boolean } | { kind: "failed"; reason: string };
  stuck: { kind: "requeued" } | { kind: "noted" };
  close: Record<string, never>;
};

/** The next step (null: the run ends), the updated history, and a line for the run's log. */
export type Decision = { at: At | null; history: History; log?: string };

export function fresh(name: string): History {
  return {
    name,
    rounds: 0,
    fixRounds: 0,
    noProgress: 0,
    lastPassed: null,
    reviewerFailures: {},
    vetoes: 0,
    veto: null,
    findings: [],
    open: [],
    followUps: [],
    closing: null,
  };
}

/** The factory's own defect items (`000-`) are built on a red suite: the red suite is the defect. */
export const isDefectItem = (name: string) => name.startsWith("000-");

type Route<S extends Step> = (at: At & { step: S }, o: Outcomes[S], h: History, c: Config) => Decision;

const to = (at: At | null, history: History): Decision => ({ at, history });
const stuck = (h: History, kind: WhyKind, step: Step, text: string): Decision => to({ step: "stuck", why: { kind, step, text } }, h);
const close = (h: History, after: Step, closing: string): Decision => to({ step: "close", after }, { ...h, closing });

/** A round or fix report: it counts only as a green pass, and progress is passing more tests than the last counted one. */
type BuildAt = { step: "round" } | { step: "fix"; fixRound: FixRound; from: string };

const counts = (o: Build) => o.report.status !== "pass" || o.ciGreen;

/** The history after a round or fix: its count, and whether it made progress. */
function tally(at: BuildAt, o: Build, h: History): History {
  const counted = counts(o);
  const progress = counted && o.report.suite.passed > (h.lastPassed ?? -1);
  return {
    ...h,
    rounds: h.rounds + (at.step === "round" ? 1 : 0),
    noProgress: progress ? 0 : h.noProgress + 1,
    lastPassed: counted ? o.report.suite.passed : h.lastPassed,
  };
}

const beschauOf = (at: BuildAt): At => (at.step === "fix" ? { ...at, step: "beschau" } : { step: "beschau", fixRound: 0 });

function build(at: BuildAt, o: Build, h: History, c: Config): Decision {
  const { report } = o;
  const history = tally(at, o, h);
  if (report.status === "needs-approval") return stuck(history, "needs-approval", at.step, report.cause);
  if (report.status === "pass" && counts(o) && o.denials < c.denialsPerRound) return to(beschauOf(at), { ...history, veto: null });
  if (history.noProgress >= c.noProgressRounds)
    return stuck(history, "no-progress", at.step, `${history.noProgress} rounds in a row passed no more tests: ${report.cause}`);
  return to(at, history);
}

const isFix = (f: Finding) => f.tag === "fix" && f.severity !== "Minor";
const isFollowUp = (f: Finding) => f.tag === "follow-up" && f.severity !== "Minor";
const same = (a: Finding, b: Finding) => a.file === b.file && a.line === b.line && a.summary === b.summary;
const cite = (fs: Finding[]) => fs.map((f) => `${f.file}:${f.line} ${f.summary} (${f.reviewer})`).join("; ");

/** A review pass's reports: a failed reviewer reruns the pass, and fails the item at the cap. */
function reviewed(
  at: At & { step: "review" | "fixCheck" },
  reports: Reviews,
  h: History,
  c: Config,
): { failed: Decision } | { history: History; fixes: Finding[] } {
  const reviewerFailures = { ...h.reviewerFailures };
  let failure: string | null = null;
  // Stryker disable next-line ArrayDeclaration: a string here has no tag, so neither the fix nor the follow-up filter keeps it
  const findings: Finding[] = [];
  for (const { reviewer, report } of reports)
    if (report.status === "done") findings.push(...report.findings);
    else {
      reviewerFailures[reviewer] = (reviewerFailures[reviewer] ?? 0) + 1;
      if (reviewerFailures[reviewer] >= c.reviewerFailures) return { failed: stuck(h, "reviewer-failed", at.step, `${reviewer} failed ${reviewerFailures[reviewer]} times: ${report.reason}`) };
      failure = reviewer;
    }
  const history = { ...h, reviewerFailures };
  if (failure) return { failed: to(at, history) };
  const fixes = findings.filter(isFix);
  return { history: { ...history, followUps: [...h.followUps, ...findings.filter(isFollowUp)] }, fixes };
}

function fixRound(h: History, fixes: Finding[], round: FixRound, from: string): Decision {
  return to({ step: "fix", fixRound: round, from }, { ...h, open: fixes, findings: [...h.findings, ...fixes], fixRounds: round });
}

const routes: { [S in Step]: Route<S> } = {
  sync: (at, o, h) =>
    o.kind === "ok" ? to({ step: "ci" }, h) : close(h, at.step, o.kind === "no-reviewer" ? "no reviewer installed" : o.error),
  ci: (_, o, h) => ({ ...to({ step: "pick" }, h), log: o.kind === "ok" ? undefined : `ci: the defect note failed: ${o.error}` }),
  pick: (at, o, h) =>
    o.kind === "empty"
      ? close(h, at.step, "queue empty")
      : o.kind === "found"
        ? to({ step: "recovery" }, h)
        : stuck(h, "malformed", at.step, o.error),
  recovery: (at, o, h) =>
    o.kind === "ok" ? to({ step: "baseline" }, h) : stuck(h, "stale-worktree", at.step, `stale worktree ${o.path} refuses removal`),
  baseline: (at, o, h) => {
    if (o.kind === "ready") return o.resume ? fixRound(h, o.resume.findings, 1, o.resume.head) : to({ step: "round" }, h);
    if (isDefectItem(h.name)) return to({ step: "round" }, h);
    if (o.filed) return close(h, at.step, `red baseline: filed 000-red-suite: ${o.cause}`);
    return stuck(h, "red-baseline", at.step, `red baseline, and filing 000-red-suite failed: ${o.cause}`);
  },
  round: (at, o, h, c) => build(at, o, h, c),
  fix: (at, o, h, c) => build(at, o, h, c),
  beschau: (at, o, h, c) => {
    if (o.inScope) return to(at.fixRound ? { ...at, step: "fixCheck" } : { step: "review" }, h);
    const history = { ...h, vetoes: h.vetoes + 1, veto: o.reason };
    if (history.vetoes >= c.beschauVetoes) return stuck(history, "vetoes", at.step, o.reason);
    // A vetoed fix round reruns from the same head: it still answers for all it wrote.
    return to(at.fixRound ? { ...at, step: "fix" } : { step: "round" }, history);
  },
  review: (at, o, h, c) => {
    const r = reviewed(at, o.reports, h, c);
    if ("failed" in r) return r.failed;
    return r.fixes.length ? fixRound(r.history, r.fixes, 1, o.head) : to({ step: "ship" }, r.history);
  },
  fixCheck: (at, o, h, c) => {
    const r = reviewed(at, o.reports, h, c);
    if ("failed" in r) return r.failed;
    const repeated = r.fixes.filter((f) => h.findings.some((e) => same(e, f)));
    if (repeated.length) return stuck(r.history, "findings", at.step, `repeated fix findings: ${cite(repeated)}`);
    const outside = r.fixes.filter((f) => !placeFinding(`${f.file}:${f.line} ${f.summary}`, o.written));
    if (outside.length) return stuck(r.history, "findings", at.step, `fix findings outside the fix round's lines: ${cite(outside)}`);
    if (!r.fixes.length) return to({ step: "ship" }, r.history);
    if (at.fixRound < c.maxFixRounds) return fixRound(r.history, r.fixes, 2, o.head);
    return stuck(r.history, "findings", at.step, `fix check ${at.fixRound} still finds: ${cite(r.fixes)}`);
  },
  ship: (at, o, h) => {
    if (o.kind === "pushed")
      return o.onOrigin
        ? close(h, at.step, `${h.name} shipped at ${o.sha}`)
        : stuck(h, "ship-failed", at.step, `pushed ${o.sha} is missing from origin/main`);
    return stuck(h, "ship-failed", at.step, o.reason);
  },
  stuck: (at, o, h) =>
    close(h, at.step, o.kind === "requeued" ? `${h.name} requeued with a ruling` : `${h.name} stuck at ${at.why.step}: ${at.why.text}`),
  close: (_, __, h) => to(null, h),
};

/** The next step after `at` ended in `outcome`. Pure: every effect is the caller's. */
export function next<S extends Step>(at: At & { step: S }, outcome: Outcomes[S], history: History, config: Config): Decision {
  const route: Route<S> = routes[at.step];
  return route(at, outcome, history, config);
}

/** The Schaumeister rules once per item, only on review findings or no progress (decision 2026-12-13). */
export function rulingAllowed(why: Why, ruled: string | null): boolean {
  return ruled === null && (why.kind === "findings" || why.kind === "no-progress");
}
