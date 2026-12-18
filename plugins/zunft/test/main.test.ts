// The behaviour test: the whole loop on a temp repo with a bare origin, every agent step played by a scripted fake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent, Finding, ReviewReport, RoundReport } from "../src/agent.ts";
import { gitOps, type Git } from "../src/git.ts";
import { main, type Deps, type Target } from "../src/main.ts";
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
  git(root, "clone", "-q", origin, seed);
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
  git(root, "clone", "-q", origin, repo);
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
    reviewersInstalled: async () => true,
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
    ship: async (job) => ({ commitSubject: `${job.item.title}`, commitBody: "What shipped.", learned: "Learned a thing." }),
    ...over,
  };
  return { agent, calls };
}

const run = (repo: string, agent: Agent, target: Target = { item: "011-a" }, git: Git = gitOps, tracker: Tracker = backlog, extra: Partial<Deps> = {}) =>
  main({ agent, git, tracker, repo, today: () => TODAY, ...extra }, target);

const finding = (over: Partial<Finding> = {}): Finding => ({
  reviewer: "code-review",
  severity: "Important",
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

test("review findings go back to the builder, and the next review reads the whole branch again", async (t) => {
  const { repo, log, onOrigin, seedSha } = setUp(t);
  let reviews = 0;
  const base = fakeAgent();
  const { agent, calls } = fakeAgent({
    round: base.agent.round,
    review: async (job) => {
      calls.push({ step: "review", detail: { from: job.from } });
      return { status: "done", findings: ++reviews <= 2 && job.reviewer === "code-review" ? [finding()] : [] };
    },
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.deepEqual(builds(base.calls), [{ findings: [], rejected: null }, { findings: [finding()], rejected: null }]);
  assert.deepEqual(calls.map((c) => (c.detail as { from: string }).from), [seedSha, seedSha, seedSha, seedSha]);
  assert.deepEqual(log(), ["Build A"]);
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 2 builds, shipped$/);
});

test("Minor findings and follow-ups send nothing back", async (t) => {
  const { repo } = setUp(t);
  const { agent, calls } = fakeAgent({
    review: async () => ({ status: "done", findings: [finding({ severity: "Minor" }), finding({ tag: "follow-up" })] }),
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
  assert.deepEqual(log(), ["Stuck: 011-a"]);
  assertClean(repo, "011-a", true);
});

test("a stuck item leaves its note and keeps its branch, and main holds no work", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { agent } = fakeAgent({
    round: async (job) => (await fakeAgent().agent.round(job), { status: "needs-approval", cause: "the plan cannot be met as written" }),
  });
  const summary = await run(repo, agent);
  assert.equal(summary, "011-a stuck at build: the plan cannot be met as written");
  assert.deepEqual(log(), ["Stuck: 011-a"]);
  assert.equal(git(repo, "log", "-1", "--format=%B", "origin/main"), "Stuck: 011-a", "the note's commit has no body");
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
  const { agent, calls } = fakeAgent({ review: async (job) => ({ status: "done", findings: job.reviewer === "code-review" ? [finding()] : [] }) });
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

test("each step prints one line", async (t) => {
  const { repo } = setUp(t);
  const lines: string[] = [];
  let reviews = 0;
  const { agent } = fakeAgent({ review: async (job) => ({ status: "done", findings: ++reviews <= 2 && job.reviewer === "code-review" ? [finding()] : [] }) });
  await run(repo, agent, { item: "011-a" }, gitOps, backlog, { say: (l) => lines.push(l) });
  assert.deepEqual(lines, ["011-a build -> review", "011-a review -> build", "011-a build -> review", "011-a review -> ship", "011-a ship -> end"]);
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
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")).filter((f) => f !== "worktrees"), [], "no state or lock left");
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
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }), "no .zunft/config.json on origin/main");
  assert.deepEqual(log(), []);
});


test("a second run refuses while the lock is held", async (t) => {
  const { repo } = setUp(t);
  write(repo, ".zunft/state/lock", String(process.pid));
  assert.equal(await run(repo, fakeAgent().agent), `locked: pid ${process.pid} holds .zunft/state/lock`);
});


test("no reviewer installed closes before picking", async (t) => {
  const { repo, log } = setUp(t);
  assert.equal(await run(repo, fakeAgent({ reviewersInstalled: async () => false }).agent), "no reviewer installed");
  assert.deepEqual(log(), []);
});


test("a malformed config on origin/main closes with its error", async (t) => {
  const { repo } = setUp(t, { apiKey: "x" });
  assert.equal(await run(repo, fakeAgent().agent), 'config.json: unknown key "apiKey"');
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
  assert.deepEqual(log(), ["Stuck: 011-a", "elsewhere: README.md"]);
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
  const refusing: Git = { ...gitOps, push: async (dir) => (dir.endsWith("011-a") ? (tries++, false) : gitOps.push(dir)) };
  const summary = await run(repo, fakeAgent().agent, { item: "011-a" }, refusing);
  assert.equal(summary, "011-a stuck at ship: push rejected 3 times");
  assert.equal(tries, 3);
  assert.deepEqual(log(), ["Stuck: 011-a"]);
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
    review: async (job) => {
      if (job.reviewer === "code-review") {
        removeElsewhere(".brain/queue/011-a.md");
        git(job.worktree, "fetch", "-q", "origin");
        git(job.worktree, "merge", "-q", "--no-edit", "origin/main");
      }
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
  assert.deepEqual(log(), ["Stuck: 011-a"]);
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
  await assert.rejects(run(repo, fakeAgent().agent), (e: Error) => e.message === `011-a: stale worktree ${stale} refuses removal`);
  assert.ok(existsSync(join(stale, "dirty.txt")));
});


test("follow-up findings are filed in the ship commit", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { agent } = fakeAgent({
    review: async () => ({ status: "done", findings: [finding({ tag: "follow-up", summary: "the retry has no cap" })] }),
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.deepEqual(log(), ["Build A"]);
  assert.match(onOrigin(".brain/backlog.md")!, /the retry has no cap: src\/011-a-1\.ts:1 \(Important follow-up, code-review, item 011-a\)/);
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
  const lying: Git = { ...gitOps, push: async (dir) => dir.endsWith("011-a") || gitOps.push(dir) };
  const summary = await main({ agent: fakeAgent().agent, git: lying, tracker, repo, today: () => TODAY }, { item: "011-a" });
  assert.match(summary, /^011-a stuck at ship: pushed [0-9a-f]+ is missing from origin\/main$/);
  assert.deepEqual(shipped, []);
});


test("a stuck note rejected three times fails the run", async (t) => {
  const { repo } = setUp(t);
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no" }) });
  const refusing: Git = { ...gitOps, push: async () => false };
  await assert.rejects(run(repo, agent, { item: "011-a" }, refusing), /^Error: Stuck: 011-a: push rejected 3 times$/);
});


test("a stuck note holding a credential is refused", async (t) => {
  const { repo, log } = setUp(t);
  const token = "sk-" + "ant-" + "api03-abc";
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: `saw ${token}` }) });
  await assert.rejects(run(repo, agent), /^Error: Stuck: 011-a: the staged diff holds a credential; commit refused$/);
  assert.deepEqual(log(), []);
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
  assert.deepEqual(log(), ["Stuck: 011-a"]);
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


test("a resumed item whose queue file turned malformed stops the run", async (t) => {
  const { repo, pushElsewhere } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => {
      throw new Error("the agent died");
    },
  });
  await assert.rejects(run(repo, agent), /the agent died/);
  pushElsewhere(".brain/queue/011-a.md", "not an item\n");
  await assert.rejects(run(repo, agent), /^Error: 011-a: the item is gone from origin\/main or malformed$/);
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
  assert.equal(await run(repo, agent), "config.json must be an object");
});


test("usage at the threshold pauses before the next item, leaving everything as it was", async (t) => {
  const { repo, log } = setUp(t);
  const resetsAt = Date.parse("2026-12-14T12:00:00Z") / 1000;
  write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "five_hour", utilization: 0.9, resetsAt, status: "allowed_warning" }));
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const builds: string[] = [];
  const watched = fakeAgent({ round: async (job) => (builds.push(job.item.name), { status: "pass", cause: "none" }) }).agent;
  await assert.rejects(run(repo, watched, { auto: true }, gitOps, backlog, { now }), (e) => e instanceof Paused && e.message === "paused: usage five_hour at 90%, resets 2026-12-14T12:00:00.000Z");
  assert.deepEqual(log(), []);
  assert.deepEqual(builds, [], "paused before the pick");
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")), ["usage.json"]);
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false);
  const later = () => Date.parse("2026-12-14T12:00:01Z");
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }, gitOps, backlog, { now: later }), "queue empty", "usage.json is no item's state");
});


test("usage that crosses the threshold mid-item pauses before the next round, which a rerun resumes", async (t) => {
  const { repo } = setUp(t);
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const { agent, calls } = fakeAgent({
    round: async (job) => {
      calls.push({ step: "round" });
      write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "seven_day", utilization: 0.8, resetsAt: now() / 1000 + 60, status: "allowed" }));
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
  const over = (at: number) => write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "seven_day", utilization: 0.9, resetsAt: at / 1000 + 60, status: "allowed" }));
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

test("a worktree an earlier run left at the item's path is kept, with its uncommitted work", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const wt = join(repo, ".zunft/state/worktrees/011-a");
  git(repo, "worktree", "add", "-q", "-b", "factory/011-a", wt, "origin/main");
  write(wt, "src/left.ts", "export const l = 1;\n");
  assert.match(await run(repo, fakeAgent().agent), /^011-a shipped/);
  assert.ok(onOrigin("src/left.ts"));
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
      if (crash && path.endsWith("worktrees/011-a")) {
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
