// `node src/cli.ts work [<item> | --auto]`: one run of the loop with real agents, every ready item unless one is named,
// with the status page on a free port while it runs. Exit codes: 0 done, queue empty or a
// handled stuck; 1 an unexpected error, or a run that could not start; 2 bad usage; 3 paused for usage.
// `node src/cli.ts serve [--port <n>]`: the read-only status page, until stopped; 2 without `.zunft/`.
// `node src/cli.ts doctor`: one line per prerequisite; always 0. A work run without `.zunft/config.json` exits 1.
import { execFile, spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Agent } from "./agent.ts";
import { parseConfig } from "./config.ts";
import { doctor } from "./doctor.ts";
import { gitOps } from "./git.ts";
import { main, NotStarted, type Target } from "./main.ts";
import { makeAgent } from "./sdk.ts";
import { serve } from "./serve.ts";
import type { Tracker } from "./tracker.ts";
import { backlog } from "./trackers/backlog.ts";
import { github, realGh, type Gh } from "./trackers/github.ts";
import { Paused } from "./usage.ts";

export const USAGE = "usage: node src/cli.ts work [<item> | --auto] | serve [--port <n>] | doctor";
const SETUP = "run /zunft:setup";

/** `agent` loads the SDK, so it runs only after `install`; `gh` is GitHub's CLI, or none; `home` and `env` are doctor's. */
export type CliDeps = {
  repo: () => Promise<string>;
  hasModules: () => boolean;
  install: () => Promise<void>;
  agent: (repo: string) => Promise<Agent>;
  today: () => string;
  now: () => number;
  out: (line: string) => void;
  home: string;
  env: NodeJS.ProcessEnv;
  gh?: Gh;
};

function target(argv: string[]): Target | null {
  if (argv[0] !== "work" || argv.length > 2) return null;
  // Stryker disable next-line ObjectLiteral,BooleanLiteral: main tells the targets apart by `item` alone
  if (argv.length === 1 || argv[1] === "--auto") return { auto: true };
  return argv[1].startsWith("-") ? null : { item: argv[1] };
}

/** The tracker the checkout's config names; main checks origin/main's config itself at sync. */
async function trackerFor(repo: string, gh: Gh | undefined): Promise<Tracker> {
  // Stryker disable next-line all: a config missing, unreadable or off its schema gives the backlog however it fails
  const text = await readFile(join(repo, ".zunft", "config.json"), "utf8").catch(() => "{}");
  const config = parseConfig(text);
  // Stryker disable next-line StringLiteral,ConditionalExpression: a config off its schema has no tracker either
  return !("error" in config) && config.tracker === "github" && gh ? github(gh, config.labels) : backlog;
}

/** `serve [--port <n>]`'s port, 4141 by default; null for anything else. */
function servePort(argv: string[]): number | null {
  if (argv[0] !== "serve") return null;
  // Stryker disable next-line NumericLiteral: a test on the real default port would clash with a page already running
  if (argv.length === 1) return 4141;
  const port = Number(argv[2]);
  return argv.length === 3 && argv[1] === "--port" && /^\d+$/.test(argv[2]) && port <= 65535 ? port : null;
}

/** The status page for the repo; it runs until the process is stopped. */
async function startServe(port: number, deps: CliDeps): Promise<number> {
  const repo = await deps.repo();
  if (!existsSync(join(repo, ".zunft"))) {
    deps.out(`error: no .zunft/ in ${repo}`);
    return 2;
  }
  const server = await serve(repo, port, () => new Date(deps.now()));
  deps.out(`serving http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  return 0;
}

/** Doctor's lines for the repo, or for the current directory outside one; `all` false keeps only those not ok. */
async function checkup(deps: CliDeps, repo: string, all: boolean): Promise<void> {
  for (const line of await doctor(deps.home, repo, deps.env)) if (all || !line.startsWith("ok ")) deps.out(line);
}

export async function run(argv: string[], deps: CliDeps): Promise<number> {
  const port = servePort(argv);
  if (port !== null) return startServe(port, deps);
  if (argv.length === 1 && argv[0] === "doctor") {
    await checkup(deps, await deps.repo().catch(() => process.cwd()), true);
    return 0;
  }
  const t = target(argv);
  if (!t) {
    deps.out(USAGE);
    return 2;
  }
  let page: Server | null = null;
  try {
    const repo = await deps.repo();
    if (!existsSync(join(repo, ".zunft", "config.json"))) {
      deps.out(SETUP);
      return 1;
    }
    page = await serve(repo, 0, () => new Date(deps.now()));
    deps.out(`serving http://127.0.0.1:${(page.address() as AddressInfo).port}/`);
    if (!("item" in t)) await checkup(deps, repo, false);
    if (!deps.hasModules()) await deps.install();
    const agent = await deps.agent(repo);
    const tracker = await trackerFor(repo, deps.gh);
    const closing = await main({ agent, git: gitOps, tracker, repo, today: deps.today, now: deps.now, say: deps.out }, t);
    deps.out(closing);
    return 0;
  } catch (e) {
    if (e instanceof Paused) {
      deps.out(e.message);
      return 3;
    }
    if (e instanceof NotStarted) {
      deps.out(e.message);
      // The checkout has a config that origin/main, which the loop reads, does not.
      if (e.message.startsWith("no .zunft/config.json")) deps.out(SETUP);
      return 1;
    }
    deps.out(`error: ${(e as Error).message}`);
    return 1;
  } finally {
    // A browser keeps its connection open, and an open connection would keep the process alive after the run.
    page?.closeAllConnections();
    page?.close();
  }
}

// The composition root: it runs only for real, against npm and the SDK, so item 3's live run checks it, not mutants.
// Stryker disable all
const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** `npm ci --omit=dev` in the plugin; its output and the environment are never logged. */
function install(): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn("npm", ["ci", "--omit=dev"], { cwd: PLUGIN, stdio: "ignore", shell: process.platform === "win32" });
    child.on("error", (e: NodeJS.ErrnoException) =>
      fail(e.code === "ENOENT" ? new Error("npm is not on PATH: install npm, Node's package manager") : e),
    );
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`npm ci --omit=dev failed with exit ${code}`))));
  });
}

async function realAgent(repo: string): Promise<Agent> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  return makeAgent({ query, dir: join(repo, ".zunft", "state"), repo });
}

// Real paths: Node resolves a symlink in import.meta.url but not in argv.
const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url)))
  process.exitCode = await run(process.argv.slice(2), {
    // Not through gitOps, which looks no further up than the folder it gets.
    repo: async () => (await promisify(execFile)("git", ["rev-parse", "--show-toplevel"])).stdout.trim(),
    hasModules: () => existsSync(join(PLUGIN, "node_modules")),
    install,
    agent: realAgent,
    today: () => new Date().toISOString().slice(0, 10),
    now: Date.now,
    out: (line) => console.log(line),
    home: homedir(),
    env: process.env,
    gh: realGh,
  });
