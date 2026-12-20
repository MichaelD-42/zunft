// The behaviour test: the whole loop on a temp repo with a bare origin, every agent step played by a scripted fake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Agent, Finding, ReviewReport, RoundReport } from "../src/agent.ts";
import { gitOps, type Git } from "../src/git.ts";
import { main, NotStarted, type Deps, type Target } from "../src/main.ts";
import { Paused } from "../src/usage.ts";
import type { Tracker } from "../src/tracker.ts";
import { backlog } from "../src/trackers/backlog.ts";
import { git, temp, write, type T } from "./helpers.ts";

const TODAY = "2026-12-14";
const item = (title: string) => `# ${title}\nkind: feature\ndone when: green\nspec: none\nsource: backlog\n\nBody.\n`;

/** A bare origin seeded with a config, the brain files and two queue items; returns a clone to run in. */
function setUp(t: T, config: object | null = { ci: ["git --version"] }, extra: Record<string, string> = {}) {
  const root = temp(t);
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const seed = join(root, "seed");
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, seed);
  for (const dir of [seed]) {
    git(dir, "config", "user.email", "t@example.invalid");
    git(dir, "config", "user.name", "t");
  }
  if (config) write(seed, ".zunft/config.json", JSON.stringify(config));
  write(seed, ".brain/backlog.md", "# Backlog\n\n- [ ] an older line\n");
  write(seed, ".brain/queue/011-a.md", item("Build A"));
  write(seed, ".brain/queue/012-b.md", item("Build B"));
  write(seed, "README.md", "seed\n");
  for (const [path, text] of Object.entries(extra)) write(seed, path, text);
  git(seed, "add", "-A");
  git(seed, "commit", "-qm", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  const repo = join(root, "repo");
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, repo);
  git(repo, "config", "user.email", "t@example.invalid");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "core.autocrlf", "false");
  const seedSha = git(repo, "rev-parse", "origin/main");
  const onOrigin = (path: string) => {
    try {
      return git(repo, "show", `origin/main:${path}`);
    } catch {
      return null;
    }
  };
  const log = () => {
    git(repo, "fetch", "-q", "origin");
    return git(repo, "log", "--format=%s", `${seedSha}..origin/main`).split("\n").filter(Boolean);
  };
  /** Someone else pushes to main meanwhile. */
  const pushElsewhere = (path: string, text: string) => {
    git(seed, "pull", "-q", "origin", "main");
    write(seed, path, text);
    git(seed, "add", "-A");
    git(seed, "commit", "-qm", `elsewhere: ${path}`);
    git(seed, "push", "-q", "origin", "HEAD:main");
  };
  /** Someone else removes a file from main meanwhile. */
  const removeElsewhere = (path: string) => {
    git(seed, "pull", "-q", "origin", "main");
    git(seed, "rm", "-q", path);
    git(seed, "commit", "-qm", `elsewhere: removed ${path}`);
    git(seed, "push", "-q", "origin", "HEAD:main");
  };
  return { repo, onOrigin, log, seedSha, pushElsewhere, removeElsewhere };
}

type Calls = { step: string; detail?: unknown }[];

/** A builder that commits one file per build and passes, and reviewers that find nothing. */
function fakeAgent(over: Partial<Agent> = {}) {
  const calls: Calls = [];
  const agent: Agent = {
    missingSkills: async () => [],
    round: async (job): Promise<RoundReport> => {
      calls.push({ step: "round", detail: { findings: job.findings, rejected: job.rejected } });
      write(job.worktree, `src/${job.item.name}-${calls.length}.ts`, "export const x = 1;\n");
      git(job.worktree, "add", "-A");
      git(job.worktree, "commit", "-qm", `build ${calls.length}`);
      return { status: "pass", cause: "none" };
    },
    review: async (job): Promise<ReviewReport> => {
      calls.push({ step: "review", detail: { reviewer: job.reviewer, from: job.from } });
      return { status: "done", findings: [] };
    },
    check: async (job): Promise<ReviewReport> => {
      calls.push({ step: "check", detail: { findings: job.findings, from: job.from } });
      return { status: "done", findings: [] };
    },
    ship: async (job) => ({ commitSubject: `${job.item.title}`, commitBody: "What shipped.", learned: "Learned a thing." }),
    ...over,
  };
  return { agent, calls };
}

const run = (repo: string, agent: Agent, target: Target = { item: "011-a" }, git: Git = gitOps, tracker: Tracker = backlog, extra: Partial<Deps> = {}) =>
  main({ agent, git, tracker: () => tracker, repo, today: () => TODAY, ...extra }, target);

const PASS: RoundReport = { status: "pass", cause: "none" };
const notStarted = (message: string) => (e: unknown) => e instanceof NotStarted && e.message === message;
const commit = (dir: string, path: string, text = "x\n") => {
  write(dir, path, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", `adds ${path}`);
};
/** A ci command that runs `js`, with `f` as node:fs. */
const ci = (js: string) => `node -e "const f=require('fs');${js}"`;
/** Runs `fn` instead of the real git operation once, as a kill or a failure at that point would. */
const once = <K extends keyof Git>(op: K, fn: Git[K]): Git => {
  let done = false;
  const real = gitOps[op] as (...a: unknown[]) => unknown;
  return { ...gitOps, [op]: (...a: unknown[]) => (done || !String(a[0]).endsWith("011-a") ? real(...a) : ((done = true), (fn as typeof real)(...a))) };
};

const finding = (over: Partial<Finding> = {}): Finding => ({
  reviewer: "code-review",
  tag: "fix",
  file: "src/011-a-1.ts",
  line: 1,
  summary: "breaks the spec",
  ...over,
});
const builds = (calls: Calls) => calls.filter((c) => c.step === "round").map((c) => c.detail as { findings: Finding[]; rejected: string | null });

function assertClean(repo: string, name: string, branchKept: boolean) {
  assert.equal(existsSync(join(repo, ".zunft/state", `${name}.json`)), false, "state file removed");
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false, "lock released");
  assert.equal(git(repo, "worktree", "list").split("\n").length, 1, "only the main worktree is left");
  assert.equal(git(repo, "branch", "--list", `factory/${name}`) !== "", branchKept, "branch kept or deleted");
  assert.equal(git(repo, "status", "--short"), "", "the checkout is clean: .zunft/state/ is excluded");
}

test("a clean item ships as one commit on origin/main, with the queue file gone and the journal line written", async (t) => {
  const { repo, onOrigin, log, seedSha } = setUp(t);
  const { agent, calls } = fakeAgent();
  const shipped: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (dir, it, sha) => (shipped.push(`${it.name} ${sha}`), backlog.markShipped(dir, it, sha)) };
  const summary = await run(repo, agent, { item: "011-a" }, gitOps, tracker);
  assert.match(summary, /^011-a shipped at [0-9a-f]+$/);
  assert.deepEqual(shipped, [`011-a ${git(repo, "rev-parse", "origin/main")}`]);
  assert.match(readFileSync(join(repo, ".git/info/exclude"), "utf8"), /^\.zunft\/state\/$/m);
  const reviews = calls.filter((c) => c.step === "review").map((c) => c.detail as { reviewer: string; from: string });
  assert.deepEqual(reviews.map((r) => r.reviewer).sort(), ["code-review", "mattpocock-skills:code-review"]);
  assert.deepEqual(reviews.map((r) => r.from), [seedSha, seedSha], "review reads the whole branch from the merge-base");
  assert.deepEqual(builds(calls), [{ findings: [], rejected: null }]);
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(git(repo, "log", "-1", "--format=%B", "origin/main").trim(), "Build A\n\nWhat shipped.");
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
  assert.ok(onOrigin(".brain/queue/012-b.md"));
  assert.ok(onOrigin("src/011-a-1.ts"));
  assert.equal(onOrigin(".brain/capabilities.md"), null, "no capabilities line");
  assert.equal(onOrigin(`.brain/journal/${TODAY}.md`), `# ${TODAY}\n\n## Build A\nLearned a thing.\nfactory: 1 builds, shipped`);
  assertClean(repo, "011-a", false);
});

test("the reviewers run at the same time", async (t) => {
  const { repo } = setUp(t);
  let inFlight = 0;
  let most = 0;
  const { agent } = fakeAgent({
    review: async () => {
      most = Math.max(most, ++inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return { status: "done", findings: [] };
    },
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.equal(most, 2);
});

const checks = (calls: Calls) => calls.filter((c) => c.step === "check").map((c) => c.detail as { findings: Finding[]; from: string });
/** Reviewers of which one always finds `found`. */
const finds = (...found: Finding[]): Agent["review"] => async (job) => ({ status: "done", findings: job.reviewer === "code-review" ? found : [] });

test("review findings go back to the builder, and then only what changed since is checked, against them", async (t) => {
  const { repo, log, onOrigin, seedSha } = setUp(t);
  const heads: string[] = [];
  const { agent, calls } = fakeAgent({
    review: async (job) => {
      calls.push({ step: "review", detail: { from: job.from } });
      heads.push(git(job.worktree, "rev-parse", "HEAD"));
      return finds(finding())(job);
    },
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.deepEqual(builds(calls), [{ findings: [], rejected: null }, { findings: [finding()], rejected: null }]);
  assert.deepEqual(calls.filter((c) => c.step === "review").map((c) => c.detail), [{ from: seedSha }, { from: seedSha }], "one full review by each reviewer");
  assert.deepEqual(checks(calls), [{ findings: [finding()], from: heads[0] }]);
  assert.deepEqual(log(), ["Build A"]);
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 2 builds, shipped$/);
});

test("a fix check that still finds something gets one more build, and a second check with its own findings", async (t) => {
  const { repo } = setUp(t);
  const left = finding({ reviewer: "fix-check", summary: "loses the last row" });
  const heads: string[] = [];
  const check = (found: Finding[][]) =>
    fakeAgent({
      review: finds(finding()),
      check: async (job) => {
        heads.push(git(job.worktree, "rev-parse", "HEAD"));
        c.push({ step: "check", detail: { findings: job.findings, from: job.from } });
        return { status: "done", findings: found.shift()! };
      },
    });
  const c: Calls = [];
  const { agent, calls } = check([[left], []]);
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(builds(calls).map((b) => b.findings), [[], [finding()], [left]]);
  assert.deepEqual(checks(c).map((x) => x.findings), [[finding()], [left]]);
  assert.equal(checks(c)[1].from, heads[0], "from the commit the first check read");
  const again = check([[left], [left]]);
  assert.equal(await run(repo, again.agent, { item: "012-b" }), "012-b stuck at review: 3 builds and review still finds: src/011-a-1.ts:1 loses the last row (fix-check)");
});

test("a fix build that is red first is checked from the last reviewed commit, against the same findings", async (t) => {
  const { repo } = setUp(t, { ci: [ci("process.exit(f.existsSync('red')?1:0)")] });
  let n = 0;
  const heads: string[] = [];
  const { agent, calls } = fakeAgent({
    round: async (job) => {
      if (++n === 2) commit(job.worktree, "red");
      else if (n === 3) (git(job.worktree, "rm", "-q", "red"), git(job.worktree, "commit", "-qm", "green"));
      else commit(job.worktree, `src/${n}.ts`);
      return PASS;
    },
    review: async (job) => (heads.push(git(job.worktree, "rev-parse", "HEAD")), finds(finding())(job)),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.equal(n, 3);
  assert.deepEqual(checks(calls), [{ findings: [finding()], from: heads[0] }]);
});

test("what a fix check leaves open ships with the item and is filed in its one ticket", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    review: finds(finding(), finding({ tag: "cosmetic", summary: "x says little" })),
    check: async () => ({ status: "done", findings: [finding({ reviewer: "fix-check", tag: "cosmetic", summary: "still no test for the empty list" })] }),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.match(onOrigin(".brain/backlog.md")!, /- \[ \] Left over from 011-a: x says little \(src\/011-a-1\.ts\); still no test for the empty list \(src\/011-a-1\.ts\)\n/);
});

test("a run paused in a fix check goes on with the check, not with a full review", async (t) => {
  const { repo } = setUp(t);
  await assert.rejects(run(repo, fakeAgent({ review: finds(finding()), check: async () => Promise.reject(new Paused("paused: usage")) }).agent), Paused);
  const { agent, calls } = fakeAgent();
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(calls.map((c) => c.step), ["check"]);
  assert.deepEqual(checks(calls)[0].findings, [finding()]);
});

test("a fix check that fails runs once more; one that fails twice sends the item to stuck, and a requeued item is reviewed in full", async (t) => {
  const { repo, pushElsewhere } = setUp(t);
  let tries = 0;
  const failing = (until: number) => fakeAgent({ review: finds(finding()), check: async () => (++tries < until ? { status: "reviewer failed", reason: "no report" } : { status: "done", findings: [] }) });
  assert.match(await run(repo, failing(2).agent, { item: "012-b" }), /^012-b shipped/);
  tries = 0;
  assert.equal(await run(repo, failing(9).agent), "011-a stuck at review: fix-check failed twice: no report");
  assert.equal(tries, 2);
  pushElsewhere(".brain/queue/011-a.md", item("Build A"));
  const { agent, calls } = fakeAgent({ round: async () => PASS });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(calls.map((c) => c.step), ["review", "review"]);
});

test("old bugs and cosmetic remarks send nothing back", async (t) => {
  const { repo } = setUp(t);
  const { agent, calls } = fakeAgent({
    review: async () => ({ status: "done", findings: [finding({ tag: "old-bug" }), finding({ tag: "cosmetic" })] }),
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.equal(builds(calls).length, 1);
});

test("red CI after a build goes back to the builder with the failing command", async (t) => {
  const { repo, log } = setUp(t, { ci: [`node -e "process.exit(require('fs').existsSync('src/011-a-1.ts') && !require('fs').existsSync('src/011-a-2.ts') ? 1 : 0)"`] });
  const { agent, calls } = fakeAgent();
  assert.match(await run(repo, agent), /shipped/);
  const b = builds(calls);
  assert.equal(b.length, 2);
  assert.match(b[1].rejected!, /^CI failed: node -e/);
  assert.deepEqual(log(), ["Build A"]);
});

test("a build that does not pass is not checked by CI and goes back with its cause", async (t) => {
  const { repo } = setUp(t, { ci: ["node -e \"process.exit(require('fs').existsSync('src') ? 1 : 0)\""] });
  let n = 0;
  const base = fakeAgent();
  // Every build commits, so CI would be red each time: the failing one must not be checked.
  const { agent } = fakeAgent({
    round: async (job) => (await base.agent.round(job), ++n === 1 ? { status: "fail", cause: "a.test.ts fails" } : { status: "pass", cause: "none" }),
  });
  const summary = await run(repo, agent);
  assert.match(summary, /^011-a stuck at build: 4 builds and still not green: CI failed/);
  const told = builds(base.calls).map((b) => b.rejected);
  assert.equal(told[1], "the builder reported fail: a.test.ts fails");
});

test("the cap: an item still red after maxRounds builds is stuck, keeping its branch", async (t) => {
  const redOnceBuilt = `node -e "process.exit(require('fs').existsSync('src') ? 1 : 0)"`;
  const { repo, log } = setUp(t, { ci: [redOnceBuilt], maxRounds: 2 });
  const { agent, calls } = fakeAgent();
  assert.match(await run(repo, agent), /^011-a stuck at build: 2 builds and still not green: CI failed: node -e/);
  assert.equal(builds(calls).length, 2);
  assert.deepEqual(log(), ["chore: stuck 011-a"]);
  assertClean(repo, "011-a", true);
});

test("a stuck item leaves its note and keeps its branch, and main holds no work", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { agent } = fakeAgent({
    round: async (job) => (await fakeAgent().agent.round(job), { status: "needs-approval", cause: "the plan cannot be met as written" }),
  });
  const summary = await run(repo, agent);
  assert.equal(summary, "011-a stuck at build: the plan cannot be met as written");
  assert.deepEqual(log(), ["chore: stuck 011-a"]);
  assert.equal(git(repo, "log", "-1", "--format=%B", "origin/main"), "chore: stuck 011-a", "the note's commit has no body");
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
  assert.equal(
    onOrigin(".brain/backlog.md"),
    "# Backlog\n\n- [ ] Build A (stuck: the plan cannot be met as written; branch factory/011-a)\n- [ ] an older line",
  );
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 1 builds, stuck at build$/);
  assert.equal(onOrigin("src/011-a-1.ts"), null);
  assertClean(repo, "011-a", true);
});

test("review findings at the cap are stuck, naming them", async (t) => {
  const { repo } = setUp(t, { ci: ["git --version"], maxRounds: 2 });
  const { agent, calls } = fakeAgent({ review: finds(finding()), check: async () => ({ status: "done", findings: [finding()] }) });
  assert.equal(await run(repo, agent), "011-a stuck at review: 2 builds and review still finds: src/011-a-1.ts:1 breaks the spec (code-review)");
  assert.equal(builds(calls).length, 2);
});

test("a reviewer that fails runs once more; one that fails twice sends the item to stuck", async (t) => {
  const { repo } = setUp(t);
  const tries: string[] = [];
  const flaky = fakeAgent({
    review: async (job) => (tries.push(job.reviewer), tries.filter((r) => r === job.reviewer).length === 1 && job.reviewer === "code-review" ? { status: "reviewer failed", reason: "no report" } : { status: "done", findings: [] }),
  });
  assert.match(await run(repo, flaky.agent), /shipped/);
  assert.deepEqual(tries.sort(), ["code-review", "code-review", "mattpocock-skills:code-review"]);
  const broken = fakeAgent({
    review: async (job) => (job.reviewer === "code-review" ? { status: "reviewer failed", reason: "no report" } : { status: "done", findings: [] }),
  });
  assert.equal(await run(repo, broken.agent, { item: "012-b" }), "012-b stuck at review: code-review failed twice: no report");
});

test("a red baseline stops the run, leaving the item queued and no branch behind", async (t) => {
  const { repo, log, onOrigin } = setUp(t, { ci: ["git definitely-not-a-git-command"] });
  const { agent, calls } = fakeAgent();
  await assert.rejects(run(repo, agent), /^Error: red baseline: CI failed: git definitely-not-a-git-command: /);
  assert.deepEqual(calls, [], "no build ran");
  assert.deepEqual(log(), []);
  assert.ok(onOrigin(".brain/queue/011-a.md"));
  assertClean(repo, "011-a", false);
});

test("a defect item skips the baseline: its red suite is the defect", async (t) => {
  const fixed = `node -e "process.exit(require('fs').existsSync('src') ? 0 : 1)"`;
  const defect = "# Red\nkind: defect\ndone when: green\nspec: none\n\nBody.\n";
  const { repo, log } = setUp(t, { ci: [fixed] }, { ".brain/queue/000-red.md": defect });
  assert.match(await run(repo, fakeAgent().agent, { item: "000-red" }), /^000-red shipped/);
  assert.deepEqual(log(), ["Red"]);
});

test("a requeued item whose branch still exists carries on from its earlier work", async (t) => {
  const { repo, onOrigin } = setUp(t);
  git(repo, "branch", "factory/011-a", "origin/main");
  const earlier = join(temp(t), "earlier");
  git(repo, "worktree", "add", "-q", earlier, "factory/011-a");
  write(earlier, "src/earlier.ts", "export const e = 1;\n");
  git(earlier, "add", "-A");
  git(earlier, "commit", "-qm", "earlier work");
  git(repo, "worktree", "remove", earlier);
  assert.match(await run(repo, fakeAgent().agent), /shipped/);
  assert.ok(onOrigin("src/earlier.ts"), "the earlier work shipped with the item");
});

test("each step prints one line, and the item's end its closing line", async (t) => {
  const { repo } = setUp(t);
  const lines: string[] = [];
  let reviews = 0;
  const { agent } = fakeAgent({ review: async (job) => ({ status: "done", findings: ++reviews <= 2 && job.reviewer === "code-review" ? [finding()] : [] }) });
  const closing = await run(repo, agent, { item: "011-a" }, gitOps, backlog, { say: (l) => lines.push(l) });
  assert.deepEqual(lines, ["011-a build -> review", "011-a review -> build", "011-a build -> review", "011-a review -> ship", "011-a ship -> end", closing]);
});

test("--auto prints every item's closing line once, as it ends, a malformed one's too", async (t) => {
  const { repo } = setUp(t, undefined, { ".brain/queue/010-bad.md": "no title\n" });
  const base = fakeAgent();
  const { agent } = fakeAgent({ round: async (job) => (job.item.name === "011-a" ? { status: "needs-approval", cause: "no" } : base.agent.round(job)) });
  const lines: string[] = [];
  await run(repo, agent, { auto: true }, gitOps, backlog, { say: (l) => lines.push(l) });
  assert.deepEqual(
    lines.map((l) => l.replace(/at [0-9a-f]{40}$/, "at <sha>")),
    [
      "010-bad stuck: malformed: line 1: the first line must be the title, `# <title>`",
      "011-a build -> stuck",
      "011-a stuck -> end",
      "011-a stuck at build: no",
      "012-b build -> review",
      "012-b review -> ship",
      "012-b ship -> end",
      "012-b shipped at <sha>",
      "queue empty",
    ],
  );
});

test("a crash mid-round resumes from state at the same step on the next run", async (t) => {
  const { repo, log } = setUp(t, undefined, { ".brain/queue/011-abc.md": item("Build ABC") });
  let crashed = false;
  const base = fakeAgent();
  const { agent } = fakeAgent({
    round: async (job) => {
      if (!crashed) {
        crashed = true;
        throw new Error("the agent died");
      }
      return base.agent.round(job);
    },
  });
  await assert.rejects(run(repo, agent, { item: "011-abc" }), /the agent died/);
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false, "the lock is released on a crash");
  const state = JSON.parse(readFileSync(join(repo, ".zunft/state/011-abc.json"), "utf8"));
  assert.deepEqual(state.at, { step: "build", rejected: null });
  assert.equal(state.worktree, join(repo, ".zunft/state/worktrees/011-abc"));
  // The next run, asked for another item, first finishes the one in state, then runs the one asked for.
  const summary = await run(repo, agent, { item: "011-a" });
  assert.match(summary, /^011-a shipped/);
  assert.deepEqual(log(), ["Build A", "Build ABC"]);
});


test("--auto drains two items, then exits with queue empty", async (t) => {
  const { repo, log, onOrigin } = setUp(t);
  const { agent } = fakeAgent();
  assert.equal(await run(repo, agent, { auto: true }), "queue empty");
  assert.deepEqual(log(), ["Build B", "Build A"]);
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")).filter((f) => f !== "worktrees"), ["log"], "no state or lock left, only the log");
  assert.equal(onOrigin(".brain/queue/012-b.md"), null);
});


test("a staged token stops the ship, and nothing reaches origin/main but the stuck note", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const token = "sk-" + "ant-" + "api03-abc";
  const { agent } = fakeAgent({
    round: async (job) => {
      write(job.worktree, ".env", `KEY=${token}\n`);
      git(job.worktree, "add", "-A");
      git(job.worktree, "commit", "-qm", "oops");
      return { status: "pass", cause: "none" };
    },
  });
  const summary = await run(repo, agent);
  assert.match(summary, /^011-a stuck at ship: .*staged diff/);
  assert.equal(log().length, 1);
  assert.equal(onOrigin(".env"), null);
  assert.doesNotMatch(git(repo, "log", "-p", "origin/main"), new RegExp(token));
});


test("a repo with no .zunft/config.json on origin/main closes without falling back to defaults", async (t) => {
  const { repo, log } = setUp(t, null);
  await assert.rejects(run(repo, fakeAgent().agent, { auto: true }), notStarted("no .zunft/config.json on origin/main"));
  assert.deepEqual(log(), []);
});


test("a second run refuses while the lock is held", async (t) => {
  const { repo } = setUp(t);
  write(repo, ".zunft/state/lock", String(process.pid));
  await assert.rejects(run(repo, fakeAgent().agent), notStarted(`locked: pid ${process.pid} holds .zunft/state/lock`));
});


test("a missing reviewer or builder skill stops the run before picking, naming each", async (t) => {
  const { repo, log } = setUp(t, { ci: [], reviewers: ["my:review", "code-review"] });
  const { agent, calls } = fakeAgent({ missingSkills: async (skills) => skills.filter((s) => s !== "code-review") });
  const message = "skills missing: my:review, ponytail:ponytail, mattpocock-skills:tdd, mattpocock-skills:diagnosing-bugs; run /zunft:setup";
  await assert.rejects(run(repo, agent), notStarted(message));
  assert.deepEqual([log(), calls], [[], []]);
});


test("the skills are checked once per run, not per item", async (t) => {
  const { repo, log } = setUp(t);
  let checks = 0;
  const { agent } = fakeAgent({ missingSkills: async () => (checks++, []) });
  assert.equal(await run(repo, agent, { auto: true }), "queue empty");
  assert.deepEqual([log().length, checks], [2, 1]);
});


test("a malformed config on origin/main closes with its error", async (t) => {
  const { repo } = setUp(t, { apiKey: "x" });
  await assert.rejects(run(repo, fakeAgent().agent), notStarted('config.json: unknown key "apiKey"'));
});


test("an item not in the queue closes as queue empty", async (t) => {
  const { repo } = setUp(t);
  assert.equal(await run(repo, fakeAgent().agent, { item: "099-none" }), "queue empty");
});


test("a rebase conflict at ship leaves the worktree clean and the item stuck, never half-applied", async (t) => {
  const { repo, onOrigin, log, pushElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    round: async (job) => {
      write(job.worktree, "README.md", "ours\n");
      git(job.worktree, "commit", "-qam", "ours");
      return { status: "pass", cause: "none" };
    },
    review: async (job) => {
      if (job.reviewer === "code-review") pushElsewhere("README.md", "theirs\n");
      return { status: "done", findings: [] };
    },
  });
  assert.equal(await run(repo, agent), "011-a stuck at ship: rebase onto origin/main conflicts");
  assert.equal(onOrigin("README.md"), "theirs");
  assert.deepEqual(log(), ["chore: stuck 011-a", "elsewhere: README.md"]);
  assert.equal(git(repo, "show", "factory/011-a:README.md"), "ours");
  assertClean(repo, "011-a", true);
});


test("a rejected push refetches and retries, never forcing", async (t) => {
  const { repo, log, pushElsewhere } = setUp(t);
  let pushes = 0;
  const racing: Git = {
    ...gitOps,
    push: async (dir) => {
      if (++pushes === 1) pushElsewhere("other.md", "x\n");
      return gitOps.push(dir);
    },
  };
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, racing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A", "elsewhere: other.md"]);
  assert.equal(pushes, 2);
});


test("a push rejected every time is stuck, and main gets only the note", async (t) => {
  const { repo, log } = setUp(t);
  // Every push from the item's worktree is rejected; the stuck note's push goes through.
  let tries = 0;
  const refusing: Git = { ...gitOps, push: async (dir) => (dir.endsWith("011-a") ? (tries++, "refused") : gitOps.push(dir)) };
  const summary = await run(repo, fakeAgent().agent, { item: "011-a" }, refusing);
  assert.equal(summary, "011-a stuck at ship: push rejected 3 times");
  assert.equal(tries, 3);
  assert.deepEqual(log(), ["chore: stuck 011-a"]);
});


test("a queue file someone else removed from main meanwhile does not stop the ship", async (t) => {
  const { repo, log, removeElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    review: async (job) => {
      if (job.reviewer === "code-review") removeElsewhere(".brain/queue/011-a.md");
      return { status: "done", findings: [] };
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A", "elsewhere: removed .brain/queue/011-a.md"]);
});


test("a crash after pushing an item whose queue file someone else removed still tells the tracker on replay", async (t) => {
  const { repo, log, removeElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    review: async (job) => {
      if (job.reviewer === "code-review") removeElsewhere(".brain/queue/011-a.md");
      return { status: "done", findings: [] };
    },
  });
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the push");
      }
      return pushed;
    },
  };
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the push/);
  const told: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (_d, i) => void told.push(i.name) };
  assert.match(await run(repo, agent, { item: "011-a" }, gitOps, tracker), /^011-a shipped/);
  assert.deepEqual(told, ["011-a"], "read from where the item's branch started, not from the ship commit");
  assert.equal(log().length, 2);
});


test("a ship replayed after the builder merged a main without the queue file finishes, telling no tracker", async (t) => {
  const { repo, removeElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    round: async (job) => {
      commit(job.worktree, "src/w.ts");
      removeElsewhere(".brain/queue/011-a.md");
      git(job.worktree, "fetch", "-q", "origin");
      git(job.worktree, "merge", "-q", "--no-edit", "origin/main");
      return PASS;
    },
  });
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the push");
      }
      return pushed;
    },
  };
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the push/);
  const told: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (_d, i) => void told.push(i.name) };
  assert.match(await run(repo, agent, { item: "011-a" }, gitOps, tracker), /^011-a shipped/);
  assert.deepEqual(told, [], "the merge-base holds no queue file to read");
});


test("a crash between the ship's commit and its push ships one commit on the next run", async (t) => {
  const { repo, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      if (crash) {
        crash = false;
        throw new Error("killed before the push");
      }
      return gitOps.push(dir);
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed before the push/);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(git(repo, "show", `origin/main:.brain/journal/${TODAY}.md`).split("## Build A").length, 2, "one journal entry");
});


test("a crash after the push finds the item shipped on the next run, without a second commit", async (t) => {
  const { repo, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the push");
      }
      return pushed;
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed after the push/);
  const ships: unknown[] = [];
  const { agent } = fakeAgent({ ship: async (job) => (ships.push(job), fakeAgent().agent.ship(job)) });
  const shippedTo: string[] = [];
  const told: Tracker = { ...backlog, markShipped: async (d, i, sha) => (shippedTo.push(`${i.name} ${sha.length}`), backlog.markShipped(d, i, sha)) };
  assert.match(await run(repo, agent, { item: "011-a" }, gitOps, told), /^011-a shipped/);
  assert.deepEqual(ships, []);
  assert.deepEqual(shippedTo, ["011-a 40"], "the tracker hears of the ship the crash cut off");
  assert.deepEqual(log(), ["Build A"]);
  assertClean(repo, "011-a", false);
});


test("a red CI at ship is stuck with the failing command", async (t) => {
  const failsOnJournal = `node -e "process.exit(require('fs').existsSync('.brain/journal') ? 1 : 0)"`;
  const { repo, log } = setUp(t, { ci: [failsOnJournal] });
  const summary = await run(repo, fakeAgent().agent);
  assert.match(summary, /^011-a stuck at ship: CI failed: node -e/);
  assert.deepEqual(log(), ["chore: stuck 011-a"]);
});


test("a malformed queue file is stuck with its parse error", async (t) => {
  const { repo, onOrigin } = setUp(t, undefined, { ".brain/queue/010-bad.md": "no title\n" });
  const summary = await run(repo, fakeAgent().agent, { item: "010-bad" });
  assert.match(summary, /^010-bad stuck: malformed: line 1/);
  assert.equal(onOrigin(".brain/queue/010-bad.md"), null);
  assert.match(onOrigin(".brain/backlog.md")!, /- \[ \] \.brain\/queue\/010-bad\.md \(stuck: malformed: line 1/);
});


test("a stale worktree that refuses removal stops the run, and stays", async (t) => {
  const { repo } = setUp(t);
  const stale = join(temp(t), "stale");
  git(repo, "worktree", "add", "-q", "-b", "factory/011-a", stale, "origin/main");
  write(stale, "dirty.txt", "uncommitted\n");
  await assert.rejects(run(repo, fakeAgent().agent), (e: Error) => e.message === `011-a: stale worktree ${realpathSync.native(stale)} refuses removal`); // git names Windows folders in full, not as RUNNER~1
  assert.ok(existsSync(join(stale, "dirty.txt")));
});


test("the ship commit files each old bug as a defect of its own and all the rest as one ticket", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { agent } = fakeAgent({
    review: async (job) => ({
      status: "done",
      findings:
        job.reviewer === "code-review"
          ? [finding({ tag: "cosmetic", summary: "x says little" }), finding({ tag: "cosmetic", summary: "x says little", line: 9 }), finding({ tag: "old-bug", summary: "retry never ends" }), finding({ tag: "old-bug", summary: "load drops a row" })]
          : [finding({ tag: "cosmetic", summary: "two names for one thing", file: "b.ts" })],
    }),
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(
    onOrigin(".brain/backlog.md"),
    "# Backlog\n\n" +
      "- [ ] Left over from 011-a: two names for one thing (b.ts); x says little (src/011-a-1.ts)\n" +
      "- [ ] Defect: load drops a row (src/011-a-1.ts, found by code-review in 011-a)\n" +
      "- [ ] Defect: retry never ends (src/011-a-1.ts, found by code-review in 011-a)\n" +
      "- [ ] an older line",
  );
});


test("a multi-line stuck cause is one line in the note and the journal", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => ({ status: "needs-approval", cause: " line one\n  line two\n" }),
  });
  await run(repo, agent);
  assert.match(onOrigin(".brain/backlog.md")!, /\(stuck: line one line two; branch factory\/011-a\)/);
  assert.equal(
    onOrigin(`.brain/journal/${TODAY}.md`),
    `# ${TODAY}\n\n## Build A\n011-a stuck at build: line one line two\nfactory: 1 builds, stuck at build`,
  );
});


test("a red CI names the last 300 characters of its output", async (t) => {
  const tail = "x".repeat(297) + "END";
  const loud = `node -e "if (require('fs').existsSync('.brain/journal')) { process.stdout.write('a' + 'x'.repeat(400) + 'END'); process.exit(1) }"`;
  const { repo } = setUp(t, { ci: [loud] });
  const summary = await run(repo, fakeAgent().agent);
  assert.ok(summary.endsWith(`: ${tail}`), summary);
});


test("a push that reports success but leaves origin/main without the commit is stuck, and nothing is marked shipped", async (t) => {
  const { repo } = setUp(t);
  const shipped: string[] = [];
  const tracker = { ...backlog, markShipped: async (...args: Parameters<typeof backlog.markShipped>) => (shipped.push(args[1].name), backlog.markShipped(...args)) };
  const lying: Git = { ...gitOps, push: async (dir) => (dir.endsWith("011-a") ? null : gitOps.push(dir)) };
  const summary = await main({ agent: fakeAgent().agent, git: lying, tracker: () => tracker, repo, today: () => TODAY }, { item: "011-a" });
  assert.match(summary, /^011-a stuck at ship: pushed [0-9a-f]+ is missing from origin\/main$/);
  assert.deepEqual(shipped, []);
  assertClean(repo, "011-a", true);
});


test("a stuck note rejected three times fails the run", async (t) => {
  const { repo } = setUp(t);
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no" }) });
  const refusing: Git = { ...gitOps, push: async () => "main moved" };
  await assert.rejects(run(repo, agent, { item: "011-a" }, refusing), /^Error: chore: stuck 011-a: push rejected 3 times: main moved$/);
});


test("a hook of the repo's that refuses the stuck note fails the run with the item's name and the hook's message", async (t) => {
  for (const [hook, script] of [["commit-msg", "echo 'no ticket' >&2; exit 1"], ["pre-push", "echo 'no ticket'; exit 1"]]) {
    const { repo, log } = setUp(t);
    const path = join(repo, ".git/hooks", hook);
    write(repo, `.git/hooks/${hook}`, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
    const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no" }) });
    await assert.rejects(run(repo, agent), /chore: stuck 011-a: [^]*no ticket/, hook);
    assert.deepEqual(log(), []);
    rmSync(path); // Windows runs a hook whatever its mode
    assert.equal(await run(repo, agent), "011-a stuck at build: no", "the next run writes the note once the hook lets it");
    assert.deepEqual(log(), ["chore: stuck 011-a"]);
  }
});

test("an item named in another script, or like a folder of the program's, is built and shipped", async (t) => {
  for (const name of ["010-größe", "010-日本", "_main"]) {
    const { repo, onOrigin } = setUp(t, undefined, { [`.brain/queue/${name}.md`]: item("Build it") });
    assert.match(await run(repo, fakeAgent().agent, { item: name }), new RegExp(`^${name} shipped`));
    assert.equal(onOrigin(`.brain/queue/${name}.md`), null);
    assertClean(repo, name, false);
  }
});

test("a credential in a stuck reason or in the item's title is masked before the tracker, the journal and the closing line get it", async (t) => {
  const token = "sk-" + "ant-" + "api03-abc";
  const { repo, onOrigin, log } = setUp(t, undefined, { ".brain/queue/011-a.md": item(`Rotate ${token}`), ".brain/queue/010-bad.md": `# T\nkind: ${token}\n` });
  const told: string[] = [];
  const tracker: Tracker = { ...backlog, markStuck: async (d, i, why) => (told.push(why), backlog.markStuck(d, i, why)) };
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: `saw ${token}` }) });
  assert.equal(await run(repo, agent, { item: "011-a" }, gitOps, tracker), "011-a stuck at build: saw sk-" + "ant ***");
  assert.match(await run(repo, agent, { item: "010-bad" }, gitOps, tracker), /^010-bad stuck: malformed: line 2: kind "sk-ant \*\*\*/);
  assert.equal(told.length, 2);
  assert.ok(!told.join().includes(token));
  assert.ok(onOrigin(".brain/backlog.md")!.includes("- [ ] Rotate sk-" + "ant *** (stuck: saw sk-" + "ant ***; branch factory/011-a)"));
  assert.ok(onOrigin(`.brain/journal/${TODAY}.md`)!.includes("011-a stuck at build: saw sk-" + "ant ***"));
  assert.deepEqual(log(), ["chore: stuck 010-bad", "chore: stuck 011-a"]);
});

test("a credential in ci's output is masked before the output is cut, so no part of it is left", async (t) => {
  const { repo, onOrigin } = setUp(t, { ci: [ci("if(f.existsSync('src')){process.stdout.write('ANTHROPIC_API'+'_KEY='+'k'.repeat(290)+' is wrong');process.exit(1)}")], maxRounds: 1 });
  assert.match(await run(repo, fakeAgent().agent), /ANTHROPIC_API_KEY \*\*\* is wrong$/);
  assert.ok(!onOrigin(".brain/backlog.md")!.includes("kkk"));
});


test("a round that commits nothing still ships one commit", async (t) => {
  const { repo, log, onOrigin } = setUp(t);
  const { agent } = fakeAgent({ round: async () => ({ status: "pass", cause: "none" }) });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
});


test("a crash after the stuck note's push leaves one note: the next run writes no second one", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the note's push");
      }
      return pushed;
    },
  };
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no" }) });
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the note's push/);
  assert.equal(await run(repo, agent), "011-a stuck at build: no");
  assert.equal(onOrigin(".brain/backlog.md"), "# Backlog\n\n- [ ] Build A (stuck: no; branch factory/011-a)\n- [ ] an older line");
  assert.deepEqual(log(), ["chore: stuck 011-a"]);
  assertClean(repo, "011-a", false); // the builder committed nothing, so the branch held nothing to keep
});


test("a crash between the ship's squash and its commit loses no work: the next run ships it", async (t) => {
  const { repo, log, onOrigin } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    commit: async (dir, subject, body) => {
      if (crash && dir.endsWith("011-a")) {
        crash = false;
        throw new Error("killed before the commit");
      }
      return gitOps.commit(dir, subject, body);
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed before the commit/);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.ok(onOrigin("src/011-a-1.ts"), "the builder's work reached main");
});


test("a crash in the close after a ship still deletes the shipped branch on the next run", async (t) => {
  const { repo, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    deleteBranch: async (dir, b) => {
      if (crash) {
        crash = false;
        throw new Error("killed in close");
      }
      return gitOps.deleteBranch(dir, b);
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed in close/);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assertClean(repo, "011-a", false);
});


test("a corrupt state file stops the run with its path", async (t) => {
  const { repo } = setUp(t);
  write(repo, ".zunft/state/011-a.json", "{");
  await assert.rejects(run(repo, fakeAgent().agent), /^Error: \.zunft\/state\/011-a\.json: state is not JSON/);
});


test("a resumed item whose queue file turned malformed is stuck with a note", async (t) => {
  const { repo, pushElsewhere, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => {
      throw new Error("the agent died");
    },
  });
  await assert.rejects(run(repo, agent), /the agent died/);
  pushElsewhere(".brain/queue/011-a.md", "not an item\n");
  // A run killed in the note finds the same stuck step again.
  const killed: Tracker = { ...backlog, markStuck: async () => Promise.reject(new Error("killed in the note")) };
  await assert.rejects(run(repo, agent, { item: "011-a" }, gitOps, killed), /killed in the note/);
  assert.match(await run(repo, agent), /^011-a stuck at build: its queue file on origin\/main no longer parses: line 1/);
  assert.match(onOrigin(".brain/backlog.md")!, /\.brain\/queue\/011-a\.md \(stuck: its queue file/);
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
  assertClean(repo, "011-a", false);
});


test("a config that turned bad after a crash closes with its error", async (t) => {
  const { repo, pushElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => {
      throw new Error("the agent died");
    },
  });
  await assert.rejects(run(repo, agent), /the agent died/);
  pushElsewhere(".zunft/config.json", "[]");
  await assert.rejects(run(repo, agent), notStarted("config.json must be an object"));
});


test("usage at the threshold pauses before the next item, leaving everything as it was", async (t) => {
  const { repo, log } = setUp(t);
  const resetsAt = Date.parse("2026-12-14T12:00:00Z") / 1000;
  write(repo, ".zunft/state/usage", JSON.stringify({ five_hour: { utilization: 0.9, resetsAt, status: "allowed_warning" } }));
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const builds: string[] = [];
  const watched = fakeAgent({ round: async (job) => (builds.push(job.item.name), { status: "pass", cause: "none" }) }).agent;
  await assert.rejects(run(repo, watched, { auto: true }, gitOps, backlog, { now }), (e) => e instanceof Paused && e.message === "paused: usage five_hour at 90%, resets 2026-12-14T12:00:00.000Z");
  assert.deepEqual(log(), []);
  assert.deepEqual(builds, [], "paused before the pick");
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")), ["usage"]);
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false);
  const later = () => Date.parse("2026-12-14T12:00:01Z");
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }, gitOps, backlog, { now: later }), "queue empty", "the usage record is no item's state");
});


test("usage that crosses the threshold mid-item pauses before the next round, which a rerun resumes", async (t) => {
  const { repo } = setUp(t);
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const { agent, calls } = fakeAgent({
    round: async (job) => {
      calls.push({ step: "round" });
      write(repo, ".zunft/state/usage", JSON.stringify({ seven_day: { utilization: 0.8, resetsAt: now() / 1000 + 60, status: "allowed" } }));
      return { status: "fail", cause: "x" };
    },
  });
  await assert.rejects(run(repo, agent, { item: "011-a" }, gitOps, backlog, { now }), Paused);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8")).at, { step: "build", rejected: "the builder reported fail: x" });
});


test("usage that crosses the threshold in the last round lets the item ship; in a review, it pauses before the fix", async (t) => {
  const { repo } = setUp(t);
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const later = () => now() + 120_000;
  const over = (at: number) => write(repo, ".zunft/state/usage", JSON.stringify({ seven_day: { utilization: 0.9, resetsAt: at / 1000 + 60, status: "allowed" } }));
  const base = fakeAgent();
  const shipping = fakeAgent({ round: async (job) => (over(now()), base.agent.round(job)) });
  assert.match(await run(repo, shipping.agent, { item: "011-a" }, gitOps, backlog, { now }), /^011-a shipped/);
  const reviewing = fakeAgent({ review: async () => (over(later()), { status: "done", findings: [finding()] }) });
  await assert.rejects(run(repo, reviewing.agent, { item: "012-b" }, gitOps, backlog, { now: later }), Paused);
  assert.equal(reviewing.calls.filter((c) => c.step === "round").length, 1, "no fix round ran");
});


test("a note that changes nothing on main pushes nothing", async (t) => {
  const { repo, log } = setUp(t, undefined, { ".brain/queue/010-bad.md": "no title\n" });
  const silent: Tracker = { ...backlog, markStuck: async () => undefined };
  assert.match(await run(repo, fakeAgent().agent, { item: "010-bad" }, gitOps, silent), /^010-bad stuck: malformed/);
  assert.deepEqual(log(), []);
});

test("a state write a crash cut off leaves a .json.tmp the next run ignores", async (t) => {
  const { repo } = setUp(t);
  write(repo, ".zunft/state/009-x.json.tmp", "{half");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
});

test("a worktree an earlier run left at the item's path is kept with its uncommitted work, which the builder must commit", async (t) => {
  const { repo, onOrigin } = setUp(t, { ci: ["git definitely-not-a-git-command"], maxRounds: 1 });
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  git(repo, "worktree", "add", "-q", "-b", "factory/011-a", wt, "origin/main");
  write(wt, "src/left.ts", "export const l = 1;\n");
  // No baseline: the leftover work may be what is red.
  assert.equal(await run(repo, fakeAgent({ round: async () => PASS }).agent), "011-a stuck at build: 1 builds and still not green: uncommitted work, commit or remove it: ?? src/");
  assert.ok(existsSync(join(wt, "src/left.ts")), "kept in the stuck item's worktree");
  assert.equal(onOrigin("src/left.ts"), null);
});

test("a stuck item whose queue file turned malformed before the note is noted under its name", async (t) => {
  const { repo, onOrigin, pushElsewhere } = setUp(t);
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no" }) });
  let crash = true;
  const crashing: Tracker = {
    ...backlog,
    markStuck: async (d, i, w) => {
      if (crash) {
        crash = false;
        throw new Error("killed in the note");
      }
      return backlog.markStuck(d, i, w);
    },
  };
  await assert.rejects(run(repo, agent, { item: "011-a" }, gitOps, crashing), /killed in the note/);
  pushElsewhere(".brain/queue/011-a.md", "not an item\n");
  assert.equal(await run(repo, agent, { item: "011-a" }, gitOps, crashing), "011-a stuck at build: no");
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /^## 011-a$/m);
});

test("the builder's session id is saved in state as soon as the watch saves it", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const { agent } = fakeAgent({
    round: async (job) => {
      job.watch.sessionId = "s-1";
      await job.watch.save();
      assert.equal(JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8")).sessionId, "s-1");
      return base.agent.round(job);
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
});

test("a crash after the close removed a shipped item's worktree finishes on the next run", async (t) => {
  const { repo, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    removeWorktree: async (dir, path) => {
      const removed = await gitOps.removeWorktree(dir, path);
      if (crash && path.endsWith(join("worktrees", "011-a"))) {
        crash = false;
        throw new Error("killed in close");
      }
      return removed;
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed in close/);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assertClean(repo, "011-a", false);
});

test("a crash after the close deleted a shipped item's branch finishes on the next run", async (t) => {
  const { repo, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    deleteBranch: async (dir, b) => {
      const out = await gitOps.deleteBranch(dir, b);
      if (crash) {
        crash = false;
        throw new Error("killed after the branch went");
      }
      return out;
    },
  };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /killed after the branch went/);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, crashing), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assertClean(repo, "011-a", false);
});

test("a pass with uncommitted work goes back to the builder before ci runs, naming the files, and ships once committed", async (t) => {
  const { repo, onOrigin } = setUp(t, { ci: [ci("process.exit(f.existsSync('new.ts')&&!f.existsSync('ok')?1:0)")] });
  const told: (string | null)[] = [];
  const { agent } = fakeAgent({
    round: async (job) => {
      told.push(job.rejected);
      if (told.length === 1) {
        write(job.worktree, "README.md", "work\n");
        write(job.worktree, "new.ts", "n\n");
      } else commit(job.worktree, "ok");
      return PASS;
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(told, [null, "uncommitted work, commit or remove it: M README.md ?? new.ts"]);
  assert.equal(onOrigin("README.md"), "work");
  assert.ok(onOrigin("new.ts"));
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 2 builds/);
});

test("a long list of uncommitted files is cut", async (t) => {
  const { repo } = setUp(t, { maxRounds: 1 });
  const { agent } = fakeAgent({ round: async (job) => (Array.from({ length: 40 }, (_, i) => write(job.worktree, `file-number-${i}`, "")), PASS) });
  const closing = await run(repo, agent);
  assert.equal(closing.slice(closing.indexOf("?? ")).length, 300);
});

test("what ci, a reviewer or the ship session leaves never ships and is never blamed on the builder", async (t) => {
  // Each ci run leaves an untracked file and a changed tracked one.
  const { repo, onOrigin } = setUp(t, { ci: [ci("f.writeFileSync('ci.txt','x');f.writeFileSync('README.md','ci')")] });
  const base = fakeAgent();
  let reviews = 0;
  const { agent } = fakeAgent({
    round: async (job) => (assert.equal(git(job.worktree, "status", "--short"), ""), base.agent.round(job)),
    review: async (job) => {
      if (job.reviewer !== "code-review") return { status: "done", findings: [] };
      write(job.worktree, "review.txt", "x");
      return { status: "done", findings: ++reviews === 1 ? [finding()] : [] };
    },
    ship: async (job) => (write(job.worktree, "ship.txt", "x"), base.agent.ship(job)),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.equal(builds(base.calls).length, 2);
  for (const path of ["ci.txt", "review.txt", "ship.txt"]) assert.equal(onOrigin(path), null, path);
  assert.equal(onOrigin("README.md"), "seed");
  assertClean(repo, "011-a", false);
});

test("a stuck item's uncommitted work stays in its worktree without blocking the next item, and a requeue carries on from it", async (t) => {
  const { repo, onOrigin, pushElsewhere } = setUp(t);
  const asks = fakeAgent({ round: async (job) => (write(job.worktree, "notes.md", "n\n"), { status: "needs-approval", cause: "no" }) });
  assert.equal(await run(repo, asks.agent), "011-a stuck at build: no");
  assert.equal(existsSync(join(repo, ".zunft/state/011-a.json")), false);
  assert.ok(git(repo, "branch", "--list", "factory/011-a"));
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }), "queue empty");
  pushElsewhere(".brain/queue/011-a.md", item("Build A"));
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.equal(onOrigin("notes.md"), "n", "the next builder committed it");
  assertClean(repo, "011-a", false);
});

test("an item stuck on red ci can be requeued: its own red branch is no red baseline", async (t) => {
  const { repo, pushElsewhere } = setUp(t, { ci: [ci("process.exit(f.existsSync('src')&&!f.existsSync('ok')?1:0)")], maxRounds: 1 });
  assert.match(await run(repo, fakeAgent().agent), /^011-a stuck at build: 1 builds and still not green/);
  pushElsewhere(".brain/queue/011-a.md", item("Build A"));
  assert.match(await run(repo, fakeAgent({ round: async (job) => (commit(job.worktree, "ok"), PASS) }).agent), /^011-a shipped/);
});

test("an item stuck at ship leaves its branch at the builder's commits and no worktree, and can be requeued", async (t) => {
  // Red only on the ship commit, the first to hold a journal, until main holds `ok`.
  const { repo, onOrigin, pushElsewhere } = setUp(t, { ci: [ci("if(f.existsSync('.brain/journal')&&!f.existsSync('ok')){f.writeFileSync('out.txt','1');process.exit(1)}")] });
  assert.match(await run(repo, fakeAgent().agent), /^011-a stuck at ship: CI failed/);
  assert.equal(git(repo, "log", "-1", "--format=%s", "factory/011-a"), "build 1");
  assertClean(repo, "011-a", true);
  pushElsewhere("ok", "1");
  pushElsewhere(".brain/queue/011-a.md", item("Build A"));
  assert.match(await run(repo, fakeAgent({ round: async () => PASS }).agent), /^011-a shipped/);
  assert.ok(onOrigin("src/011-a-1.ts"));
});

test("a failed ship puts the worktree back on its branch, clean", async (t) => {
  const { repo } = setUp(t, { ci: [ci("process.exit(f.existsSync('.brain/journal')?1:0)")] });
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  // Killed right after the failed ship, before stuck removes the worktree.
  const killed: Git = { ...gitOps, removeWorktree: async () => Promise.reject(new Error("killed")) };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, killed), /^Error: killed$/);
  assert.equal(git(wt, "branch", "--show-current"), "factory/011-a");
  assert.equal(git(wt, "status", "--short"), "");
});

test("a red baseline that leaves a file still ends with its message, and main's repair is seen on the next start", async (t) => {
  const { repo, pushElsewhere } = setUp(t, { ci: [ci("if(!f.existsSync('ok')){f.writeFileSync('out.txt','1');process.exit(1)}")] });
  await assert.rejects(run(repo, fakeAgent().agent), /^Error: red baseline: CI failed/);
  assertClean(repo, "011-a", false);
  pushElsewhere("ok", "1");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
});

test("a kept clean worktree without work of its own moves up to main before the baseline", async (t) => {
  const { repo, pushElsewhere } = setUp(t, { ci: [ci("process.exit(f.existsSync('ok')?0:1)")] });
  git(repo, "worktree", "add", "-q", "-b", "factory/011-a", join(repo, ".zunft/state/worktrees/011-a"), "origin/main");
  pushElsewhere("ok", "1");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
});

test("old bugs of every review are filed at the ship", async (t) => {
  const { repo, onOrigin } = setUp(t);
  let reviews = 0;
  const { agent } = fakeAgent({
    review: async (job) => ({ status: "done", findings: job.reviewer === "code-review" && ++reviews === 1 ? [finding(), finding({ tag: "old-bug", summary: "the retry has no cap" })] : [] }),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.match(onOrigin(".brain/backlog.md")!, /the retry has no cap/);
  assert.doesNotMatch(onOrigin(".brain/backlog.md")!, /Left over/, "no remarks, no ticket for them");
});

test("only the commit the reviewers started on ships, whatever a reviewer or the ship session commits", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    review: async (job) => (job.reviewer === "code-review" && commit(job.worktree, "by-reviewer.ts"), { status: "done", findings: [] }),
    ship: async (job) => (commit(job.worktree, "by-ship.ts"), fakeAgent().agent.ship(job)),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.ok(onOrigin("src/011-a-1.ts"));
  assert.equal(onOrigin("by-reviewer.ts"), null);
  assert.equal(onOrigin("by-ship.ts"), null);
});

test("a push that lands but reports an error is a ship, told to the tracker once", async (t) => {
  const { repo, log } = setUp(t);
  // Two commits on one file: replayed onto their own squash, they conflict.
  const { agent } = fakeAgent({ round: async (job) => (commit(job.worktree, "README.md", "one\n"), commit(job.worktree, "README.md", "two\n"), PASS) });
  const told: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (_d, i) => void told.push(i.name) };
  const dropped = once("push", async (dir) => (await gitOps.push(dir), "connection lost"));
  assert.match(await run(repo, agent, { item: "011-a" }, dropped, tracker), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.deepEqual(told, ["011-a"]);
});

test("a reviewer's usage pause waits for the other reviewer to end", async (t) => {
  const { repo } = setUp(t);
  let ended = false;
  const { agent } = fakeAgent({
    review: async (job) => {
      if (job.reviewer === "code-review") throw new Paused("paused: usage");
      await new Promise((r) => setTimeout(r, 50));
      ended = true;
      return { status: "done", findings: [] };
    },
  });
  await assert.rejects(run(repo, agent), (e) => e instanceof Paused && e.message === "paused: usage");
  assert.ok(ended);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8")).at, { step: "review" });
});

test("a ship killed in its rebase ships one commit on the next run", async (t) => {
  const { repo, log, onOrigin, pushElsewhere } = setUp(t);
  const { agent } = fakeAgent({ review: async (job) => (job.reviewer === "code-review" && pushElsewhere("other.md", "x\n"), { status: "done", findings: [] }) });
  const killed = once("rebase", async (dir) => {
    // What a kill leaves: a rebase stopped halfway.
    assert.throws(() => git(dir, "rebase", "-q", "--exec", "git definitely-not-a-git-command", "origin/main"));
    throw new Error("killed in the rebase");
  });
  await assert.rejects(run(repo, agent, { item: "011-a" }, killed), /killed in the rebase/);
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(log().filter((s) => !s.startsWith("elsewhere")), ["Build A"]);
  assert.ok(onOrigin("src/011-a-1.ts"));
});

test("a ship killed after its journal write ships one journal entry on the next run", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const killed = once("addAll", async () => {
    throw new Error("killed before the add");
  });
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, killed), /killed before the add/);
  const again = fakeAgent({ ship: async () => ({ commitSubject: "Build A", commitBody: "", learned: "Put otherwise." }) });
  assert.match(await run(repo, again.agent), /^011-a shipped/);
  assert.equal(onOrigin(`.brain/journal/${TODAY}.md`), `# ${TODAY}\n\n## Build A\nPut otherwise.\nfactory: 1 builds, shipped`);
});

test("an item withdrawn from main while in flight is stuck without a note, keeping its branch, at every step", async (t) => {
  const dies = async () => {
    throw new Error("the agent died");
  };
  const dying: [string, Partial<Agent>][] = [
    ["build", { round: async (job) => (await fakeAgent().agent.round(job), dies()) }],
    ["review", { review: dies }],
    ["ship", { ship: dies }],
  ];
  for (const [step, over] of dying) {
    const { repo, log, removeElsewhere } = setUp(t);
    await assert.rejects(run(repo, fakeAgent(over).agent), /the agent died/);
    removeElsewhere(".brain/queue/011-a.md");
    const { agent, calls } = fakeAgent();
    assert.equal(await run(repo, agent), `011-a stuck at ${step}: its queue file is gone from origin/main`);
    assert.deepEqual(calls, []);
    assert.deepEqual(log(), ["elsewhere: removed .brain/queue/011-a.md"]);
    assertClean(repo, "011-a", true);
  }
});

/** The user's own work in the checkout around the worktrees: an unpushed commit and an edit. Returns a check that both are untouched. */
function usersWork(repo: string) {
  commit(repo, "mine.txt");
  write(repo, "README.md", "my edit\n");
  const head = git(repo, "rev-parse", "HEAD");
  return () => {
    assert.equal(git(repo, "rev-parse", "HEAD"), head, "the checkout's commit");
    assert.equal(git(repo, "branch", "--show-current"), "main", "the checkout's branch");
    assert.equal(git(repo, "status", "--short"), "M README.md", "the checkout's edit");
    assert.equal(readFileSync(join(repo, "README.md"), "utf8"), "my edit\n");
  };
}

test("a worktree folder a killed removal left without its .git is made again, and the user's checkout stays as it was", async (t) => {
  for (const registered of [true, false]) {
    const { repo, pushElsewhere } = setUp(t);
    const untouched = usersWork(repo);
    const wt = join(repo, ".zunft/state/worktrees/011-a");
    if (registered) git(repo, "worktree", "add", "-q", "-b", "factory/011-a", wt, "origin/main");
    write(wt, "node_modules/x", "1");
    rmSync(join(wt, ".git"), { force: true });
    pushElsewhere("other", "1");
    const base = fakeAgent();
    const { agent } = fakeAgent({ round: async (job) => (assert.equal(realpathSync.native(git(job.worktree, "rev-parse", "--show-toplevel")), realpathSync.native(wt)), base.agent.round(job)) });
    assert.match(await run(repo, agent), /^011-a shipped/);
    untouched();
  }
});

test("a close killed after the worktree's .git went finishes on the next run, and the user's checkout stays as it was", async (t) => {
  const { repo, log } = setUp(t);
  const untouched = usersWork(repo);
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  const killed: Git = { ...gitOps, removeWorktree: async () => (rmSync(join(wt, ".git")), Promise.reject(new Error("killed in close"))) };
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, killed), /killed in close/);
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  untouched();
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(existsSync(wt), false);
});

test("a close killed anywhere in the worktree's removal names the ship's commit on the next run, or none, never someone else's", async (t) => {
  const cuts: [string, (wt: string, repo: string) => void][] = [
    ["without .git", (wt) => rmSync(join(wt, ".git"))],
    ["some files gone, .git not", (wt) => rmSync(join(wt, "README.md"))],
    ["all gone", (wt, repo) => git(repo, "worktree", "remove", wt)],
    ["nothing gone yet", () => undefined],
  ];
  for (const [what, cut] of cuts)
    for (const removedByHand of [false, true]) {
      const { repo, log, pushElsewhere, removeElsewhere } = setUp(t);
      const wt = join(repo, ".zunft/state/worktrees/011-a");
      const review = async (job: { reviewer: string }): Promise<ReviewReport> => {
        if (removedByHand && job.reviewer === "code-review") removeElsewhere(".brain/queue/011-a.md");
        return { status: "done", findings: [] };
      };
      const killed: Git = { ...gitOps, removeWorktree: async () => (cut(wt, repo), Promise.reject(new Error("killed in close"))) };
      await assert.rejects(run(repo, fakeAgent({ review }).agent, { item: "011-a" }, killed), /killed in close/, what);
      git(repo, "fetch", "-q");
      const ship = git(repo, "rev-parse", "origin/main");
      pushElsewhere("other", "1");
      const commits = log();
      const { agent, calls } = fakeAgent();
      if (what === "some files gone, .git not" && removedByHand) await assert.rejects(run(repo, agent), /factory\/011-a/, "a worktree with changes that nothing shows as shipped is not deleted");
      else {
        const closing = removedByHand && what !== "nothing gone yet" ? "011-a closed: its queue file and branch are gone, and no commit on origin/main shows its ship" : `011-a shipped at ${ship}`;
        assert.equal(await run(repo, agent), closing, what);
        assertClean(repo, "011-a", false);
      }
      assert.deepEqual(calls, [], what);
      assert.deepEqual(log(), commits, what);
    }
});

test("an item whose queue file turned malformed before its ship is stuck, and no ship session starts", async (t) => {
  const { repo, pushElsewhere } = setUp(t);
  await assert.rejects(run(repo, fakeAgent({ ship: async () => Promise.reject(new Error("killed")) }).agent), /^Error: killed$/);
  pushElsewhere(".brain/queue/011-a.md", "not an item\n");
  const { agent } = fakeAgent({ ship: async () => assert.fail("a ship session started") });
  assert.match(await run(repo, agent), /^011-a stuck at ship: its queue file on origin\/main no longer parses: line 1/);
  assertClean(repo, "011-a", true);
});

test("a worktree deleted while its item was being built is made again on the next run", async (t) => {
  const { repo, log } = setUp(t);
  await assert.rejects(run(repo, fakeAgent({ round: async () => Promise.reject(new Error("killed")) }).agent), /^Error: killed$/);
  git(repo, "worktree", "remove", join(repo, ".zunft/state/worktrees/011-a"));
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
});

test("a credential a tracker writes into the stuck note stops the run, and nothing is pushed", async (t) => {
  const { repo, log } = setUp(t);
  const leaky: Tracker = { ...backlog, markStuck: async (d) => write(d, "note.md", `${"sk-" + "ant-"}api03-x\n`) };
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "x" }) });
  await assert.rejects(run(repo, agent, { item: "011-a" }, gitOps, leaky), /^Error: chore: stuck 011-a: the staged diff holds a credential; commit refused$/);
  assert.deepEqual(log(), []);
});

test("an item still in the queue ships though its worktree and branch were deleted before the ship", async (t) => {
  const { repo, log, onOrigin } = setUp(t);
  await assert.rejects(run(repo, fakeAgent({ ship: async () => Promise.reject(new Error("killed")) }).agent), /^Error: killed$/);
  git(repo, "worktree", "remove", join(repo, ".zunft/state/worktrees/011-a"));
  git(repo, "branch", "-D", "factory/011-a");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.ok(onOrigin("src/011-a-1.ts"));
});

test("a cut-off ship of a withdrawn item stays unshipped while the user has its branch checked out", async (t) => {
  const { repo, removeElsewhere } = setUp(t);
  await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, once("addAll", async () => Promise.reject(new Error("killed")))), /^Error: killed$/);
  removeElsewhere(".brain/queue/011-a.md");
  git(repo, "checkout", "-q", "factory/011-a");
  const told: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (_d, i) => void told.push(i.name) };
  for (let i = 0; i < 2; i++) await assert.rejects(run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, tracker), /factory\/011-a/);
  git(repo, "checkout", "-q", "main");
  assert.equal(await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, tracker), "011-a stuck at ship: its queue file is gone from origin/main");
  assert.deepEqual(told, []);
  assertClean(repo, "011-a", true);
});

test("a worktree whose making was killed halfway is made again before the first build", async (t) => {
  const { repo } = setUp(t);
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  // What a SIGKILL during the checkout leaves: some files, no index, its lock file, and git's own lock on the worktree.
  git(repo, "worktree", "add", "-q", "--no-checkout", "--lock", "-b", "factory/011-a", wt, "origin/main");
  write(wt, "README.md", "se");
  write(repo, ".git/worktrees/011-a/index.lock", "");
  const base = fakeAgent();
  const { agent } = fakeAgent({ round: async (job) => (assert.equal(git(job.worktree, "status", "--short"), ""), base.agent.round(job)) });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assertClean(repo, "011-a", false);
});

test("a worktree the user locked keeps its uncommitted work", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  git(repo, "worktree", "add", "-q", "--lock", "-b", "factory/011-a", wt, "origin/main");
  write(wt, "src/mine.ts", "x\n");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.ok(onOrigin("src/mine.ts"));
});

test("an item named like one of the program's own files in .zunft/state resumes, and the file stays", async (t) => {
  for (const name of ["usage", "lock", "log", "worktrees"]) {
    const { repo } = setUp(t, undefined, { [`.brain/queue/${name}.md`]: item("Build it") });
    const record = JSON.stringify({ five_hour: { utilization: 0.1, resetsAt: 1, status: "allowed" } });
    write(repo, ".zunft/state/usage", record);
    await assert.rejects(run(repo, fakeAgent({ review: async () => Promise.reject(new Paused("paused: usage")) }).agent, { item: name }), Paused);
    const { agent, calls } = fakeAgent();
    assert.match(await run(repo, agent, { item: name }), new RegExp(`^${name} shipped`));
    assert.equal(builds(calls).length, 0, `${name}: carried on at the review`);
    assert.equal(readFileSync(join(repo, ".zunft/state/usage"), "utf8"), record);
    assertClean(repo, name, false);
  }
});

test("the usage record an older zunft left in usage.json stops no run", async (t) => {
  const { repo } = setUp(t);
  write(repo, ".zunft/state/usage.json", '{"utilization":0.9,"resetsAt":1,"status":"allowed"}');
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.equal(existsSync(join(repo, ".zunft/state/usage.json")), false);
});

test("a checkout of main that a killed run left, in whatever state, stops no later run and goes with it", async (t) => {
  for (const spoil of [() => undefined, (d: string) => rmSync(join(d, ".git")), (d: string) => git(d, "worktree", "lock", d)]) {
    const { repo } = setUp(t);
    const left = join(repo, ".zunft/state/worktrees/.main");
    git(repo, "worktree", "add", "-q", "--detach", left, "origin/main");
    spoil(left);
    assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
    assertClean(repo, "011-a", false);
  }
});

test("a build that passes off its branch is rejected, and its commits ship once they are on the branch", async (t) => {
  for (const off of [["--detach"], ["-b", "feat/mine"]]) {
    const { repo, onOrigin } = setUp(t);
    const told: (string | null)[] = [];
    const { agent } = fakeAgent({
      round: async (job) => {
        told.push(job.rejected);
        if (told.length > 1) git(job.worktree, "checkout", "-q", "-B", "factory/011-a");
        else (git(job.worktree, "checkout", "-q", ...off), commit(job.worktree, "src/off.ts"));
        return PASS;
      },
    });
    assert.match(await run(repo, agent), /^011-a shipped/);
    assert.deepEqual(told, [null, "the worktree is not on factory/011-a: put your commits on that branch and check it out"]);
    assert.ok(onOrigin("src/off.ts"));
  }
});

test("a stuck item's commits made off its branch stay in its worktree, which the note names, and a requeue carries on there", async (t) => {
  const { repo, onOrigin, pushElsewhere } = setUp(t);
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  const { agent } = fakeAgent({ round: async (job) => (git(job.worktree, "checkout", "-q", "--detach"), commit(job.worktree, "src/off.ts"), { status: "needs-approval", cause: "no" }) });
  const why = "no; commits off the branch are in .zunft/state/worktrees/011-a";
  assert.equal(await run(repo, agent), `011-a stuck at build: ${why}`);
  assert.ok(onOrigin(".brain/backlog.md")!.includes(`(stuck: ${why}; branch factory/011-a)`));
  assert.ok(onOrigin(`.brain/journal/${TODAY}.md`)!.includes(`011-a stuck at build: ${why}\n`));
  assert.ok(existsSync(join(wt, "src/off.ts")));
  pushElsewhere(".brain/queue/011-a.md", item("Build A"));
  assert.match(await run(repo, fakeAgent({ round: async (job) => (git(job.worktree, "checkout", "-q", "-B", "factory/011-a"), PASS) }).agent), /^011-a shipped/);
  assert.ok(onOrigin("src/off.ts"));
  assertClean(repo, "011-a", false);
});

test("a stuck item whose worktree stands elsewhere, with nothing only there, leaves no worktree", async (t) => {
  for (const where of ["origin/main", "factory/011-a"]) {
    const { repo, onOrigin, pushElsewhere } = setUp(t);
    const { agent } = fakeAgent({
      round: async (job) => {
        commit(job.worktree, "src/w.ts");
        pushElsewhere("other.md", "x\n");
        git(job.worktree, "fetch", "-q", "origin");
        git(job.worktree, "checkout", "-q", "--detach", where);
        return { status: "needs-approval", cause: "no" };
      },
    });
    assert.equal(await run(repo, agent), "011-a stuck at build: no");
    assert.match(onOrigin(".brain/backlog.md")!, /\(stuck: no; branch factory\/011-a\)/);
    assertClean(repo, "011-a", true);
  }
});

test("a reviewer that moves the worktree or the branch changes nothing for the next build", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const base = fakeAgent();
  const seen: boolean[] = [];
  let reviews = 0;
  const { agent } = fakeAgent({
    round: async (job) => {
      seen.push(existsSync(join(job.worktree, "src/011-a-1.ts")));
      assert.equal(git(job.worktree, "branch", "--show-current"), "factory/011-a");
      assert.equal(existsSync(join(job.worktree, "by-reviewer.ts")), false);
      return base.agent.round(job);
    },
    review: async (job) => {
      if (job.reviewer !== "code-review") return { status: "done", findings: [] };
      commit(job.worktree, "by-reviewer.ts");
      git(job.worktree, "checkout", "-q", job.from);
      return { status: "done", findings: ++reviews === 1 ? [finding()] : [] };
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(seen, [false, true]);
  for (const path of ["src/011-a-1.ts", "src/011-a-2.ts"]) assert.ok(onOrigin(path), path);
});

test("a review cut off with the worktree moved reviews and ships the branch on the next run", async (t) => {
  const { repo, onOrigin } = setUp(t);
  await assert.rejects(run(repo, fakeAgent({ review: async () => Promise.reject(new Paused("paused: usage")) }).agent), Paused);
  git(join(repo, ".zunft/state/worktrees/011-a"), "checkout", "-q", "--detach", "origin/main"); // what a reviewer killed at the base leaves
  const { agent } = fakeAgent({ review: async (job) => (assert.ok(existsSync(join(job.worktree, "src/011-a-1.ts"))), { status: "done", findings: [] }) });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.ok(onOrigin("src/011-a-1.ts"));
});

test("a baseline killed halfway runs again on the next start, whatever it left in the worktree", async (t) => {
  const { repo } = setUp(t, { ci: [ci("f.writeFileSync('report.txt','x');f.writeFileSync('README.md','ci');process.exit(1)")] });
  const killed = once("discard", async () => Promise.reject(new Error("killed in the baseline")));
  const { agent, calls } = fakeAgent();
  await assert.rejects(run(repo, agent, { item: "011-a" }, killed), /killed in the baseline/);
  await assert.rejects(run(repo, agent), /^Error: red baseline: CI failed/);
  assert.deepEqual(calls, [], "no build ran on a red main");
  assertClean(repo, "011-a", false);
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")), ["worktrees"]);
});

test("a stuck item whose worktree the builder broke is noted without a claim about commits", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({ round: async (job) => (rmSync(join(job.worktree, ".git")), { status: "needs-approval", cause: "no" }) });
  assert.equal(await run(repo, agent), "011-a stuck at build: no");
  assert.match(onOrigin(".brain/backlog.md")!, /\(stuck: no; branch factory\/011-a\)/);
});

test("an item withdrawn after its ship was cut off before the commit is stuck, not shipped, and keeps its branch", async (t) => {
  const inRebase = (...how: string[]) => async (dir: string, onto: string) => {
    assert.throws(() => git(dir, "rebase", "-q", ...how, onto));
    // What a kill before the first commit is replayed leaves: main checked out, nothing staged.
    git(dir, "reset", "-q", "--hard", onto);
    throw new Error("killed");
  };
  for (const [step, theirs, killed] of [
    ["squash", "other.md", once("addAll", async () => Promise.reject(new Error("killed")))],
    ["rebase", "other.md", once("rebase", inRebase("--exec", "git definitely-not-a-git-command"))],
    ["rebase with the apply backend, in a conflict", "src/011-a-1.ts", once("rebase", inRebase("--apply"))],
  ] as const) {
    const { repo, log, pushElsewhere, removeElsewhere } = setUp(t);
    const { agent } = fakeAgent({ review: async (job) => (job.reviewer === "code-review" && pushElsewhere(theirs, "x\n"), { status: "done", findings: [] }) });
    await assert.rejects(run(repo, agent, { item: "011-a" }, killed), /^Error: killed$/, step);
    removeElsewhere(".brain/queue/011-a.md");
    const told: string[] = [];
    const tracker: Tracker = { ...backlog, markShipped: async (_d, i) => void told.push(i.name) };
    assert.equal(await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, tracker), "011-a stuck at ship: its queue file is gone from origin/main", step);
    assert.deepEqual(told, []);
    assert.equal(log().length, 2);
    assert.ok(git(repo, "show", "factory/011-a:src/011-a-1.ts"));
    assertClean(repo, "011-a", true);
  }
});

test("a main that moves during the ship, fetched by someone else, keeps its new commit", async (t) => {
  const { repo, log, onOrigin, pushElsewhere } = setUp(t);
  const moved = once("rebase", async (dir, onto) => {
    assert.equal(onto, git(repo, "rev-parse", "origin/main"), "the commit, which no fetch moves");
    const rebased = await gitOps.rebase(dir, onto);
    pushElsewhere("theirs.txt", "important\n");
    git(repo, "fetch", "-q", "origin");
    return rebased;
  });
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, moved), /^011-a shipped/);
  assert.equal(onOrigin("theirs.txt"), "important");
  assert.deepEqual(log(), ["Build A", "elsewhere: theirs.txt"]);
});

test("a ship commit git refuses is stuck with git's message, keeping the branch", async (t) => {
  const empty = setUp(t);
  const base = fakeAgent();
  const { agent } = fakeAgent({ round: base.agent.round, ship: async () => ({ commitSubject: "", commitBody: "", learned: "l" }) });
  assert.equal(await run(empty.repo, agent), "011-a stuck at ship: commit refused: git commit -q -m : Aborting commit due to empty commit message.");
  assertClean(empty.repo, "011-a", true);
  const hooked = setUp(t);
  const hook = join(hooked.repo, ".git/hooks/commit-msg");
  write(hooked.repo, ".git/hooks/commit-msg", `#!/bin/sh\ncase "$(cat "$1")" in "Build A"*) echo "${"x".repeat(400)} no ticket" >&2; exit 1;; esac\n`);
  chmodSync(hook, 0o755);
  const closing = await run(hooked.repo, fakeAgent().agent);
  assert.match(closing, /^011-a stuck at ship: commit refused: x+ no ticket$/);
  assert.equal(closing.length, "011-a stuck at ship: commit refused: ".length + 300);
  assert.deepEqual(hooked.log(), ["chore: stuck 011-a"]);
});

test("a ticket's text reaches the tracker as one line, without a credential", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const summary = "the retry\n  has no cap, see sk-" + "ant-" + "api03-abc";
  const { agent } = fakeAgent({ review: async () => ({ status: "done", findings: [finding({ tag: "old-bug", summary })] }) });
  assert.match(await run(repo, agent), /shipped/);
  assert.ok(onOrigin(".brain/backlog.md")!.includes("- [ ] Defect: the retry has no cap, see sk-" + "ant *** (src/011-a-1.ts, "));
});

const stepLines = (repo: string, name = "011-a") => readFileSync(join(repo, ".zunft/state/log", name, "steps.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("steps.jsonl holds the item as picked and one line per decision, with CI's output and the closing line", async (t) => {
  const { repo } = setUp(t, { ci: [ci("console.log('ran')"), ci("process.exit(f.existsSync('src/011-a-1.ts')&&!f.existsSync('src/011-a-2.ts')?1:0)")] });
  const { agent } = fakeAgent();
  const now = () => Date.parse("2026-12-14T08:00:00Z");
  const closing = await run(repo, agent, { item: "011-a" }, gitOps, backlog, { now });
  const lines = stepLines(repo);
  assert.deepEqual(lines.map((l) => [l.step, l.next]), [[null, "build"], ["build", "build"], ["build", "review"], ["review", "ship"], ["ship", null]]);
  assert.equal(lines[0].at, "2026-12-14T08:00:00.000Z");
  assert.equal(lines[0].item.title, "Build A");
  assert.deepEqual(lines[1].ci.map((c: { ok: boolean }) => c.ok), [true, false]);
  assert.equal(lines[1].ci[0].output, "ran\n");
  assert.match(lines[1].rejected, /^CI failed: /);
  assert.equal(lines[2].rejected, undefined);
  assert.equal(lines[3].ci, undefined, "a review runs no CI");
  assert.equal(lines[4].ci.length, 2, "the ship runs it once more");
  assert.deepEqual(lines.map((l) => l.closing), [undefined, undefined, undefined, undefined, closing]);
});

test("an item that cannot be read leaves its closing line in steps.jsonl too", async (t) => {
  const { repo } = setUp(t, undefined, { ".brain/queue/010-bad.md": "no title\n" });
  const closing = await run(repo, fakeAgent().agent, { item: "010-bad" });
  const [line] = stepLines(repo, "010-bad");
  assert.deepEqual([line.step, line.next, line.closing], [null, null, closing]);
  assert.match(line.item.error, /^line 1/);
});
