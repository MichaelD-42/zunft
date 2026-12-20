import type { Finding, ReviewReport, RoundReport } from "./agent.ts";
import type { Config } from "./config.ts";

export const STEPS = ["build", "review", "ship", "stuck"] as const;
export type Step = (typeof STEPS)[number];

/** Every transition the loop can take; a test holds `next()` to it. Ship and stuck also end the item. */
export const EDGES: readonly (readonly [Step, Step])[] = [
  ["build", "build"],
  ["build", "review"],
  ["build", "stuck"],
  ["review", "build"],
  ["review", "ship"],
  ["review", "stuck"],
  ["ship", "stuck"],
];

/** Where the loop is. A build carries why the last one did not count; ship the reviewed commit; stuck why it is stuck. */
export type At = { step: "build"; rejected: string | null } | { step: "review" } | { step: "ship"; commit: string } | { step: "stuck"; why: Why };

export type WhyKind = "needs-approval" | "cap" | "reviewer-failed" | "ship-failed" | "no-item";
/** Why an item went to stuck, and from which step. */
export type Why = { kind: WhyKind; step: Step; text: string };

/**
 * The item's history: builds so far, the fix findings the next build answers, the other findings, which the ship files,
 * and the commit each review read. The first review reads the whole branch, a later one only what changed since the last.
 */
export type History = { name: string; rounds: number; open: Finding[]; toFile: Finding[]; reviewed: string[]; closing: string | null };

/** One full review and two fix checks; a fix finding in the last sends the item to stuck. */
const MAX_REVIEWS = 3;

/** `ci`: what the program's own check found: uncommitted work, or the first failing CI command with its output's tail. Null when none. */
export type Build = { report: RoundReport; ci: string | null };
/** One report per reviewer; a reviewer still failed after its retry inside the step. */
export type Reviews = { reviewer: string; report: ReviewReport }[];

export type Outcomes = {
  build: Build;
  /** `commit`: HEAD when the reviewers started. */
  review: { reports: Reviews; commit: string };
  ship: { kind: "pushed"; sha: string; onOrigin: boolean } | { kind: "closed" } | { kind: "failed"; reason: string };
  stuck: Record<string, never>;
};

/** The next step (null: the item ends), and the updated history. */
export type Decision = { at: At | null; history: History };

export const fresh = (name: string): History => ({ name, rounds: 0, open: [], toFile: [], reviewed: [], closing: null });

const to = (at: At | null, history: History): Decision => ({ at, history });
const stuck = (h: History, kind: WhyKind, step: Step, text: string): Decision => to({ step: "stuck", why: { kind, step, text } }, h);
const end = (h: History, closing: string): Decision => to(null, { ...h, closing });

const same = (a: Finding, b: Finding) => a.file === b.file && a.line === b.line && a.summary === b.summary;
const cite = (fs: Finding[]) => fs.map((f) => `${f.file}:${f.line} ${f.summary} (${f.reviewer})`).join("; ");

type Route<S extends Step> = (at: At & { step: S }, o: Outcomes[S], h: History, c: Config) => Decision;

const routes: { [S in Step]: Route<S> } = {
  build: (_, o, h, c) => {
    const history = { ...h, rounds: h.rounds + 1 };
    const { status, cause } = o.report;
    if (status === "needs-approval") return stuck(history, "needs-approval", "build", cause);
    const rejected = o.ci ?? (status === "pass" ? null : `the builder reported ${status}: ${cause}`);
    if (rejected === null) return to({ step: "review" }, history);
    if (history.rounds >= c.maxRounds) return stuck(history, "cap", "build", `${history.rounds} builds and still not green: ${rejected}`);
    return to({ step: "build", rejected }, history);
  },
  review: (_, o, h, c) => {
    // Stryker disable next-line ArrayDeclaration: a seeded element has no tag, so both filters below drop it
    const findings: Finding[] = [];
    for (const { reviewer, report } of o.reports) {
      if (report.status !== "done") return stuck(h, "reviewer-failed", "review", `${reviewer} failed twice: ${report.reason}`);
      findings.push(...report.findings);
    }
    // Every review's: a later one need not repeat what an earlier one found.
    const toFile = [...h.toFile, ...findings.filter((f) => f.tag !== "fix")];
    const history = { ...h, toFile: toFile.filter((f, i) => toFile.findIndex((g) => same(f, g)) === i), reviewed: [...h.reviewed, o.commit] };
    const fixes = findings.filter((f) => f.tag === "fix");
    if (!fixes.length) return to({ step: "ship", commit: o.commit }, { ...history, open: [] });
    if (h.rounds >= c.maxRounds || history.reviewed.length >= MAX_REVIEWS) return stuck(history, "cap", "review", `${h.rounds} builds and review still finds: ${cite(fixes)}`);
    return to({ step: "build", rejected: null }, { ...history, open: fixes });
  },
  ship: (_, o, h) => {
    if (o.kind === "failed") return stuck(h, "ship-failed", "ship", o.reason);
    if (o.kind === "closed") return end(h, `${h.name} closed: its queue file and branch are gone, and no commit on origin/main shows its ship`);
    return o.onOrigin ? end(h, `${h.name} shipped at ${o.sha}`) : stuck(h, "ship-failed", "ship", `pushed ${o.sha} is missing from origin/main`);
  },
  stuck: (at, _, h) => end(h, `${h.name} stuck at ${at.why.step}: ${at.why.text}`),
};

/** The next step after `at` ended in `outcome`. Pure: every effect is the caller's. */
export function next<S extends Step>(at: At & { step: S }, outcome: Outcomes[S], history: History, config: Config): Decision {
  const route: Route<S> = routes[at.step];
  return route(at, outcome, history, config);
}
