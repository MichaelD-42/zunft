// The Agent port: each agent step's request and report. The fake agent in the tests and the SDK adapter both
// implement it, so the tests run on the shapes the real reports take.
import type { Config } from "./config.ts";
import type { Item } from "./queue.ts";

/** `fix` goes back to the builder; the ship files an `old-bug`, from before the change, and a `cosmetic` remark. */
export type Tag = "fix" | "old-bug" | "cosmetic";

export type Finding = {
  reviewer: string;
  tag: Tag;
  file: string;
  line: number;
  summary: string;
};

export type RoundReport = { status: "pass" | "fail" | "needs-approval"; cause: string };

export type ReviewReport = { status: "done"; findings: Finding[] } | { status: "reviewer failed"; reason: string };

/** The reviewer a fix check reports as. */
export const FIX_CHECK = "fix-check";

export type ShipReport = { commitSubject: string; commitBody: string; learned: string };

/** The builder's session id, written as soon as a session starts; `save` puts it in state at once. */
export type Watch = { sessionId: string | null; save(): Promise<void> };

/** What every agent call is told: the item, the worktree it works in, the config read at the start, and the watch. */
export type Job = { item: Item; worktree: string; config: Config; watch: Watch };

export type Agent = {
  /** Those of the skills that no session here has; the run stops when there is one. */
  missingSkills(skills: string[]): Promise<string[]>;
  /** One build: the open review findings to answer, and why the last build did not count, when there are any. */
  round(job: Job & { findings: Finding[]; rejected: string | null }): Promise<RoundReport>;
  /** Reviews `from..HEAD` in the worktree. */
  review(job: Job & { reviewer: string; from: string }): Promise<ReviewReport>;
  /** Reads only `from..HEAD`, what the build changed to answer `findings`. */
  check(job: Job & { findings: Finding[]; from: string }): Promise<ReviewReport>;
  ship(job: Job): Promise<ShipReport>;
};
