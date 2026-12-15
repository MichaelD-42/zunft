// The loop: sync, ci, pick, then one item through its steps, routed by route.ts, with its state written after
// every step. Only this program runs git; agents build, review and judge through the Agent port.
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Agent, Finding, Job, ShipReport } from "./agent.ts";
import { addCapability, addJournal } from "./brain.ts";
import { DEFAULTS, parseConfig, type Config } from "./config.ts";
import { written } from "./fixLines.ts";
import { sh, type Git } from "./git.ts";
import { parseItem, type Item, type ParseError } from "./queue.ts";
import { fresh, isDefectItem, next, rulingAllowed, type At, type Decision, type History, type Outcomes, type Reviews, type Step, type Why } from "./route.ts";
import { findSecret } from "./secrets.ts";
import { acquireLock, parseState, releaseLock, writeState, type Requeue } from "./state.ts";
import type { Tracker } from "./tracker.ts";

/** `today` gives the date for journal and capabilities lines, `YYYY-MM-DD`. */
export type Deps = { agent: Agent; git: Git; tracker: Tracker; repo: string; today: () => string };
export type Target = { item: string } | { auto: true };

const RULER = "schaumeister";
const PUSH_ATTEMPTS = 3;

/**
 * Runs one item, or with `auto` every ready item until the queue is empty. An item an earlier run left in state is
 * finished first, then the one asked for. Returns the last closing line.
 */
export async function main(deps: Deps, target: Target): Promise<string> {
  const dir = join(deps.repo, ".zunft", "state");
  await deps.git.exclude(deps.repo, ".zunft/state/");
  const held = await acquireLock(dir);
  if (held) return `locked: pid ${held.held} holds .zunft/state/lock`;
  try {
    for (;;) {
      const { closing, ran } = await runOnce(deps, dir, target);
      if (ran === null || ("item" in target && ran === target.item)) return closing;
    }
  } finally {
    await releaseLock(dir);
  }
}

/** A resume line's finding, `<file>:<line> <summary>` where it has that shape, so a fix check can see it repeat. */
export function resumed(text: string): Finding {
  const m = /^(\S+):(\d+) (.*)/.exec(text);
  const [file, line, summary] = m ? [m[1], Number(m[2]), m[3]] : ["", 0, text];
  return { reviewer: "resume", severity: "Important", tag: "fix", file, line, summary };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** One pass of the loop: the config read at sync, the item in hand (null once main no longer has it) and its history. */
type Run = Deps & {
  dir: string;
  target: Target;
  config: Config;
  item: Item | ParseError | null;
  h: History;
  requeue: Requeue | null;
  sessionId: string | null;
  records: string[];
};

const queuePath = (name: string) => `.brain/queue/${name}.md`;
const worktree = (r: Run) => join(r.dir, "worktrees", r.h.name);
const branch = (r: Run) => `factory/${r.h.name}`;
const loaded = (r: Run) => (r.item && "title" in r.item ? r.item : null);
const job = (r: Run): Job => ({ item: need(r), worktree: worktree(r) });
const base = (r: Run) => r.git.run(worktree(r), "merge-base", "origin/main", "HEAD");
const factoryLine = (h: History, tail: string) => `${h.rounds} rounds, ${h.fixRounds} fix rounds, ${tail}`;
const route = <S extends Step>(r: Run, at: At & { step: S }, outcome: Outcomes[S]) => next(at, outcome, r.h, r.config);

function need(r: Run): Item {
  const it = loaded(r);
  if (it) return it;
  throw new Error(`${r.h.name}: the item is gone from origin/main or malformed`);
}

const saveState = (r: Run, at: At) =>
  writeState(r.dir, {
    name: r.h.name,
    at,
    worktree: worktree(r),
    sessionId: r.sessionId,
    records: r.records,
    history: r.h,
    requeue: r.requeue,
  });

async function runCi(r: Run, cwd: string): Promise<string | null> {
  for (const command of r.config.ci) {
    const result = await sh(cwd, command);
    if (!result.ok) return `CI failed: ${command}: ${oneLine(result.output).slice(-300)}`;
  }
  return null;
}

/** Runs `fn` in a fresh detached checkout of origin/main, removed afterwards. */
async function withMain<T>(r: Run, fn: (d: string) => Promise<T>): Promise<T> {
  await r.git.fetch(r.repo);
  const d = join(r.dir, `_main-${process.pid}`);
  await r.git.addDetached(r.repo, d);
  try {
    return await fn(d);
  } finally {
    await r.git.forceRemoveWorktree(r.repo, d);
  }
}

/** Commits what `fn` changes on origin/main and pushes it, starting over from a fresh main when main moved. */
async function onMain(r: Run, message: string, fn: (d: string) => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const pushed = await withMain(r, async (d) => {
      await fn(d);
      await r.git.addAll(d);
      const diff = await r.git.stagedDiff(d);
      if (!diff) return true;
      if (findSecret(diff)) throw new Error(`${message}: the staged diff holds a credential; commit refused`);
      await r.git.commit(d, message, "");
      return r.git.push(d);
    });
    if (pushed) return;
    if (attempt === PUSH_ATTEMPTS) throw new Error(`${message}: push rejected ${attempt} times`);
  }
}

async function sync(r: Run, at: At & { step: "sync" }): Promise<Decision> {
  await r.git.fetch(r.repo);
  const text = await r.git.show(r.repo, ".zunft/config.json");
  const parsed = text === null ? { error: "no .zunft/config.json" } : parseConfig(text);
  // Stryker disable next-line StringLiteral: routing tells no-config apart by elimination
  if ("error" in parsed) return route(r, at, { kind: "no-config", error: parsed.error });
  r.config = parsed;
  return route(r, at, (await r.agent.reviewersInstalled(r.config.reviewers)) ? { kind: "ok" } : { kind: "no-reviewer" });
}

/** A state file left by an earlier run: carry on with that item at its step. Otherwise on to pick. */
async function ci(r: Run, at: At & { step: "ci" }): Promise<Decision> {
  // Stryker disable next-line StringLiteral: the state dir's other entries, lock and worktrees/, sort after item names
  const name = (await readdir(r.dir)).find((f) => f.endsWith(".json"))?.slice(0, -5);
  // The red-CI check through `gh` comes with item 2.
  // Stryker disable next-line ObjectLiteral,StringLiteral: ci has one outcome until item 2
  if (!name) return route(r, at, { kind: "ok" });
  const saved = parseState(String(await readFile(join(r.dir, `${name}.json`))));
  if ("error" in saved) throw new Error(`.zunft/state/${name}.json: ${saved.error}`);
  const text = await r.git.show(r.repo, queuePath(name));
  r.item = text === null ? null : parseItem(name, text);
  r.requeue = saved.requeue;
  r.sessionId = saved.sessionId;
  r.records = saved.records;
  return { at: saved.at, history: saved.history };
}

async function pick(r: Run, at: At & { step: "pick" }): Promise<Decision> {
  const ready = await withMain(r, (d) => r.tracker.listReady(d));
  const { target } = r;
  const wanted = "item" in target ? ready.filter((i) => i.name === target.item) : ready;
  if (!wanted.length) return route(r, at, { kind: "empty" });
  const item = wanted[0];
  r.item = item;
  r.h = fresh(item.name);
  // Stryker disable next-line StringLiteral: routing tells malformed apart by elimination
  return route(r, at, "error" in item ? { kind: "malformed", error: item.error } : { kind: "found" });
}

async function recovery(r: Run, at: At & { step: "recovery" }): Promise<Decision> {
  const holder = await r.git.worktreeHolding(r.repo, branch(r));
  // Stryker disable next-line StringLiteral: routing tells a stale worktree apart by elimination
  if (holder && !(await r.git.removeWorktree(r.repo, holder))) return route(r, at, { kind: "stale-worktree", path: holder });
  await r.git.addWorktree(r.repo, worktree(r), branch(r));
  return route(r, at, { kind: "ok" });
}

async function baseline(r: Run, at: At & { step: "baseline" }): Promise<Decision> {
  const report = await r.agent.baseline(job(r));
  // A defect item is built on the red suite: it is the defect, so no 000-red-suite is filed for it.
  if (report.status === "red-baseline")
    // Stryker disable next-line StringLiteral: routing tells red apart by elimination
    return route(r, at, { kind: "red", cause: report.cause, filed: !isDefectItem(r.h.name) && (await fileRedSuite(r, report.cause)) });
  const wt = worktree(r);
  const { resume } = need(r);
  if (resume === null || !(await r.git.isAncestor(wt, resume.head, "HEAD"))) return route(r, at, { kind: "ready", resume: null });
  return route(r, at, { kind: "ready", resume: { findings: resume.findings.map(resumed), head: await r.git.head(wt) } });
}

/** Files the red suite as `000-red-suite`; true when main has it. */
function fileRedSuite(r: Run, cause: string): Promise<boolean> {
  const defect = { name: "000-red-suite", title: "The suite is red on main", doneWhen: "the suite passes on origin/main", cause };
  return onMain(r, "Defect 000-red-suite: the suite is red on main", (d) => r.tracker.fileDefect(d, defect)).then(
    () => true,
    // Stryker disable next-line ArrowFunction: undefined reads as not filed, like false
    () => false,
  );
}

async function build(r: Run, at: At & { step: "round" | "fix" }): Promise<Decision> {
  const fixRound = at.step === "fix" ? at.fixRound : 0;
  const report = await r.agent.round({ ...job(r), fixRound, findings: fixRound ? r.h.open : [], veto: r.h.veto });
  // Denials come from the Schaumeister's hooks, item 2.
  return next(at, { report, ciGreen: (await runCi(r, worktree(r))) === null, denials: 0 }, r.h, r.config);
}

async function beschau(r: Run, at: At & { step: "beschau" }): Promise<Decision> {
  const from = at.fixRound === 0 ? await base(r) : at.from;
  return route(r, at, await r.agent.beschau({ ...job(r), from }));
}

async function reviewAll(r: Run, reviewers: string[], from: string): Promise<Reviews> {
  const reports: Reviews = [];
  for (const reviewer of reviewers) reports.push({ reviewer, report: await r.agent.review({ ...job(r), reviewer, from }) });
  return reports;
}

async function review(r: Run, at: At & { step: "review" }): Promise<Decision> {
  const reports = await reviewAll(r, r.config.reviewers, await base(r));
  return route(r, at, { reports, head: await r.git.head(worktree(r)) });
}

async function fixCheck(r: Run, at: At & { step: "fixCheck" }): Promise<Decision> {
  // Only the reviewers whose fix findings the round answered; resumed findings name no reviewer, so all.
  const own = r.config.reviewers.filter((name) => r.h.open.some((f) => f.reviewer === name));
  const reports = await reviewAll(r, own.length ? own : r.config.reviewers, at.from);
  const wt = worktree(r);
  // Stryker disable next-line StringLiteral: git reads `<from>..` as `<from>..HEAD`
  return route(r, at, { reports, written: await written(wt, at.from, "HEAD"), head: await r.git.head(wt) });
}

async function ship(r: Run, at: At & { step: "ship" }): Promise<Decision> {
  return route(r, at, await shipped(r));
}

/** Ships the item as one commit on origin/main, retrying when main moved; a failure leaves the builder's commits as they were. */
async function shipped(r: Run): Promise<Outcomes["ship"]> {
  const wt = worktree(r);
  await r.git.fetch(r.repo);
  // Already pushed before a crash: main holds the commit and no longer the queue file.
  if ((await r.git.show(r.repo, queuePath(r.h.name))) === null && (await r.git.isAncestor(wt, "HEAD", "origin/main")))
    return { kind: "pushed", sha: await r.git.head(wt), onOrigin: true };
  const it = need(r);
  const report = await r.agent.ship(job(r));
  let reason = `push rejected ${PUSH_ATTEMPTS} times`;
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    const failure = await squash(r, it, report);
    if (failure === null && (await r.git.push(wt))) return landed(r, it);
    if (failure !== null) {
      reason = failure;
      break;
    }
  }
  await detach(r); // a clean worktree on the builder's commits, so stuck can remove it
  // Stryker disable next-line StringLiteral: routing tells a failed ship apart by elimination
  return { kind: "failed", reason };
}

/** The ship works on a detached HEAD: the branch keeps the builder's commits through a crash or a failure. */
const detach = (r: Run) => r.git.run(worktree(r), "checkout", "-q", "-f", "--detach", branch(r));

/** One attempt: the builder's commits squashed onto a fresh origin/main with the brain lines. Null when ready to push. */
async function squash(r: Run, it: Item, report: ShipReport): Promise<string | null> {
  const wt = worktree(r);
  await r.git.fetch(r.repo);
  await detach(r);
  if (!(await r.git.rebase(wt))) return "rebase onto origin/main conflicts";
  await r.git.resetSoft(wt);
  await rm(join(wt, queuePath(it.name)), { force: true });
  if (it.kind === "feature" && report.capability) await addCapability(wt, r.today(), report.capability);
  await addJournal(wt, r.today(), it.title, report.learned, factoryLine(r.h, `review ${r.h.fixRounds ? "fix check" : "first pass"}`));
  for (const f of r.h.followUps) await r.tracker.fileFollowUp(wt, it, f);
  await r.git.addAll(wt);
  if (findSecret(await r.git.stagedDiff(wt))) return "the staged diff holds a credential; commit refused";
  await r.git.commit(wt, report.commitSubject, report.commitBody);
  return runCi(r, wt);
}

async function landed(r: Run, it: Item): Promise<Outcomes["ship"]> {
  const wt = worktree(r);
  const sha = await r.git.head(wt);
  await r.git.fetch(r.repo);
  const onOrigin = await r.git.isAncestor(wt, sha, "origin/main");
  if (onOrigin) await r.tracker.markShipped(wt, it, sha);
  return { kind: "pushed", sha, onOrigin };
}

async function stuck(r: Run, at: At & { step: "stuck" }): Promise<Decision> {
  await r.git.removeWorktree(r.repo, worktree(r)); // the branch stays; a missing worktree is no error
  const requeue = r.requeue ?? (await askRuler(r, at.why));
  if (requeue) {
    const it = loaded(r);
    // Gone or broken on main only when a replay finds it taken over after the requeue's push: nothing left to replay.
    if (it) {
      r.requeue = requeue;
      await saveState(r, at); // before the push: a crash after it replays this requeue, not a stuck note
      await pushRequeue(r, at.why, requeue, it);
    }
    return route(r, at, { kind: "requeued" });
  }
  await note(r, at.why);
  // Stryker disable next-line ObjectLiteral,StringLiteral: routing tells noted from requeued by requeued alone
  return route(r, at, { kind: "noted" });
}

/** The Schaumeister's one ruling per item, as the queue file it requeues; null when it may not or does not rule. */
async function askRuler(r: Run, why: Why): Promise<Requeue | null> {
  const it = loaded(r);
  if (!it || !rulingAllowed(why, it.ruled)) return null;
  const answer = await r.agent.rule({ item: it, why: why.text, findings: r.h.open });
  if (!answer.rule) return null;
  const head = await r.git.head(r.repo, branch(r));
  // Each finding is one entry of the `; `-separated resume line: one line, and no `;` of its own.
  const open = answer.openFindings.map((f) => oneLine(f).replaceAll(";", ","));
  const resume = why.kind === "findings" && open.length ? `resume: ${head}; ${open.join("; ")}\n` : "";
  const header = [
    `# ${it.title}`,
    `kind: ${it.kind}`,
    `done when: ${it.doneWhen}`,
    `spec: ${it.spec}`,
    ...(it.plan ? [`plan: ${it.plan}`] : []),
    ...(it.source ? [`source: ${it.source}`] : []),
  ].join("\n");
  const text = `${header}\n${resume}ruled: ${RULER}\n\nSchaumeister ruling (${r.today()}): ${answer.ruling}\n\n${it.body}`;
  return { title: it.title, text, ruling: answer.ruling, followUps: answer.followUps };
}

function pushRequeue(r: Run, why: Why, q: Requeue, it: Item): Promise<void> {
  const { name } = r.h;
  return onMain(r, `Requeue ${name} with the Schaumeister's ruling`, async (d) => {
    await writeFile(join(d, queuePath(name)), q.text);
    for (const summary of q.followUps)
      await r.tracker.fileFollowUp(d, it, { reviewer: RULER, severity: "Important", tag: "follow-up", file: "", line: 0, summary });
    const factory = factoryLine(r.h, `stuck at ${why.step}; ruled by ${RULER}: ${oneLine(q.ruling)}`);
    await addJournal(d, r.today(), q.title, `${name} stuck at ${why.step}: ${oneLine(why.text)}`, factory);
  });
}

async function note(r: Run, why: Why): Promise<void> {
  const { item } = r;
  const { name } = r.h;
  // Gone from main: the note's own push removed the queue file before a crash, or someone did. No second note.
  if (item === null) return;
  const it = loaded(r);
  const text = it?.ruled ? `${oneLine(why.text)}; ruled once by ${it.ruled}` : oneLine(why.text);
  await onMain(r, `Stuck: ${name}`, async (d) => {
    await r.tracker.markStuck(d, item, text);
    await addJournal(d, r.today(), it?.title ?? name, `${name} stuck at ${why.step}: ${oneLine(why.text)}`, factoryLine(r.h, `stuck at ${why.step}`));
  });
}

async function close(r: Run, at: At & { step: "close" }): Promise<Decision> {
  if (!r.h.name) return route(r, at, {}); // closed before any item was picked
  const b = branch(r);
  await r.git.removeWorktree(r.repo, worktree(r));
  // A red baseline's branch holds no work yet: nothing beyond what main already has.
  const unchanged = at.after === "baseline" && (await r.git.isAncestor(r.repo, b, "origin/main"));
  if ((at.after === "ship" || unchanged) && (await r.git.hasBranch(r.repo, b))) await r.git.deleteBranch(r.repo, b);
  await rm(join(r.dir, `${r.h.name}.json`));
  return route(r, at, {});
}

type StepFn<S extends Step> = (r: Run, at: At & { step: S }) => Promise<Decision>;
const steps: { [S in Step]: StepFn<S> } = {
  sync,
  ci,
  pick,
  recovery,
  baseline,
  round: build,
  fix: build,
  beschau,
  review,
  fixCheck,
  ship,
  stuck,
  close,
};

function step<S extends Step>(r: Run, at: At & { step: S }): Promise<Decision> {
  const run: StepFn<S> = steps[at.step];
  return run(r, at);
}

async function runOnce(deps: Deps, dir: string, target: Target): Promise<{ closing: string; ran: string | null }> {
  const r: Run = { ...deps, dir, target, config: DEFAULTS, item: null, h: fresh(""), requeue: null, sessionId: null, records: [] };
  let at: At | null = { step: "sync" };
  while (at) {
    const d: Decision = await step(r, at);
    r.h = d.history;
    at = d.at;
    if (at && r.h.name) await saveState(r, at);
  }
  return { closing: String(r.h.closing), ran: r.h.name || null };
}
