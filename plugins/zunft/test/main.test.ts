// The behaviour test: the whole loop on a temp repo with a bare origin, every agent step played by a scripted fake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent, Finding, ReviewReport, RoundReport } from "../src/agent.ts";
import { gitOps, type Git } from "../src/git.ts";
import { main, resumed, type Deps, type Target } from "../src/main.ts";
import type { Gh } from "../src/trackers/github.ts";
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
  write(seed, ".brain/capabilities.md", "# Capabilities\n\n- 2026-12-13: an older capability\n");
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

/** A builder that commits one file per round and passes, reviewers that find nothing, a Beschau that agrees. */
function fakeAgent(over: Partial<Agent> = {}) {
  const calls: Calls = [];
  let passed = 10;
  const agent: Agent = {
    reviewersInstalled: async () => true,
    baseline: async () => ({ status: "ready" }),
    round: async (job): Promise<RoundReport> => {
      calls.push({ step: "round", detail: { fixRound: job.fixRound, findings: job.findings, veto: job.veto } });
      job.watch.skills.push("mattpocock-skills:tdd", "mattpocock-skills:diagnosing-bugs");
      write(job.worktree, `src/${job.item.name}-${calls.length}.ts`, "export const x = 1;\n");
      git(job.worktree, "add", "-A");
      git(job.worktree, "commit", "-qm", `round ${calls.length}`);
      return { status: "pass", cause: "none", suite: { passed: ++passed, total: passed } };
    },
    review: async (job): Promise<ReviewReport> => {
      calls.push({ step: "review", detail: { reviewer: job.reviewer, from: job.from } });
      return { status: "done", findings: [] };
    },
    beschau: async () => ({ inScope: true, reason: "in scope" }),
    ship: async (job) => ({
      commitSubject: `${job.item.title}`,
      commitBody: "What shipped.",
      capability: `${job.item.title} works`,
      learned: "Learned a thing.",
    }),
    rule: async () => ({ rule: false, why: "no" }),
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

function assertClean(repo: string, name: string, branchKept: boolean) {
  assert.equal(existsSync(join(repo, ".zunft/state", `${name}.json`)), false, "state file removed");
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false, "lock released");
  assert.equal(git(repo, "worktree", "list").split("\n").length, 1, "only the main worktree is left");
  assert.equal(git(repo, "branch", "--list", `factory/${name}`) !== "", branchKept, "branch kept or deleted");
  assert.equal(git(repo, "status", "--short"), "", "the checkout is clean: .zunft/state/ is excluded");
}

test("a clean item ships as one commit on origin/main, with the queue file gone and the brain lines written", async (t) => {
  const { repo, onOrigin, log, seedSha } = setUp(t);
  const { agent, calls } = fakeAgent();
  const shipped: string[] = [];
  const tracker: Tracker = { ...backlog, markShipped: async (dir, it, sha) => (shipped.push(`${it.name} ${sha}`), backlog.markShipped(dir, it, sha)) };
  const summary = await run(repo, agent, { item: "011-a" }, gitOps, tracker);
  assert.match(summary, /^011-a shipped at [0-9a-f]+$/);
  assert.deepEqual(shipped, [`011-a ${git(repo, "rev-parse", "origin/main")}`]);
  assert.match(readFileSync(join(repo, ".git/info/exclude"), "utf8"), /^\.zunft\/state\/$/m);
  assert.deepEqual(
    calls.filter((c) => c.step === "review").map((c) => (c.detail as { from: string }).from),
    [seedSha, seedSha],
    "a first-pass review reads the whole change from the merge-base",
  );
  assert.deepEqual(calls.filter((c) => c.step === "round").map((c) => (c.detail as { findings: Finding[] }).findings), [[]]);
  assert.deepEqual(log(), ["Build A"]);
  assert.equal(git(repo, "log", "-1", "--format=%B", "origin/main").trim(), "Build A\n\nWhat shipped.");
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
  assert.ok(onOrigin(".brain/queue/012-b.md"));
  assert.ok(onOrigin("src/011-a-1.ts"));
  assert.equal(
    onOrigin(".brain/capabilities.md"),
    "# Capabilities\n\n- 2026-12-14: Build A works\n- 2026-12-13: an older capability",
  );
  assert.equal(
    onOrigin(`.brain/journal/${TODAY}.md`),
    `# ${TODAY}\n\n## Build A\nLearned a thing.\nfactory: 1 rounds, 0 fix rounds, review first pass`,
  );
  assert.deepEqual(
    calls.filter((c) => c.step === "review").map((c) => (c.detail as { reviewer: string }).reviewer),
    ["mattpocock-skills:code-review", "code-review"],
  );
  assertClean(repo, "011-a", false);
  assert.match(git(repo, "rev-parse", "--git-path", "info/exclude"), /exclude/);
});

test("one fix round, then ship", async (t) => {
  const { repo, log, onOrigin, seedSha } = setUp(t);
  let reviews = 0;
  const heads: string[] = [];
  const beschauFrom: string[] = [];
  const base = fakeAgent();
  const { agent, calls } = fakeAgent({
    round: async (job) => {
      const report = await base.agent.round(job);
      calls.push(base.calls.at(-1)!);
      heads.push(git(job.worktree, "rev-parse", "HEAD"));
      return report;
    },
    beschau: async (job) => (beschauFrom.push(job.from), { inScope: true, reason: "ok" }),
    review: async (job) => {
      reviews++;
      calls.push({ step: "review", detail: { reviewer: job.reviewer, from: job.from } });
      return { status: "done", findings: reviews <= 2 && job.reviewer === "code-review" ? [finding()] : [] };
    },
  });
  // The first pass has two reviewers; the fix check reruns only the one with a fix finding.
  const summary = await run(repo, agent);
  assert.match(summary, /shipped/);
  const rounds = calls.filter((c) => c.step === "round").map((c) => c.detail as { fixRound: number; findings: Finding[] });
  assert.deepEqual(rounds.map((r) => r.fixRound), [0, 1]);
  assert.deepEqual(rounds[1].findings, [finding()]);
  const reviewers = calls.filter((c) => c.step === "review").map((c) => (c.detail as { reviewer: string }).reviewer);
  assert.deepEqual(reviewers, ["mattpocock-skills:code-review", "code-review", "code-review"]);
  // The fix round's Beschau and fix check read only what the fix round wrote, from the head noted on entering it.
  const froms = calls.filter((c) => c.step === "review").map((c) => (c.detail as { from: string }).from);
  assert.deepEqual(froms, [seedSha, seedSha, heads[0]]);
  assert.deepEqual(beschauFrom, [seedSha, heads[0]]);
  assert.deepEqual(log(), ["Build A"]);
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 1 rounds, 1 fix rounds, review fix check$/);
});

test("a stuck item leaves its note and keeps its branch, and main holds no work", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => ({ status: "needs-approval", cause: "the plan cannot be met as written", suite: { passed: 1, total: 2 } }),
  });
  const summary = await run(repo, agent);
  assert.equal(summary, "011-a stuck at round: the plan cannot be met as written");
  assert.equal(log().length, 1);
  assert.equal(git(repo, "log", "-1", "--format=%B", "origin/main"), "Stuck: 011-a");
  assert.equal(onOrigin(".brain/queue/011-a.md"), null);
  assert.equal(
    onOrigin(".brain/backlog.md"),
    "# Backlog\n\n- [ ] Build A (stuck: the plan cannot be met as written; branch factory/011-a)\n- [ ] an older line",
  );
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /factory: 1 rounds, 0 fix rounds, stuck at round$/);
  assert.equal(onOrigin("src/011-a-1.ts"), null);
  assertClean(repo, "011-a", true);
});

test("a ruling requeues the item with ruled: and resume:", async (t) => {
  const withPlan = "# Build A\nkind: feature\ndone when: green\nspec: none\nplan: p.md\nsource: backlog\n\nBody.\n";
  const { repo, onOrigin } = setUp(t, undefined, { ".brain/queue/011-a.md": withPlan });
  const rulings: unknown[] = [];
  const open = ["src/011-a-1.ts:1 breaks the spec", "src/011-a-1.ts:2 also"];
  const { agent, calls } = fakeAgent({
    review: async () => ({ status: "done", findings: [finding({ reviewer: "code-review" })] }),
    rule: async (job) => {
      rulings.push(job);
      return { rule: true, ruling: "fix it the reviewer's way", openFindings: open, followUps: [] };
    },
  });
  const summary = await run(repo, agent);
  assert.equal(summary, "011-a requeued with a ruling");
  assert.equal(rulings.length, 1);
  const { item: ruledItem, config: _, repo: cwd, ...asked } = rulings[0] as { item: { name: string }; config: unknown; repo: string };
  assert.equal(ruledItem.name, "011-a");
  assert.equal(cwd, repo, "the ruling runs in the repo's checkout");
  assert.deepEqual(asked, {
    why: "repeated fix findings: src/011-a-1.ts:1 breaks the spec (code-review)",
    findings: [finding(), finding()], // the fake gives every reviewer the same finding
  });
  const requeued = onOrigin(".brain/queue/011-a.md")!;
  const head = git(repo, "rev-parse", "factory/011-a");
  assert.equal(
    requeued,
    "# Build A\nkind: feature\ndone when: green\nspec: none\nplan: p.md\nsource: backlog\n" +
      `resume: ${head}; src/011-a-1.ts:1 breaks the spec; src/011-a-1.ts:2 also\nruled: schaumeister\n\n` +
      "Schaumeister ruling (2026-12-14): fix it the reviewer's way\n\nBody.",
  );
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /\n## Build A\n011-a stuck at fixCheck: repeated fix findings: /);
  assert.doesNotMatch(onOrigin(".brain/backlog.md")!, /stuck/);
  assertClean(repo, "011-a", true);

  // The next run resumes at the fix round on the kept branch, and a second stuck gets the note, not a ruling.
  const before = calls.length;
  const second = await run(repo, agent);
  assert.match(second, /^011-a stuck at fixCheck: repeated fix findings/);
  const resumedRounds = calls.slice(before).filter((c) => c.step === "round");
  assert.deepEqual(resumedRounds.map((c) => (c.detail as { fixRound: number }).fixRound), [1]);
  assert.deepEqual((resumedRounds[0].detail as { findings: Finding[] }).findings, open.map(resumed));
  assert.equal(rulings.length, 1);
  assert.match(onOrigin(".brain/backlog.md")!, /ruled once by schaumeister; branch factory\/011-a\)/);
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
  assert.deepEqual(state.at, { step: "round" });
  assert.equal(state.worktree, join(repo, ".zunft/state/worktrees/011-abc"));
  assert.deepEqual(state.records, []);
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
      job.watch.skills.push("mattpocock-skills:tdd");
      write(job.worktree, ".env", `KEY=${token}\n`);
      git(job.worktree, "add", "-A");
      git(job.worktree, "commit", "-qm", "oops");
      return { status: "pass", cause: "none", suite: { passed: 1, total: 1 } };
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
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }), "no .zunft/config.json");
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
      job.watch.skills.push("mattpocock-skills:tdd");
      write(job.worktree, "README.md", "ours\n");
      git(job.worktree, "commit", "-qam", "ours");
      return { status: "pass", cause: "none", suite: { passed: 1, total: 1 } };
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
  assert.equal(git(repo, "show", "origin/main:.brain/capabilities.md").split("Build A works").length, 2);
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

test("the watch's saves never overlap: many at once all land, the last one winning", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const { agent } = fakeAgent({
    round: async (job) => {
      await Promise.all(Array.from({ length: 20 }, (_, i) => ((job.watch.denials = i), job.watch.save())));
      job.watch.denials = 0;
      const saved = JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8"));
      assert.equal(saved.denials, 19);
      return base.agent.round(job);
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
});

test("a red CI at ship is stuck with the failing command", async (t) => {
  const failsOnJournal = `node -e "process.exit(require('fs').existsSync('.brain/journal') ? 1 : 0)"`;
  const { repo, log } = setUp(t, { ci: [failsOnJournal] });
  const summary = await run(repo, fakeAgent().agent);
  assert.match(summary, /^011-a stuck at ship: CI failed: node -e/);
  assert.deepEqual(log(), ["Stuck: 011-a"]);
});

test("a pass with a red CI does not count: three of them are stuck on no progress", async (t) => {
  const { repo } = setUp(t, { ci: ["git definitely-not-a-git-command"] });
  const { agent, calls } = fakeAgent();
  assert.match(await run(repo, agent), /^011-a stuck at round: 3 rounds in a row passed no more tests/);
  assert.equal(calls.filter((c) => c.step === "round").length, 3);
});

test("a red baseline files 000-red-suite and leaves the item queued; the defect is built first on a red suite", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  let red = true;
  const base = fakeAgent();
  const { agent } = fakeAgent({
    baseline: async () => (red ? { status: "red-baseline", cause: "test/a.test.ts fails" } : { status: "ready" }),
    round: async (job) => {
      red = false;
      return base.agent.round(job);
    },
  });
  assert.equal(await run(repo, agent), "red baseline: filed 000-red-suite: test/a.test.ts fails");
  assert.match(onOrigin(".brain/queue/000-red-suite.md")!, /^kind: defect$/m);
  assert.ok(onOrigin(".brain/queue/011-a.md"));
  assertClean(repo, "011-a", false);
  assert.equal(await run(repo, agent, { auto: true }), "queue empty");
  assert.deepEqual(log().reverse(), [
    "Defect 000-red-suite: the suite is red on main",
    "The suite is red on main",
    "Build A",
    "Build B",
  ]);
  assert.doesNotMatch(onOrigin(".brain/capabilities.md")!, /red on main/, "a defect ships no capability");
  assert.match(onOrigin(".brain/capabilities.md")!, /Build B works/);
});

test("a Beschau veto sends one more round with its reason", async (t) => {
  const { repo } = setUp(t);
  let vetoed = false;
  const { agent, calls } = fakeAgent({
    beschau: async () => (vetoed ? { inScope: true, reason: "ok" } : ((vetoed = true), { inScope: false, reason: "edits the CI config" })),
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  const vetoes = calls.filter((c) => c.step === "round").map((c) => (c.detail as { veto?: string }).veto);
  assert.deepEqual(vetoes, [null, "edits the CI config"]);
});

test("a malformed queue file is stuck with its parse error", async (t) => {
  const { repo, onOrigin } = setUp(t, undefined, { ".brain/queue/010-bad.md": "no title\n" });
  const summary = await run(repo, fakeAgent().agent, { item: "010-bad" });
  assert.match(summary, /^010-bad stuck at pick: line 1/);
  assert.equal(onOrigin(".brain/queue/010-bad.md"), null);
  assert.match(onOrigin(".brain/backlog.md")!, /- \[ \] \.brain\/queue\/010-bad\.md \(stuck: line 1/);
});

test("a stale worktree that refuses removal is stuck, and stays", async (t) => {
  const { repo } = setUp(t);
  const stale = join(temp(t), "stale");
  git(repo, "worktree", "add", "-q", "-b", "factory/011-a", stale, "origin/main");
  write(stale, "dirty.txt", "uncommitted\n");
  const summary = await run(repo, fakeAgent().agent);
  assert.equal(summary, `011-a stuck at recovery: stale worktree ${stale} refuses removal`);
  assert.ok(existsSync(join(stale, "dirty.txt")));
});

test("a ruling on no progress requeues without a resume line, so the whole change is reviewed again", async (t) => {
  const noSource = "# Build A\nkind: feature\ndone when: green\nspec: none\n\nBody.\n";
  const { repo, onOrigin } = setUp(t, undefined, { ".brain/queue/011-a.md": noSource });
  const { agent } = fakeAgent({
    round: async () => ({ status: "fail", cause: "stuck on X", suite: { passed: 1, total: 2 } }),
    rule: async () => ({ rule: true, ruling: "try Y", openFindings: ["src/a.ts:1 still open"], followUps: ["split X into its own item"] }),
  });
  assert.equal(await run(repo, agent), "011-a requeued with a ruling");
  assert.equal(
    onOrigin(".brain/queue/011-a.md"),
    "# Build A\nkind: feature\ndone when: green\nspec: none\nruled: schaumeister\n\nSchaumeister ruling (2026-12-14): try Y\n\nBody.",
  );
  assert.match(onOrigin(".brain/backlog.md")!, /- \[ \] split X into its own item: :0 \(Important follow-up, schaumeister, item 011-a\)/);
  assert.match(onOrigin(`.brain/journal/${TODAY}.md`)!, /stuck at round; ruled by schaumeister: try Y$/);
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

test("a resume line becomes a fix finding, keeping its file and line where it names them", () => {
  assert.deepEqual(resumed("src/a.ts:12 breaks it"), {
    reviewer: "resume",
    severity: "Important",
    tag: "fix",
    file: "src/a.ts",
    line: 12,
    summary: "breaks it",
  });
  assert.deepEqual(resumed("see src/a.ts:1 x"), { ...resumed("src/a.ts:12 breaks it"), file: "", line: 0, summary: "see src/a.ts:1 x" });
});

test("a multi-line stuck cause is one line in the note and the journal", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    round: async () => ({ status: "needs-approval", cause: " line one\n  line two\n", suite: { passed: 1, total: 2 } }),
  });
  await run(repo, agent);
  assert.match(onOrigin(".brain/backlog.md")!, /\(stuck: line one line two; branch factory\/011-a\)/);
  assert.equal(
    onOrigin(`.brain/journal/${TODAY}.md`),
    `# ${TODAY}\n\n## Build A\n011-a stuck at round: line one line two\nfactory: 1 rounds, 0 fix rounds, stuck at round`,
  );
});

test("a red CI names the last 300 characters of its output", async (t) => {
  const tail = "x".repeat(297) + "END";
  const loud = `node -e "if (require('fs').existsSync('.brain/journal')) { process.stdout.write('a' + 'x'.repeat(400) + 'END'); process.exit(1) }"`;
  const { repo } = setUp(t, { ci: [loud] });
  const summary = await run(repo, fakeAgent().agent);
  assert.ok(summary.endsWith(`: ${tail}`), summary);
});

test("a ship with no capability writes no capability line", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    ship: async (job) => ({ ...(await fakeAgent().agent.ship(job)), capability: null }),
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.equal(onOrigin(".brain/capabilities.md"), "# Capabilities\n\n- 2026-12-13: an older capability");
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
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no", suite: { passed: 0, total: 1 } }) });
  const refusing: Git = { ...gitOps, push: async () => false };
  await assert.rejects(run(repo, agent, { item: "011-a" }, refusing), /^Error: Stuck: 011-a: push rejected 3 times$/);
});

test("a fix check reruns only the reviewers with fix findings", async (t) => {
  const { repo } = setUp(t, { ci: ["git --version"], reviewers: ["a", "b", "c"] });
  let first = true;
  const { agent, calls } = fakeAgent({
    review: async (job) => {
      calls.push({ step: "review", detail: { reviewer: job.reviewer } });
      const found = first && job.reviewer !== "c";
      if (job.reviewer === "c") first = false;
      return { status: "done", findings: found ? [finding({ reviewer: job.reviewer, line: job.reviewer === "a" ? 1 : 2 })] : [] };
    },
  });
  assert.match(await run(repo, agent), /shipped/);
  const reviewers = calls.filter((c) => c.step === "review").map((c) => (c.detail as { reviewer: string }).reviewer);
  assert.deepEqual(reviewers, ["a", "b", "c", "a", "b"]);
});

test("a red baseline that finds 000-red-suite already filed pushes nothing more", async (t) => {
  const { repo, log } = setUp(t);
  const { agent } = fakeAgent({ baseline: async () => ({ status: "red-baseline", cause: "red" }) });
  assert.equal(await run(repo, agent), "red baseline: filed 000-red-suite: red");
  assert.equal(await run(repo, agent), "red baseline: filed 000-red-suite: red");
  assert.deepEqual(log(), ["Defect 000-red-suite: the suite is red on main"]);
});

test("a red baseline whose defect cannot be filed is stuck", async (t) => {
  const { repo } = setUp(t);
  const { agent } = fakeAgent({ baseline: async () => ({ status: "red-baseline", cause: "red" }) });
  const tracker: Tracker = {
    ...backlog,
    fileDefect: async () => {
      throw new Error("disk full");
    },
  };
  const summary = await run(repo, agent, { item: "011-a" }, gitOps, tracker);
  assert.equal(summary, "011-a stuck at baseline: red baseline, and filing 000-red-suite failed: red");
});

test("a stuck note holding a credential is refused", async (t) => {
  const { repo, log } = setUp(t);
  const token = "sk-" + "ant-" + "api03-abc";
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: `saw ${token}`, suite: { passed: 0, total: 1 } }) });
  await assert.rejects(run(repo, agent), /^Error: Stuck: 011-a: the staged diff holds a credential; commit refused$/);
  assert.deepEqual(log(), []);
});

test("a round that commits nothing still ships one commit", async (t) => {
  const { repo, log, onOrigin } = setUp(t);
  let passed = 0;
  const { agent } = fakeAgent({
    round: async (job) => (job.watch.skills.push("mattpocock-skills:tdd"), { status: "pass", cause: "none", suite: { passed: ++passed, total: passed } }),
  });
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
  const { agent } = fakeAgent({ round: async () => ({ status: "needs-approval", cause: "no", suite: { passed: 0, total: 1 } }) });
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the note's push/);
  assert.equal(await run(repo, agent), "011-a stuck at round: no");
  assert.equal(onOrigin(".brain/backlog.md"), "# Backlog\n\n- [ ] Build A (stuck: no; branch factory/011-a)\n- [ ] an older line");
  assert.deepEqual(log(), ["Stuck: 011-a"]);
  assertClean(repo, "011-a", true);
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

test("a crash after the requeue's push replays the requeue, never a stuck note", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the requeue's push");
      }
      return pushed;
    },
  };
  const rulings: unknown[] = [];
  const { agent } = fakeAgent({
    round: async () => ({ status: "fail", cause: "stuck on X", suite: { passed: 1, total: 2 } }),
    rule: async (job) => (rulings.push(job), { rule: true, ruling: "try Y", openFindings: [], followUps: ["split X"] }),
  });
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the requeue's push/);
  const requeued = onOrigin(".brain/queue/011-a.md");
  assert.equal(await run(repo, agent), "011-a requeued with a ruling");
  assert.equal(rulings.length, 1, "the Schaumeister rules once");
  assert.equal(onOrigin(".brain/queue/011-a.md"), requeued);
  assert.doesNotMatch(onOrigin(".brain/backlog.md")!, /stuck/);
  assert.deepEqual(log(), ["Requeue 011-a with the Schaumeister's ruling"]);
});

test("a requeue replayed after its item left main pushes nothing and does not throw", async (t) => {
  const { repo, log, removeElsewhere } = setUp(t);
  let crash = true;
  const crashing: Git = {
    ...gitOps,
    push: async (dir) => {
      const pushed = await gitOps.push(dir);
      if (crash) {
        crash = false;
        throw new Error("killed after the requeue's push");
      }
      return pushed;
    },
  };
  const { agent } = fakeAgent({
    round: async () => ({ status: "fail", cause: "stuck on X", suite: { passed: 1, total: 2 } }),
    rule: async () => ({ rule: true, ruling: "try Y", openFindings: [], followUps: ["split X"] }),
  });
  await assert.rejects(run(repo, agent, { item: "011-a" }, crashing), /killed after the requeue's push/);
  removeElsewhere(".brain/queue/011-a.md");
  assert.equal(await run(repo, agent), "011-a requeued with a ruling");
  assert.deepEqual(log(), ["elsewhere: removed .brain/queue/011-a.md", "Requeue 011-a with the Schaumeister's ruling"]);
  assertClean(repo, "011-a", true);
});

test("a defect item on a red suite is built without filing 000-red-suite", async (t) => {
  const defect = "# Fix other\nkind: defect\ndone when: green\nspec: none\n\nBody.\n";
  const { repo, log } = setUp(t, undefined, { ".brain/queue/000-other.md": defect });
  const { agent } = fakeAgent({ baseline: async () => ({ status: "red-baseline", cause: "red" }) });
  assert.match(await run(repo, agent, { item: "000-other" }), /^000-other shipped/);
  assert.deepEqual(log(), ["Fix other"]);
});

test("a ruling's open findings each stay one entry of the resume line", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const { agent } = fakeAgent({
    review: async () => ({ status: "done", findings: [finding()] }),
    rule: async () => ({ rule: true, ruling: "r", openFindings: ["src/a.ts:1 x; y\nz", "src/b.ts:2 w"], followUps: [] }),
  });
  assert.equal(await run(repo, agent), "011-a requeued with a ruling");
  const head = git(repo, "rev-parse", "factory/011-a");
  assert.match(onOrigin(".brain/queue/011-a.md")!, new RegExp(`^resume: ${head}; src/a.ts:1 x, y z; src/b.ts:2 w$`, "m"));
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

test("a veto in a fix round reruns it from the same noted head", async (t) => {
  const { repo, seedSha } = setUp(t);
  const heads: string[] = [];
  const beschauFrom: string[] = [];
  const base = fakeAgent();
  let reviews = 0;
  const { agent } = fakeAgent({
    round: async (job) => {
      const report = await base.agent.round(job);
      heads.push(git(job.worktree, "rev-parse", "HEAD"));
      return report;
    },
    beschau: async (job) => {
      beschauFrom.push(job.from);
      return beschauFrom.length === 2 ? { inScope: false, reason: "out of scope" } : { inScope: true, reason: "ok" };
    },
    review: async (job) => ({ status: "done", findings: ++reviews <= 2 && job.reviewer === "code-review" ? [finding()] : [] }),
  });
  assert.match(await run(repo, agent), /shipped/);
  assert.deepEqual(beschauFrom, [seedSha, heads[0], heads[0]]);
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

/** A fake `gh` whose latest run on main is `run`, with its jobs. */
function ghRun(run: object | null, jobs: object[] = []): { gh: Gh; asked: string[][] } {
  const asked: string[][] = [];
  const gh: Gh = async (_cwd, args) => {
    asked.push(args);
    if (args[0] === "run" && args[1] === "list") return JSON.stringify(run ? [run] : []);
    if (args[0] === "run" && args[1] === "view") return JSON.stringify({ jobs });
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { gh, asked };
}

const redRun = { conclusion: "failure", databaseId: 77, name: "test", headSha: "f00d" };
const redJobs = [
  { name: "pytest (ubuntu-latest)", conclusion: "success" },
  { name: "node (windows-latest)", conclusion: "failure" },
  { name: "node (ubuntu-latest)", conclusion: "failure" },
];

test("ci: a red run on main files 000-ci-<id> once, naming its first failing job", async (t) => {
  const { repo, onOrigin, log } = setUp(t);
  const { gh, asked } = ghRun(redRun, redJobs);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, backlog, { gh }), /^011-a shipped/);
  assert.deepEqual(asked[0], ["run", "list", "--branch", "main", "--limit", "1", "--json", "conclusion,databaseId,name,headSha"]);
  assert.deepEqual(asked[1], ["run", "view", "77", "--json", "jobs"]);
  assert.equal(
    onOrigin(".brain/queue/000-ci-77.md"),
    "# CI is red on main: test\nkind: defect\ndone when: the test workflow passes on main\nspec: none\n\nrun 77 at f00d failed in job node (windows-latest)",
  );
  assert.match(await run(repo, fakeAgent().agent, { item: "012-b" }, gitOps, backlog, { gh }), /^012-b shipped/);
  assert.deepEqual(log().reverse(), ["Defect 000-ci-77: CI is red on main", "Build A", "Build B"]);
});

test("ci: a filed defect logs no failure; a red run with no failed job names job unknown", async (t) => {
  const { repo, onOrigin } = setUp(t);
  const lines: string[] = [];
  const { gh } = ghRun(redRun, [{ name: "setup", conclusion: "cancelled" }]);
  await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, backlog, { gh, say: (l) => lines.push(l) });
  assert.equal(lines[1], "ci -> pick");
  assert.match(onOrigin(".brain/queue/000-ci-77.md")!, /failed in job unknown$/);
});

test("ci: a red run a queue file already names files nothing; a green or running one neither", async (t) => {
  const { repo, log } = setUp(t, undefined, { ".brain/queue/000-ci-77.md": "# CI is red\nkind: defect\ndone when: x\nspec: none\n" });
  const named = ghRun(redRun, redJobs);
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, backlog, { gh: named.gh }), /shipped/);
  assert.deepEqual(named.asked.map((a) => a.slice(0, 2).join(" ")), ["run list"], "the run's jobs are never read");
  for (const conclusion of ["success", ""])
    await run(repo, fakeAgent().agent, { item: "012-b" }, gitOps, backlog, { gh: ghRun({ ...redRun, databaseId: 78, conclusion }).gh });
  await run(repo, fakeAgent().agent, { item: "012-b" }, gitOps, backlog, { gh: ghRun(null).gh });
  assert.deepEqual(log().reverse(), ["Build A", "Build B"]);
});

test("ci: gh missing or failing skips the step", async (t) => {
  const { repo, log } = setUp(t);
  const missing: Gh = async () => {
    throw Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" });
  };
  assert.match(await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, backlog, { gh: missing }), /^011-a shipped/);
  assert.match(await run(repo, fakeAgent().agent, { item: "012-b" }, gitOps, backlog), /^012-b shipped/, "no gh given at all");
  assert.deepEqual(log().reverse(), ["Build A", "Build B"]);
});

test("ci: a defect note that cannot be pushed is logged, and the run goes on", async (t) => {
  const { repo, log } = setUp(t);
  const lines: string[] = [];
  const broken: Tracker = { ...backlog, fileDefect: async () => Promise.reject(new Error("disk full")) };
  const summary = await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, broken, { gh: ghRun(redRun, redJobs).gh, say: (l) => lines.push(l) });
  assert.match(summary, /^011-a shipped/);
  assert.ok(lines.some((l) => l.includes("ci: the defect note failed: disk full")), lines.join("\n"));
  assert.deepEqual(log(), ["Build A"]);
});

test("a round in which no test-first skill ran does not count, and the next round is told why", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const told: (string | null)[] = [];
  const { agent } = fakeAgent({
    round: async (job) => {
      told.push(job.rejected);
      const report = await base.agent.round(job);
      if (told.length === 1) job.watch.skills.length = 0;
      return report;
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(told, [null, "no test-first skill ran (mattpocock-skills:tdd)"]);
});

test("a failing round runs none of the program's own checks, so the next round is told nothing", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const told: (string | null)[] = [];
  const { agent } = fakeAgent({
    round: async (job) => {
      told.push(job.rejected);
      const report = await base.agent.round(job);
      if (told.length > 1) return report;
      job.watch.skills.length = 0;
      return { ...report, status: "fail" as const, cause: "red" };
    },
  });
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(told, [null, null]);
});

test("a first-pass review gets no earlier findings", async (t) => {
  const { repo } = setUp(t);
  const earlier: Finding[][] = [];
  const { agent } = fakeAgent({ review: async (job) => (earlier.push(job.earlier), { status: "done", findings: [] }) });
  await run(repo, agent);
  assert.deepEqual(earlier, [[], []], "one per default reviewer");
});

test("a crash at the Beschau resumes with the round's records", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const seen: unknown[] = [];
  const { agent } = fakeAgent({
    round: async (job) => {
      job.watch.records.push({ kind: "unplanned", path: "docs/x.md" });
      return base.agent.round(job);
    },
    beschau: async (job) => {
      seen.push([...job.watch.records]);
      if (seen.length === 1) throw new Error("the agent died");
      return { inScope: true, reason: "in scope" };
    },
  });
  await assert.rejects(run(repo, agent), /the agent died/);
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(seen[1], [{ kind: "unplanned", path: "docs/x.md" }]);
});

test("each round starts with an empty Skill log, records and denials, kept in state while it runs", async (t) => {
  const { repo } = setUp(t);
  const base = fakeAgent();
  const seen: unknown[] = [];
  const { agent } = fakeAgent({
    round: async (job) => {
      seen.push({ skills: [...job.watch.skills], records: [...job.watch.records], denials: job.watch.denials });
      job.watch.records.push({ kind: "unplanned", path: "docs/x.md" });
      job.watch.denials = seen.length === 1 ? 3 : 0;
      await job.watch.save();
      const saved = JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8"));
      assert.deepEqual(saved.records, [{ kind: "unplanned", path: "docs/x.md" }]);
      assert.deepEqual(saved.at, { step: "round" });
      return base.agent.round(job);
    },
  });
  // The first round's three denials make it fail: a second round runs.
  assert.match(await run(repo, agent), /^011-a shipped/);
  assert.deepEqual(seen, [
    { skills: [], records: [], denials: 0 },
    { skills: [], records: [], denials: 0 },
  ]);
});

test("the program's own checks run on a passing round: a surviving mutant fails it", async (t) => {
  const { repo } = setUp(t, { ci: ["git --version"], mutation: "git definitely-not-a-git-command" });
  const base = fakeAgent();
  let rounds = 0;
  const { agent } = fakeAgent({
    round: async (job) => {
      rounds++;
      return base.agent.round(job);
    },
  });
  assert.match(await run(repo, agent), /^011-a stuck at round: 3 rounds in a row passed no more tests/);
  assert.equal(rounds, 3, "a surviving mutant fails every round");
});

test("usage at the threshold pauses before the next item, leaving everything as it was", async (t) => {
  const { repo, log } = setUp(t);
  const resetsAt = Date.parse("2026-12-14T12:00:00Z") / 1000;
  write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "five_hour", utilization: 0.9, resetsAt, status: "allowed_warning" }));
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const baselines: string[] = [];
  const watched = fakeAgent({ baseline: async (job) => (baselines.push(job.item.name), { status: "ready" }) }).agent;
  await assert.rejects(run(repo, watched, { auto: true }, gitOps, backlog, { now }), (e) => e instanceof Paused && e.message === "paused: usage five_hour at 90%, resets 2026-12-14T12:00:00.000Z");
  assert.deepEqual(log(), []);
  assert.deepEqual(baselines, [], "paused before the pick");
  assert.deepEqual(readdirSync(join(repo, ".zunft/state")), ["usage.json"]);
  assert.equal(existsSync(join(repo, ".zunft/state/lock")), false);
  const later = () => Date.parse("2026-12-14T12:00:01Z");
  assert.equal(await run(repo, fakeAgent().agent, { auto: true }, gitOps, backlog, { now: later }), "queue empty", "usage.json is no item's state");
});

test("usage that crosses the threshold mid-item pauses before the next round, which a rerun resumes", async (t) => {
  const { repo } = setUp(t, { ci: ["git definitely-not-a-git-command"] });
  const now = () => Date.parse("2026-12-14T10:00:00Z");
  const { agent, calls } = fakeAgent({
    round: async (job) => {
      calls.push({ step: "round" });
      write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "seven_day", utilization: 0.8, resetsAt: now() / 1000 + 60, status: "allowed" }));
      return { status: "fail", cause: "x", suite: { passed: 1, total: 2 } };
    },
  });
  await assert.rejects(run(repo, agent, { item: "011-a" }, gitOps, backlog, { now }), Paused);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".zunft/state/011-a.json"), "utf8")).at, { step: "round" });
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

test("each step prints one line", async (t) => {
  const { repo } = setUp(t);
  const lines: string[] = [];
  await run(repo, fakeAgent().agent, { item: "011-a" }, gitOps, backlog, { say: (l) => lines.push(l) });
  assert.deepEqual(lines.slice(0, 5), ["sync -> ci", "ci -> pick", "011-a pick -> recovery", "011-a recovery -> baseline", "011-a baseline -> round"]);
  assert.equal(lines.at(-1), "011-a close -> end");
});
