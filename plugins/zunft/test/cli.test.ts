import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Agent } from "../src/agent.ts";
import { run, USAGE, type CliDeps } from "../src/cli.ts";
import type { Gh } from "../src/trackers/github.ts";
import { git, temp, write, type T } from "./helpers.ts";

const PLUGIN = join(import.meta.dirname, "..");

/** A clone of a bare origin with a config and an empty queue, or the files given. */
function emptyQueue(t: T, files: Record<string, string> = { ".zunft/config.json": JSON.stringify({ ci: [] }) }): string {
  const root = temp(t);
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const seed = join(root, "seed");
  git(root, "clone", "-q", origin, seed);
  git(seed, "config", "user.email", "t@example.invalid");
  git(seed, "config", "user.name", "t");
  for (const [path, text] of Object.entries(files)) write(seed, path, text);
  git(seed, "add", "-A");
  git(seed, "commit", "-qm", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  const repo = join(root, "repo");
  git(root, "clone", "-q", origin, repo);
  return repo;
}

const idle: Agent = {
  reviewersInstalled: async () => true,
  baseline: async () => assert.fail("no item to build"),
  round: async () => assert.fail("no item to build"),
  review: async () => assert.fail("no item to build"),
  beschau: async () => assert.fail("no item to build"),
  ship: async () => assert.fail("no item to build"),
  rule: async () => assert.fail("no item to build"),
};

function deps(repo: string, over: Partial<CliDeps> = {}) {
  const out: string[] = [];
  const order: string[] = [];
  const d: CliDeps = {
    repo: async () => repo,
    hasModules: () => true,
    install: async () => void order.push("install"),
    agent: async () => (order.push("agent"), idle),
    today: () => "2026-12-15",
    now: () => Date.parse("2026-12-15T08:00:00Z"),
    out: (line) => void out.push(line),
    home: "/no-home",
    env: {},
    ...over,
  };
  return { d, out, order };
}

test("bad arguments exit 2 with the usage", async () => {
  const bad = [[], ["work"], ["work", "a", "b"], ["play", "--auto"], ["work", "--all"]];
  bad.push(["serve", "--port"], ["serve", "--port", "x"], ["serve", "--port", "65536"], ["serve", "--port", "-1"], ["serve", "4141"], ["serve", "--port", "1.5"], ["serve", "--port", "0", "x"], ["serve", "-p", "0"], ["doctor", "x"], ["doctor", "--auto"]);
  for (const argv of bad) {
    const { d, out, order } = deps("/nowhere");
    assert.equal(await run(argv, d), 2, argv.join(" "));
    assert.deepEqual(out, [USAGE]);
    assert.deepEqual(order, [], "nothing installed or loaded");
  }
  assert.equal(USAGE, "usage: node src/cli.ts work <item> | --auto | serve [--port <n>] | doctor");
});

test("node src/cli.ts with no arguments exits 2 printing the usage", () => {
  const r = spawnSync(process.execPath, ["src/cli.ts"], { cwd: PLUGIN, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "usage: node src/cli.ts work <item> | --auto | serve [--port <n>] | doctor\n");
});

test("serve without .zunft/ exits 2 and loads nothing", async (t) => {
  const repo = temp(t);
  for (const argv of [["serve"], ["serve", "--port", "0"], ["serve", "--port", "65535"]]) {
    const { d, out, order } = deps(repo, { hasModules: () => false });
    assert.equal(await run(argv, d), 2, argv.join(" "));
    assert.deepEqual(out, [`error: no .zunft/ in ${repo}`]);
    assert.deepEqual(order, []);
  }
});

test("serve --port 0 prints its 127.0.0.1 URL and serves the queue until stopped", async (t) => {
  const repo = emptyQueue(t, { ".zunft/config.json": "{}", ".brain/queue/011-a.md": "# Item A\nkind: feature\ndone when: x\nspec: s.md\n" });
  const child = spawn(process.execPath, [join(PLUGIN, "src", "cli.ts"), "serve", "--port", "0"], { cwd: join(repo, ".brain") });
  t.after(() => child.kill());
  const line = await new Promise<string>((done, fail) => {
    child.stdout.setEncoding("utf8").once("data", (s: string) => done(s.trim()));
    child.once("exit", (code) => fail(new Error(`exited ${code}`)));
  });
  assert.match(line, /^serving http:\/\/127\.0\.0\.1:\d+\/$/);
  const html = await (await fetch(line.slice("serving ".length))).text();
  assert.ok(html.includes("Item A"), html);
});

test("work --auto on an empty queue exits 0 with queue empty, printing a line per step", async (t) => {
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["work", "--auto"], d), 0);
  assert.equal(out.at(-1), "queue empty");
  assert.ok(out.includes("sync -> ci"), out.join("\n"));
});

test("work <item> not in the queue exits 0 with queue empty", async (t) => {
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["work", "011-a"], d), 0);
  assert.equal(out.at(-1), "queue empty");
});

test("paused for usage exits 3 with the pause message", async (t) => {
  const repo = emptyQueue(t);
  const resetsAt = Date.parse("2026-12-15T09:00:00Z") / 1000;
  write(repo, ".zunft/state/usage.json", JSON.stringify({ rateLimitType: "five_hour", utilization: 0.85, resetsAt, status: "allowed_warning" }));
  const { d, out } = deps(repo);
  assert.equal(await run(["work", "--auto"], d), 3);
  assert.equal(out.at(-1), "paused: usage five_hour at 85%, resets 2026-12-15T09:00:00.000Z");
});

test("an unexpected error exits 1 with its message", async (t) => {
  const { d, out } = deps(emptyQueue(t), { agent: async () => Promise.reject(new Error("the SDK is broken")) });
  assert.equal(await run(["work", "--auto"], d), 1);
  assert.deepEqual(out.filter((l) => !l.startsWith("missing ")), ["error: the SDK is broken"]);
});

test("a missing node_modules is installed before the SDK is loaded; present ones are not", async (t) => {
  const repo = emptyQueue(t);
  const missing = deps(repo, { hasModules: () => false });
  assert.equal(await run(["work", "--auto"], missing.d), 0);
  assert.deepEqual(missing.order, ["install", "agent"]);
  const present = deps(repo);
  assert.equal(await run(["work", "--auto"], present.d), 0);
  assert.deepEqual(present.order, ["agent"]);
});

test("gh reaches the ci step, and a config naming the github tracker files its notes through gh", async (t) => {
  const repo = emptyQueue(t, {
    ".zunft/config.json": JSON.stringify({ ci: [], tracker: "github" }),
    ".brain/queue/010-bad.md": "no title\n",
  });
  git(repo, "config", "user.email", "t@example.invalid");
  git(repo, "config", "user.name", "t");
  const asked: string[] = [];
  const gh: Gh = async (_cwd, args) => {
    asked.push(args.slice(0, 2).join(" "));
    return args[1] === "create" ? "https://github.com/o/r/issues/1\n" : "[]";
  };
  const { d, out } = deps(repo, { gh });
  assert.equal(await run(["work", "010-bad"], d), 0);
  assert.match(out.at(-1)!, /^010-bad stuck at pick: line 1/);
  assert.deepEqual(asked, ["run list", "issue list", "issue create"]);
});

test("the backlog tracker never asks gh about issues, and the github one without gh falls back to the backlog", async (t) => {
  for (const [tracker, withGh] of [["backlog", true], ["github", false]] as const) {
    const repo = emptyQueue(t, { ".zunft/config.json": JSON.stringify({ ci: [], tracker }), ".brain/queue/010-bad.md": "no title\n" });
    git(repo, "config", "user.email", "t@example.invalid");
    git(repo, "config", "user.name", "t");
    const asked: string[] = [];
    const gh: Gh = async (_cwd, args) => (asked.push(args.slice(0, 2).join(" ")), "[]");
    const { d, out } = deps(repo, withGh ? { gh } : {});
    assert.equal(await run(["work", "010-bad"], d), 0, tracker);
    assert.match(out.at(-1)!, /^010-bad stuck at pick: line 1/);
    assert.ok(!asked.some((a) => a.startsWith("issue")), asked.join());
  }
});

test("a held lock exits 1 with the locked line", async (t) => {
  const repo = emptyQueue(t);
  write(repo, ".zunft/state/lock", String(process.pid));
  const { d, out } = deps(repo);
  assert.equal(await run(["work", "--auto"], d), 1);
  assert.equal(out.at(-1), `locked: pid ${process.pid} holds .zunft/state/lock`);
});

test("a failed install exits 1 and loads no SDK", async (t) => {
  const { d, out, order } = deps(emptyQueue(t), { hasModules: () => false, install: async () => Promise.reject(new Error("npm ci --omit=dev failed with exit 1")) });
  assert.equal(await run(["work", "--auto"], d), 1);
  assert.deepEqual(out.filter((l) => !l.startsWith("missing ")), ["error: npm ci --omit=dev failed with exit 1"]);
  assert.deepEqual(order, []);
});

test("node src/cli.ts doctor exits 0 and prints six lines, one per check", (t) => {
  const repo = emptyQueue(t);
  const home = temp(t);
  const r = spawnSync(process.execPath, [join(PLUGIN, "src", "cli.ts"), "doctor"], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 6, r.stdout);
  for (const line of lines) assert.match(line, /^(ok|missing|changed) /);
  assert.equal(lines[0], "ok origin/main");
  assert.equal(lines[3], "missing mattpocock-skills, ponytail enabled in the Claude Code settings: install and enable with /plugin");
});

test("doctor outside a git repo still exits 0 with six lines, loading nothing", async (t) => {
  const { d, out, order } = deps("/nowhere", { repo: async () => Promise.reject(new Error("not a git repo")), hasModules: () => false });
  assert.equal(await run(["doctor"], d), 0);
  // It checks the current directory instead, so origin's line depends on where the suite runs.
  assert.equal(out.length, 6, out.join("\n"));
  assert.match(out[0], /^(ok|missing) origin/);
  assert.deepEqual(order, []);
});

test("a repo without .zunft/config.json prints run /zunft:setup and exits 1, loading nothing", async (t) => {
  for (const argv of [["work", "--auto"], ["work", "011-a"]]) {
    const { d, out, order } = deps(emptyQueue(t, { "README.md": "x\n" }), { hasModules: () => false });
    assert.equal(await run(argv, d), 1, argv.join(" "));
    assert.deepEqual(out, ["run /zunft:setup"]);
    assert.deepEqual(order, []);
  }
});

test("work --auto logs doctor's lines that are not ok once, before its first step; work <item> does not", async (t) => {
  const repo = emptyQueue(t);
  const auto = deps(repo, { home: temp(t), env: { PATH: "" } });
  assert.equal(await run(["work", "--auto"], auto.d), 0);
  const notOk = [
    "missing CI config: add a .github/workflows/*.yml that runs the test suite",
    "missing gh on PATH: install the GitHub CLI (https://cli.github.com), then gh auth login",
    "missing mattpocock-skills, ponytail enabled in the Claude Code settings: install and enable with /plugin",
  ];
  assert.deepEqual(auto.out.slice(0, 3), notOk, auto.out.join("\n"));
  assert.ok(!auto.out.some((l) => l.startsWith("ok ")), auto.out.join("\n"));
  assert.equal(auto.out.filter((l) => l.startsWith("missing ")).length, 3);
  const item = deps(repo, { home: temp(t), env: { PATH: "" } });
  assert.equal(await run(["work", "011-a"], item.d), 0);
  assert.ok(!item.out.some((l) => l.startsWith("missing ")), item.out.join("\n"));
});
