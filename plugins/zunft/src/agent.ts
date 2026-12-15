// The Agent port: each agent step's request and report. The fake agent in the tests and the SDK adapter (item 2)
// both implement it, so the tests run on the shapes the real reports take.
import type { Item } from "./queue.ts";

export type Severity = "Critical" | "Important" | "Minor";

export type Finding = {
  reviewer: string;
  severity: Severity;
  tag: "fix" | "follow-up";
  file: string;
  line: number;
  summary: string;
};

export type Suite = { passed: number; total: number };

export type BaselineReport = { status: "ready" } | { status: "red-baseline"; cause: string };

export type RoundReport =
  | { status: "pass"; cause: string; suite: Suite }
  | { status: "fail"; cause: string; suite: Suite }
  | { status: "needs-approval"; cause: string; suite: Suite };

export type ReviewReport = { status: "done"; findings: Finding[] } | { status: "reviewer failed"; reason: string };

export type BeschauReport = { inScope: boolean; reason: string };

export type ShipReport = { commitSubject: string; commitBody: string; capability: string | null; learned: string };

export type RulingReport =
  | { rule: true; ruling: string; openFindings: string[]; followUps: string[] }
  | { rule: false; why: string };

/** What every builder call is told: the item and the worktree it works in. */
export type Job = { item: Item; worktree: string };

export type Agent = {
  /** Whether each reviewer skill can run here; sync closes without one. */
  reviewersInstalled(reviewers: string[]): Promise<boolean>;
  baseline(job: Job): Promise<BaselineReport>;
  /** One build round. A fix round carries the findings to answer; a vetoed round the Beschau's reason. */
  round(job: Job & { fixRound: 0 | 1 | 2; findings: Finding[]; veto: string | null }): Promise<RoundReport>;
  /** Reviews `from..HEAD` in the worktree. */
  review(job: Job & { reviewer: string; from: string }): Promise<ReviewReport>;
  beschau(job: Job & { from: string }): Promise<BeschauReport>;
  ship(job: Job): Promise<ShipReport>;
  rule(job: { item: Item; why: string; findings: Finding[] }): Promise<RulingReport>;
};
