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
    ...over,
  };
  return { d, out, order };
}

test("bad arguments exit 2 with the usage", async () => {
  const bad = [[], ["work", "a", "b"], ["play", "--auto"], ["work", "--all"]];
  bad.push(["serve", "--port"], ["serve", "--port", "x"], ["serve", "--port", "65536"], ["serve", "--port", "-1"], ["serve", "4141"], ["serve", "--port", "1.5"], ["serve", "--port", "0", "x"], ["serve", "-p", "0"]);
  for (const argv of bad) {
    const { d, out, order } = deps("/nowhere");
    assert.equal(await run(argv, d), 2, argv.join(" "));
    assert.deepEqual(out, [USAGE]);
    assert.deepEqual(order, [], "nothing installed or loaded");
  }
  assert.equal(USAGE, "usage: node src/cli.ts work [<item> | --auto] | serve [--port <n>]");
});

test("node src/cli.ts with no arguments exits 2 printing the usage", () => {
  const r = spawnSync(process.execPath, ["src/cli.ts"], { cwd: PLUGIN, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "usage: node src/cli.ts work [<item> | --auto] | serve [--port <n>]\n");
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

test("work with no argument loops over the queue like work --auto", async (t) => {
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["work"], d), 0);
  assert.equal(out.at(-1), "queue empty");
  assert.ok(out.includes("sync -> ci"), out.join("\n"));
});

test("work serves its status page on a free port first, and stops it when the run ends", async (t) => {
  for (const [name, over, code] of [
    ["done", {}, 0],
    ["error", { agent: async () => Promise.reject(new Error("the SDK is broken")) }, 1],
  ] as const) {
    let url = "";
    const { d, out } = deps(emptyQueue(t), {
      ...over,
      // Read the page while the run is still going: the agent loads after the page starts.
      out: (line) => void (out.push(line), line.startsWith("serving ") && (url = line.slice("serving ".length))),
    });
    const code_ = await run(["work"], d);
    assert.equal(code_, code, name);
    assert.match(out[0], /^serving http:\/\/127\.0\.0\.1:\d+\/$/, name);
    await assert.rejects(fetch(url), name + ": the page stopped with the run");
  }
});

test("the page is up during the run and shows the run's date", async (t) => {
  let url = "";
  let html = "";
  const { d } = deps(emptyQueue(t), {
    out: (line) => void (line.startsWith("serving ") && (url = line.slice("serving ".length))),
    agent: async () => ((html = await (await fetch(url)).text()), idle),
  });
  assert.equal(await run(["work"], d), 0);
  assert.ok(html.includes(">2026-12-15<"), html);
});

test("work in a repo without .zunft/ serves no page", async (t) => {
  const { d, out } = deps(emptyQueue(t, { "README.md": "x" }));
  await run(["work"], d);
  assert.ok(!out.some((l) => l.startsWith("serving ")), out.join("\n"));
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
  assert.deepEqual(out.slice(1), ["error: the SDK is broken"]);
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
  assert.deepEqual(out.slice(1), ["error: npm ci --omit=dev failed with exit 1"]);
  assert.deepEqual(order, []);
});
