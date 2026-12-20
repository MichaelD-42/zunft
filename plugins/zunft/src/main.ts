// The loop: start an item (or resume the one a state file names), then take it through build, review, ship or stuck,
// routed by route.ts, with its state written before every step. Only this program runs git; agents build, review and
// write the ship commit's message through the Agent port.
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FIX_CHECK, type Agent, type Job, type ReviewReport, type ShipReport, type Watch } from "./agent.ts";
import { addJournal } from "./brain.ts";
import { parseConfig, type Config } from "./config.ts";
import { GitError, sh, type Git } from "./git.ts";
import { BUILDER_SKILLS } from "./prompts.ts";
import { parseItem, type Item, type ParseError } from "./queue.ts";
import { fresh, next, type At, type Decision, type History, type Outcomes, type Reviews, type Step } from "./route.ts";
import { findSecret, mask } from "./secrets.ts";
import { record, type CiRun, type Line } from "./steps.ts";
import { Paused, pausedBy, readUsage } from "./usage.ts";
import { acquireLock, parseState, readState, releaseLock, writeState } from "./state.ts";
import type { Tracker } from "./tracker.ts";

/**
 * `tracker` makes the tracker that origin/main's config names; `today` gives the date for journal lines, `YYYY-MM-DD`;
 * `now` the clock in milliseconds for the usage check; `say` gets one line per step and each closing line.
 */
export type Deps = {
  agent: Agent;
  git: Git;
  tracker: (config: Config) => Tracker;
  repo: string;
  today: () => string;
  now?: () => number;
  say?: (line: string) => void;
};
export type Target = { item: string } | { auto: true };

const PUSH_ATTEMPTS = 3;

/** The run could not start: a held lock, a config missing or invalid, or a missing skill. Nothing is wrong with an item. */
export class NotStarted extends Error {}

/**
 * Runs one item, or with `auto` every ready item until the queue is empty. An item an earlier run left in state is
 * finished first, then the one asked for. Returns the last closing line; a red baseline throws,
 * and so does a run that could not start.
 */
export async function main(deps: Deps, target: Target): Promise<string> {
  const dir = join(deps.repo, ".zunft", "state");
  await deps.git.exclude(deps.repo, ".zunft/state/");
  const held = await acquireLock(dir);
  if (held) throw new NotStarted(`locked: pid ${held.held} holds .zunft/state/lock`);
  try {
    // An older zunft kept the usage record in `usage.json`, now the state of an item named "usage".
    const old = await readState(dir, "usage");
    if (old && "error" in old) await rm(join(dir, "usage.json"));
    for (let first = true; ; first = false) {
      const { closing, ran } = await runOnce(deps, dir, target, first);
      deps.say?.(closing);
      if (ran === null || ("item" in target && ran === target.item)) return closing;
    }
  } finally {
    await releaseLock(dir);
  }
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** Agents' and tools' text as the trackers, the journal and the closing line may hold it: one line, no credential. */
const clean = (s: string) => mask(oneLine(s));
/** The end of a command's output, where the error is. Masked before the cut, which could leave half a credential. */
const tail = (s: string) => clean(s).slice(-300);

/** One item's run: the config read at the start, the item (null once main no longer has it), its history and the step's CI runs. */
type Run = Omit<Deps, "tracker"> & { tracker: Tracker; dir: string; config: Config; item: Item | ParseError | null; h: History; watch: Watch; ci?: CiRun[] };

const queuePath = (name: string) => `.brain/queue/${name}.md`;
const worktree = (r: Run) => join(r.dir, "worktrees", r.h.name);
const branch = (r: Run) => `factory/${r.h.name}`;
const loaded = (r: Run) => (r.item && "title" in r.item ? r.item : null);
// resume sends an item whose queue file is gone or malformed to stuck, so only whole items get here.
const job = (r: Run): Job => ({ item: r.item as Item, worktree: worktree(r), config: r.config, watch: r.watch });
const factoryLine = (h: History, tail: string) => `${h.rounds} builds, ${tail}`;

const saveState = (r: Run, at: At) => writeState(r.dir, { name: r.h.name, at, worktree: worktree(r), sessionId: r.watch.sessionId, history: r.h });

/**
 * The first failing CI command and its output's tail, or null when every one passes. It runs on a clean worktree and
 * leaves it clean: a file CI wrote is nobody's work.
 */
async function runCi(r: Run): Promise<string | null> {
  let failed: string | null = null;
  r.ci = [];
  for (const command of r.config.ci) {
    const result = await sh(worktree(r), command);
    // Less than `sh` keeps, whose cut may have left half a credential at the front.
    r.ci.push({ command, ok: result.ok, output: mask(result.output).slice(-1500) });
    if (result.ok) continue;
    failed = `CI failed: ${command}: ${tail(result.output)}`;
    break;
  }
  await r.git.discard(worktree(r));
  return failed;
}

/** Commits what `fn` changes on origin/main as the stuck note and pushes it, starting over from a fresh main when main moved. */
async function noteStuck(r: Run, fn: (d: string) => Promise<void>): Promise<void> {
  const message = `chore: stuck ${r.h.name}`; // the form common commit-message hooks accept
  for (let attempt = 1; ; attempt++) {
    const refused = await withMain(r, async (d) => {
      await fn(d);
      await r.git.addAll(d);
      const diff = await r.git.stagedDiff(d);
      if (!diff) return null;
      if (findSecret(diff)) throw new Error(`${message}: the staged diff holds a credential; commit refused`);
      await r.git.commit(d, message, "");
      return r.git.push(d);
    });
    if (refused === null) return;
    if (attempt === PUSH_ATTEMPTS) throw new Error(`${message}: push rejected ${attempt} times: ${refused}`);
  }
}

const log = (r: Run, line: Omit<Line, "at">) => record(r.dir, r.h.name, { at: new Date((r.now ?? Date.now)()).toISOString(), ...line });

async function checkUsage(r: Run): Promise<void> {
  const paused = pausedBy(await readUsage(r.dir), r.config.usageThreshold, (r.now ?? Date.now)());
  if (paused) throw new Paused(paused);
}

/** Why an item in flight cannot go on: its queue file on main was removed or broken meanwhile. Null for a whole item. */
function unusable(item: Run["item"]): string | null {
  if (item === null) return "its queue file is gone from origin/main";
  return "error" in item ? `its queue file on origin/main no longer parses: ${item.error}` : null;
}

/** The item a state file names, at its step; or null when no item is in flight. */
async function resume(r: Run): Promise<At | null> {
  // One item is in flight at a time, so at most one state file; the lock made the folder.
  const name = (await readdir(r.dir)).find((f) => f.endsWith(".json"))?.slice(0, -5);
  if (!name) return null;
  const saved = parseState(String(await readFile(join(r.dir, `${name}.json`))));
  if ("error" in saved) throw new Error(`.zunft/state/${name}.json: ${saved.error}`);
  const text = await r.git.show(r.repo, queuePath(name));
  r.item = text === null ? null : parseItem(name, text);
  r.h = saved.history;
  r.watch.sessionId = saved.sessionId;
  const { step } = saved.at;
  const gone = unusable(r.item);
  // Ship checks for itself, as its commit may be on main already, without the queue file.
  if (gone !== null && (step === "build" || step === "review")) return { step: "stuck", why: { kind: "no-item", step, text: gone } };
  return saved.at;
}

/**
 * The item's worktree: the one an earlier run left, as it left it, or a new one on `factory/<name>`. A folder without its
 * `.git` is what a killed removal leaves, and one without an index what a killed `git worktree add` does: they go first.
 * A stale worktree elsewhere is removed.
 */
async function openWorktree(r: Run): Promise<void> {
  if (existsSync(join(worktree(r), ".git")) && (await r.git.hasIndex(worktree(r)))) return;
  await r.git.dropWorktree(r.repo, worktree(r));
  const holder = await r.git.worktreeHolding(r.repo, branch(r));
  if (holder && !(await r.git.removeWorktree(r.repo, holder))) throw new Error(`${r.h.name}: stale worktree ${holder} refuses removal`);
  await r.git.addWorktree(r.repo, worktree(r), branch(r));
}

/** Picks the next item and opens its worktree; a feature item's baseline must be green. Null when nothing is ready. */
async function start(r: Run, target: Target): Promise<At | { closing: string } | null> {
  await checkUsage(r);
  const ready = await withMain(r, (d) => r.tracker.listReady(d));
  const wanted = "item" in target ? ready.filter((i) => i.name === target.item) : ready;
  if (!wanted.length) return null;
  const item = wanted[0];
  r.item = item;
  r.h = fresh(item.name);
  if ("error" in item) {
    const why = clean(`malformed: ${item.error}`);
    await noteStuck(r, (d) => r.tracker.markStuck(d, item, why));
    const closing = `${item.name} stuck: ${why}`;
    await log(r, { step: null, next: null, item, closing });
    return { closing };
  }
  await openWorktree(r);
  const wt = worktree(r);
  const baseline = join(r.dir, `${item.name}.baseline`);
  if (existsSync(baseline)) await r.git.discard(wt); // what a killed baseline's CI left is no earlier work
  // A requeued item carries on from its earlier work, committed or not, which may be what is red.
  const untouched = !(await r.git.uncommitted(wt)) && (await r.git.isAncestor(wt, "HEAD", "origin/main"));
  // A kept worktree may be behind: judge main as it is now.
  if (untouched) await r.git.run(wt, "merge", "-q", "--ff-only", "origin/main");
  // A defect item is built on a red suite: the red suite is the defect.
  let red: string | null = null;
  if (untouched && item.kind !== "defect") {
    // Stryker disable next-line StringLiteral: only whether the file exists counts
    await writeFile(baseline, "");
    red = await runCi(r);
  }
  await rm(baseline, { force: true });
  if (red) {
    await close(r, false);
    throw new Error(`red baseline: ${red}`);
  }
  await log(r, { step: null, next: "build", item });
  return { step: "build", rejected: null };
}

/** Runs `fn` in a fresh detached checkout of origin/main, removed afterwards. The lock allows one run, so one fixed folder; no item can have its name, which starts with a dot. */
async function withMain<T>(r: Run, fn: (d: string) => Promise<T>): Promise<T> {
  await r.git.fetch(r.repo);
  const d = join(r.dir, "worktrees", ".main");
  await r.git.dropWorktree(r.repo, d); // a killed run left it
  await r.git.addDetached(r.repo, d);
  try {
    return await fn(d);
  } finally {
    await r.git.dropWorktree(r.repo, d);
  }
}

const route = <S extends Step>(r: Run, at: At & { step: S }, outcome: Outcomes[S]) => next(at, outcome, r.h, r.config);

async function build(r: Run, at: At & { step: "build" }): Promise<Decision> {
  await checkUsage(r);
  const report = await r.agent.round({ ...job(r), findings: r.h.open, rejected: at.rejected });
  // A build that does not pass is not checked: it goes back to the builder either way.
  if (report.status !== "pass") return route(r, at, { report, ci: null });
  return route(r, at, { report, ci: (await unseen(r)) ?? (await runCi(r)) });
}

/** The reviewers read the branch's commits only, so work outside them would be lost or ship unread. Null when there is none. */
async function unseen(r: Run): Promise<string | null> {
  const left = oneLine(await r.git.uncommitted(worktree(r)));
  if (left) return `uncommitted work, commit or remove it: ${left.slice(0, 300)}`;
  if ((await r.git.run(worktree(r), "branch", "--show-current")) === branch(r)) return null;
  return `the worktree is not on ${branch(r)}: put your commits on that branch and check it out`;
}

/**
 * The first review has every configured reviewer read the whole branch; a later one is a fix check of what changed
 * since the last. Each runs once more when its report is missing or off its schema; a second failure stands.
 */
async function review(r: Run, at: At & { step: "review" }): Promise<Decision> {
  await checkout(r, branch(r)); // a review killed halfway may have moved the worktree
  const commit = await r.git.head(worktree(r));
  const last = r.h.reviewed.at(-1);
  const from = last ?? (await r.git.run(worktree(r), "merge-base", "origin/main", commit));
  const once = (reviewer: string): Promise<ReviewReport> =>
    last ? r.agent.check({ ...job(r), findings: r.h.open, from }) : r.agent.review({ ...job(r), reviewer, from });
  // Settled, so that no reviewer still runs when one's usage pause ends the run and frees the lock.
  const settled = await Promise.allSettled(
    (last ? [FIX_CHECK] : r.config.reviewers).map(async (reviewer) => {
      const first = await once(reviewer);
      return { reviewer, report: first.status === "done" ? first : await once(reviewer) };
    }),
  );
  await checkout(r, "-B", branch(r), commit); // whatever a reviewer left, committed or checked out, is not the builder's
  const reports: Reviews = settled.map((s) => {
    if (s.status === "rejected") throw s.reason;
    return s.value;
  });
  return route(r, at, { reports, commit });
}

async function ship(r: Run, at: At & { step: "ship" }): Promise<Decision> {
  return route(r, at, await shipped(r, at.commit));
}

/** Ships `reviewed` as one commit on origin/main, retrying when main moved; a failure leaves the builder's commits as they were. */
async function shipped(r: Run, reviewed: string): Promise<Outcomes["ship"]> {
  const wt = worktree(r);
  await r.git.fetch(r.repo);
  const dequeued = (await r.git.show(r.repo, queuePath(r.h.name))) === null;
  // No branch: the close had begun, which it does only after the tracker heard of the ship. The worktree may be half gone.
  if (dequeued && !(await r.git.hasBranch(r.repo, branch(r)))) {
    const sha = await shipCommit(r);
    if (sha || !existsSync(join(wt, ".git"))) {
      await r.git.dropWorktree(r.repo, wt);
      // Stryker disable next-line StringLiteral: routing tells a pushed ship apart by elimination
      return sha ? { kind: "pushed", sha, onOrigin: true } : { kind: "closed" };
    }
  }
  await openWorktree(r);
  // Already pushed before a crash: main holds the commit and no longer the queue file. A ship cut off earlier also has
  // main checked out, but with the squash staged or its rebase unfinished.
  const onOrigin = dequeued && (await r.git.isAncestor(wt, "HEAD", "origin/main"));
  if (onOrigin && !(await r.git.uncommitted(wt)) && !(await r.git.rebasing(wt))) {
    // The crash may have cut off the tracker's update: give it again, from the queue file as the item's branch found it
    // at pick, which holds it whatever main or the builder did with it since.
    const sha = await r.git.head(wt);
    // Stryker disable next-line StringLiteral: routing tells a failed ship apart by elimination
    if (!(await r.git.hasBranch(r.repo, branch(r)))) return { kind: "pushed", sha, onOrigin: true };
    const picked = await r.git.run(wt, "merge-base", "origin/main", branch(r));
    // A builder that merged a main without the queue file leaves none at the merge-base: nothing to tell.
    const text = await r.git.run(wt, "show", `${picked}:${queuePath(r.h.name)}`).catch(() => null);
    const it = text === null ? null : parseItem(r.h.name, text);
    // Stryker disable next-line StringLiteral: this queue file parsed at pick, from the same commit
    if (it && !("error" in it)) await r.tracker.markShipped(wt, it, sha);
    await checkout(r, "--detach"); // as after a ship: a worktree reopened on the branch would keep close from deleting it
    // Stryker disable next-line StringLiteral: routing tells a failed ship apart by elimination
    return { kind: "pushed", sha, onOrigin: true };
  }
  const it = loaded(r);
  if (!it) return failed(r, String(unusable(r.item)));
  const report = await r.agent.ship(job(r));
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    const failure = await squash(r, it, report, reviewed);
    if (failure !== null) return failed(r, failure);
    const refused = await r.git.push(wt);
    // A push can land and still report an error, when the connection drops: origin/main decides.
    const outcome = await landed(r, it);
    if (!outcome.onOrigin) await checkout(r, branch(r)); // as after any failed ship
    if (refused === null || outcome.onOrigin) return outcome;
  }
  return failed(r, `push rejected ${PUSH_ATTEMPTS} times`);
}

/** The commit on origin/main that shipped the item: the one that deleted its queue file, the last to touch it, if it also wrote the item's journal line, unlike a person's. */
async function shipCommit(r: Run): Promise<string | null> {
  const sha = await r.git.run(r.repo, "log", "-1", "--format=%H", "origin/main", "--", queuePath(r.h.name));
  const journal = sha && (await r.git.run(r.repo, "show", "--no-color", "--no-ext-diff", "--format=", sha, "--", ".brain/journal"));
  return journal.split("\n").includes(`+factory: ${factoryLine(r.h, "shipped")}`) ? sha : null;
}

/** A failed ship, its worktree clean and back on its branch, so stuck can remove it and a requeue can open it. */
async function failed(r: Run, reason: string): Promise<Outcomes["ship"]> {
  await checkout(r, branch(r));
  return { kind: "failed", reason };
}

/** Checks `ref` out clean, a commit on a detached HEAD, whatever a reviewer or a killed or failed ship left: a rebase in progress, staged or half-written files. */
async function checkout(r: Run, ...ref: string[]): Promise<void> {
  const wt = worktree(r);
  // First, as it can fail, when the user has the branch checked out: what a cut-off ship left must still show then.
  await r.git.run(wt, "checkout", "-q", "-f", ...ref);
  await r.git.run(wt, "rebase", "--quit").catch(() => undefined); // an error when none is in progress
  await r.git.discard(wt);
}

/** What the ship files: each old bug as a defect of its own, without its line number, which goes stale, and all the rest as one ticket. */
function tickets({ name, toFile }: History): string[] {
  const bugs = toFile.filter((f) => f.tag === "old-bug").map((f) => `Defect: ${f.summary} (${f.file}, found by ${f.reviewer} in ${name})`);
  const rest = [...new Set(toFile.filter((f) => f.tag === "cosmetic").map((f) => `${f.summary} (${f.file})`))]; // one remark on two lines is one
  return rest.length ? [...bugs, `Left over from ${name}: ${rest.join("; ")}`] : bugs;
}

/**
 * One attempt: the reviewed commits squashed onto a fresh origin/main with the journal line. Null when ready to push.
 * It works on a detached HEAD: the branch keeps the builder's commits through a crash or a failure.
 */
async function squash(r: Run, it: Item, report: ShipReport, reviewed: string): Promise<string | null> {
  const wt = worktree(r);
  await r.git.fetch(r.repo);
  // Read once: a fetch in the user's checkout moves origin/main, and a squash onto another commit than the rebase's would revert what lies between.
  const onto = await r.git.head(wt, "origin/main");
  await checkout(r, reviewed);
  if (!(await r.git.rebase(wt, onto))) return "rebase onto origin/main conflicts";
  await r.git.resetSoft(wt, onto);
  await rm(join(wt, queuePath(it.name)), { force: true });
  await addJournal(wt, r.today(), it.title, report.learned, factoryLine(r.h, "shipped"));
  for (const ticket of tickets(r.h)) await r.tracker.fileTicket(wt, clean(ticket));
  await r.git.addAll(wt);
  if (findSecret(await r.git.stagedDiff(wt))) return "the staged diff holds a credential; commit refused";
  try {
    await r.git.commit(wt, report.commitSubject, report.commitBody);
  } catch (e) {
    // An empty subject, or a hook of the repo's: the same on every run.
    if (e instanceof GitError) return `commit refused: ${tail(e.message)}`;
    throw e;
  }
  return runCi(r);
}

async function landed(r: Run, it: Item) {
  const wt = worktree(r);
  const sha = await r.git.head(wt);
  await r.git.fetch(r.repo);
  const onOrigin = await r.git.isAncestor(wt, sha, "origin/main");
  if (onOrigin) await r.tracker.markShipped(wt, it, sha);
  // Stryker disable next-line StringLiteral: routing tells a failed ship apart by elimination
  return { kind: "pushed" as const, sha, onOrigin };
}

/**
 * Removes the item's worktree unless that loses work: git refuses one with uncommitted files, and one whose commits are
 * on neither the item's branch nor main stays too. True when it stays for such commits.
 */
async function removeWorktree(r: Run): Promise<boolean> {
  const on = (ref: string) => r.git.isAncestor(worktree(r), "HEAD", ref);
  const strays = existsSync(join(worktree(r), ".git")) && !(await on(branch(r))) && !(await on("origin/main"));
  if (!strays) await r.git.removeWorktree(r.repo, worktree(r));
  return strays;
}

async function stuck(r: Run, at: At & { step: "stuck" }): Promise<Decision> {
  const strays = await removeWorktree(r); // the branch stays
  const { item } = r;
  const kept = strays ? `; commits off the branch are in .zunft/state/worktrees/${r.h.name}` : "";
  const why = { ...at.why, text: clean(at.why.text) + kept };
  // Gone from main: the note's own push removed the queue file before a crash, or someone did. No second note.
  if (item !== null) {
    await noteStuck(r, async (d) => {
      const title = clean(loaded(r)?.title ?? r.h.name);
      await r.tracker.markStuck(d, "title" in item ? { ...item, title } : item, why.text);
      await addJournal(d, r.today(), title, `${r.h.name} stuck at ${why.step}: ${why.text}`, factoryLine(r.h, `stuck at ${why.step}`));
    });
  }
  return route(r, { ...at, why }, {});
}

/**
 * Removes the worktree and the state file; the branch too when it shipped, or holds nothing beyond main. A shipped
 * worktree is detached on the ship commit, so its branch goes first: a crash before the worktree's removal replays the
 * ship, which finds the commit on main. A worktree that holds work stays with its branch, for a requeue to carry on from.
 */
async function close(r: Run, shipped: boolean): Promise<void> {
  const b = branch(r);
  if (shipped && (await r.git.hasBranch(r.repo, b))) await r.git.deleteBranch(r.repo, b);
  await removeWorktree(r);
  // False for a branch that is gone.
  if (!existsSync(worktree(r)) && (await r.git.isAncestor(r.repo, b, "origin/main"))) await r.git.deleteBranch(r.repo, b);
  await rm(join(r.dir, `${r.h.name}.json`), { force: true });
}

type StepFn<S extends Step> = (r: Run, at: At & { step: S }) => Promise<Decision>;
const steps: { [S in Step]: StepFn<S> } = { build, review, ship, stuck };

function step<S extends Step>(r: Run, at: At & { step: S }): Promise<Decision> {
  const run: StepFn<S> = steps[at.step];
  return run(r, at);
}

/** One item, or none when the queue is empty; the run's `first` also checks the skills. */
async function runOnce(deps: Deps, dir: string, target: Target, first: boolean): Promise<{ closing: string; ran: string | null }> {
  await deps.git.fetch(deps.repo);
  const text = await deps.git.show(deps.repo, ".zunft/config.json");
  const config = text === null ? { error: "no .zunft/config.json on origin/main" } : parseConfig(text);
  if ("error" in config) throw new NotStarted(config.error);
  const watch: Watch = { sessionId: null, save: () => saveState(r, r.at) };
  // Stryker disable next-line StringLiteral,ObjectLiteral: placeholders; resume or start sets h and the loop sets at before anything reads them
  const r: Run & { at: At } = { ...deps, tracker: deps.tracker(config), dir, config, item: null, h: fresh(""), watch, at: { step: "build", rejected: null } };
  const missing = first ? await deps.agent.missingSkills([...config.reviewers, ...BUILDER_SKILLS]) : [];
  if (missing.length) throw new NotStarted(`skills missing: ${missing.join(", ")}; run /zunft:setup`);

  const resumed = await resume(r);
  const begun = resumed ?? (await start(r, target));
  if (begun === null) return { closing: "queue empty", ran: null };
  if ("closing" in begun) return { closing: begun.closing, ran: r.h.name };
  if (resumed && resumed.step !== "ship") await openWorktree(r); // ship may find it already closed

  let at: At | null = begun;
  let last: Step = at.step;
  while (at) {
    r.at = at;
    await saveState(r, at);
    r.ci = undefined;
    const d: Decision = await step(r, at);
    r.h = d.history;
    const rejected = (d.at?.step === "build" && d.at.rejected) || undefined;
    await log(r, { step: at.step, next: d.at?.step ?? null, ci: r.ci, rejected, closing: r.h.closing ?? undefined });
    deps.say?.(`${r.h.name} ${at.step} -> ${d.at?.step ?? "end"}`);
    last = at.step;
    at = d.at;
  }
  await close(r, last === "ship");
  return { closing: String(r.h.closing), ran: r.h.name };
}
