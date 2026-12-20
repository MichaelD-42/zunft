import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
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
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, seed);
  git(seed, "config", "user.email", "t@example.invalid");
  git(seed, "config", "user.name", "t");
  for (const [path, text] of Object.entries(files)) write(seed, path, text);
  git(seed, "add", "-A");
  git(seed, "commit", "-qm", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  const repo = join(root, "repo");
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, repo);
  return repo;
}

const idle: Agent = {
  missingSkills: async () => [],
  round: async () => assert.fail("no item to build"),
  review: async () => assert.fail("no item to build"),
  check: async () => assert.fail("no item to build"),
  ship: async () => assert.fail("no item to build"),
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

/** What a run printed besides doctor's lines: the tests' homes and repos lack its prerequisites. */
const loopLines = (out: string[]) => out.filter((l) => !l.startsWith("missing "));

test("bad arguments exit 2 with the usage", async () => {
  const bad = [[], ["work", "a", "b"], ["play", "--auto"], ["work", "--all"]];
  bad.push(["serve", "--port"], ["serve", "--port", "x"], ["serve", "--port", "65536"], ["serve", "--port", "-1"], ["serve", "4141"], ["serve", "--port", "1.5"], ["serve", "--port", "0", "x"], ["serve", "-p", "0"], ["doctor", "x"], ["doctor", "--auto"]);
  for (const argv of bad) {
    const { d, out, order } = deps("/nowhere");
    assert.equal(await run(argv, d), 2, argv.join(" "));
    assert.deepEqual(out, [USAGE]);
    assert.deepEqual(order, [], "nothing installed or loaded");
  }
  assert.equal(USAGE, "usage: node src/cli.ts work [<item> | --auto] | serve [--port <n>] | doctor");
});

test("node src/cli.ts with no arguments exits 2 printing the usage", () => {
  const r = spawnSync(process.execPath, ["src/cli.ts"], { cwd: PLUGIN, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "usage: node src/cli.ts work [<item> | --auto] | serve [--port <n>] | doctor\n");
});

test("started through a symlinked path, the program still runs", (t) => {
  const link = join(temp(t), "plugin");
  symlinkSync(PLUGIN, link, "junction"); // the kind Windows allows without extra rights; ignored elsewhere
  const r = spawnSync(process.execPath, [join(link, "src", "cli.ts")], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, `${USAGE}\n`);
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
  const exited = new Promise((done) => child.once("exit", done));
  try {
    const line = await new Promise<string>((done, fail) => {
      child.stdout.setEncoding("utf8").once("data", (s: string) => done(s.trim()));
      child.once("exit", (code) => fail(new Error(`exited ${code}`)));
    });
    assert.match(line, /^serving http:\/\/127\.0\.0\.1:\d+\/$/);
    const html = await (await fetch(line.slice("serving ".length))).text();
    assert.ok(html.includes("Item A"), html);
  } finally {
    // Gone before the temp dir is deleted: Windows cannot delete a running process's directory.
    child.kill();
    await exited;
  }
});

test("work --auto on an empty queue exits 0 with queue empty after the serving line, and only doctor's lines between", async (t) => {
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["work", "--auto"], d), 0);
  assert.equal(loopLines(out).length, 2, out.join("\n"));
  assert.match(out[0], /^serving http:/);
  assert.equal(out.at(-1), "queue empty");
});

test("work with no argument loops over the queue like work --auto", async (t) => {
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["work"], d), 0);
  assert.equal(loopLines(out).length, 2, out.join("\n"));
  assert.match(out[0], /^serving http:/);
  assert.equal(out.at(-1), "queue empty");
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

test("the page is up during the run and has the run's clock", async (t) => {
  let url = "";
  let now = 0;
  const { d } = deps(emptyQueue(t), {
    out: (line) => void (line.startsWith("serving ") && (url = line.slice("serving ".length))),
    agent: async () => ((now = (await (await fetch(`${url}state.json`)).json()).now), idle),
  });
  assert.equal(await run(["work"], d), 0);
  assert.equal(now, d.now());
});

test("serve on a port in use prints the error and exits 1", async (t) => {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const { d, out } = deps(emptyQueue(t));
  assert.equal(await run(["serve", "--port", String(port)], d), 1);
  assert.match(out.join("\n"), /^error: listen EADDRINUSE[^\n]*$/);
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
  write(repo, ".zunft/state/usage", JSON.stringify({ five_hour: { utilization: 0.85, resetsAt, status: "allowed_warning" } }));
  const { d, out } = deps(repo);
  assert.equal(await run(["work", "--auto"], d), 3);
  assert.equal(out.at(-1), "paused: usage five_hour at 85%, resets 2026-12-15T09:00:00.000Z");
});

test("an unexpected error exits 1 with its message", async (t) => {
  const { d, out } = deps(emptyQueue(t), { agent: async () => Promise.reject(new Error("the SDK is broken")) });
  assert.equal(await run(["work", "--auto"], d), 1);
  assert.deepEqual(loopLines(out).slice(1), ["error: the SDK is broken"]);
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

test("a config naming the github tracker files its notes through gh", async (t) => {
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
  assert.match(out.at(-1)!, /^010-bad stuck: malformed: line 1/);
  assert.deepEqual(asked, ["issue list", "issue create"]);
});

test("the tracker is the one origin/main's config names, not the checkout's", async (t) => {
  const repo = emptyQueue(t, { ".zunft/config.json": JSON.stringify({ ci: [], tracker: "github", labels: { readyForAgent: "ready", needsTriage: "triage" } }), ".brain/queue/010-bad.md": "no title\n" });
  git(repo, "config", "user.email", "t@example.invalid");
  git(repo, "config", "user.name", "t");
  write(repo, ".zunft/config.json", JSON.stringify({ ci: [], tracker: "backlog" }));
  const created: string[][] = [];
  const gh: Gh = async (_cwd, args) => (args[1] === "create" && created.push(args), "[]");
  const { d, out } = deps(repo, { gh });
  assert.equal(await run(["work", "010-bad"], d), 0);
  assert.equal(out.filter((l) => l.startsWith("010-bad stuck: ")).length, 1, "its closing line is printed once");
  assert.deepEqual(created.map((args) => args.at(-1)), ["triage"]);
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
    assert.match(out.at(-1)!, /^010-bad stuck: malformed: line 1/);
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

test("a run that cannot start exits 1 with the reason alone: an invalid config, missing skills", async (t) => {
  const invalid = deps(emptyQueue(t, { ".zunft/config.json": JSON.stringify({ apiKey: "x" }) }));
  assert.equal(await run(["work", "--auto"], invalid.d), 1);
  assert.deepEqual(loopLines(invalid.out).slice(1), ['config.json: unknown key "apiKey"']);
  const none = deps(emptyQueue(t), { agent: async () => ({ ...idle, missingSkills: async () => ["code-review", "ponytail:ponytail"] }) });
  assert.equal(await run(["work", "--auto"], none.d), 1);
  assert.deepEqual(loopLines(none.out).slice(1), ["skills missing: code-review, ponytail:ponytail; run /zunft:setup"]);
});

test("a failed install exits 1 and loads no SDK", async (t) => {
  const { d, out, order } = deps(emptyQueue(t), { hasModules: () => false, install: async () => Promise.reject(new Error("npm ci --omit=dev failed with exit 1")) });
  assert.equal(await run(["work", "--auto"], d), 1);
  assert.deepEqual(loopLines(out).slice(1), ["error: npm ci --omit=dev failed with exit 1"]);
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
  for (const [file, ...argv] of [["README.md", "work", "--auto"], ["README.md", "work", "011-a"], [".zunft/other", "work", "--auto"]]) {
    const { d, out, order } = deps(emptyQueue(t, { [file]: "x\n" }), { hasModules: () => false });
    assert.equal(await run(argv, d), 1, `${file}: ${argv.join(" ")}`);
    assert.deepEqual(out, ["run /zunft:setup"]);
    assert.deepEqual(order, []);
  }
});

test("a config missing from origin/main alone prints run /zunft:setup after the closing line and exits 1", async (t) => {
  const repo = emptyQueue(t, { "README.md": "x\n" });
  write(repo, ".zunft/config.json", JSON.stringify({ ci: [] }));
  const { d, out } = deps(repo);
  assert.equal(await run(["work", "011-a"], d), 1);
  assert.deepEqual(out.slice(1), ["no .zunft/config.json on origin/main", "run /zunft:setup"]);
});

test("work --auto logs doctor's lines that are not ok once, after the page's URL and before its first step; work <item> does not", async (t) => {
  const repo = emptyQueue(t);
  const auto = deps(repo, { home: temp(t), env: { PATH: "" } });
  assert.equal(await run(["work", "--auto"], auto.d), 0);
  const notOk = [
    "missing ci commands in .zunft/config.json: add the one that runs the tests under `ci`; without it only the reviews check a build",
    "missing gh on PATH: install the GitHub CLI (https://cli.github.com), then gh auth login",
    "missing mattpocock-skills, ponytail enabled in the Claude Code settings: install and enable with /plugin",
  ];
  assert.deepEqual(auto.out.slice(1, 4), notOk, auto.out.join("\n"));
  assert.ok(!auto.out.some((l) => l.startsWith("ok ")), auto.out.join("\n"));
  assert.equal(auto.out.filter((l) => l.startsWith("missing ")).length, 3);
  const item = deps(repo, { home: temp(t), env: { PATH: "" } });
  assert.equal(await run(["work", "011-a"], item.d), 0);
  assert.ok(!item.out.some((l) => l.startsWith("missing ")), item.out.join("\n"));
});
