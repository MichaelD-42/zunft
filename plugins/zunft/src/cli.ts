// `node src/cli.ts work <item> | --auto`: one run of the loop with real agents. Exit codes: 0 done, queue empty or a
// handled stuck; 1 an unexpected error (or the lock held); 2 bad usage; 3 paused for usage.
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Agent } from "./agent.ts";
import { parseConfig } from "./config.ts";
import { gitOps } from "./git.ts";
import { main, type Target } from "./main.ts";
import { makeAgent } from "./sdk.ts";
import type { Tracker } from "./tracker.ts";
import { backlog } from "./trackers/backlog.ts";
import { github, realGh, type Gh } from "./trackers/github.ts";
import { Paused } from "./usage.ts";

export const USAGE = "usage: node src/cli.ts work <item> | --auto";

/** `agent` loads the SDK, so it runs only after `install`; `gh` is GitHub's CLI, or none. */
export type CliDeps = {
  repo: () => Promise<string>;
  hasModules: () => boolean;
  install: () => Promise<void>;
  agent: (repo: string) => Promise<Agent>;
  today: () => string;
  now: () => number;
  out: (line: string) => void;
  gh?: Gh;
};

function target(argv: string[]): Target | null {
  if (argv.length !== 2 || argv[0] !== "work") return null;
  // Stryker disable next-line ObjectLiteral,BooleanLiteral: main tells the targets apart by `item` alone
  if (argv[1] === "--auto") return { auto: true };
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

export async function run(argv: string[], deps: CliDeps): Promise<number> {
  const t = target(argv);
  if (!t) {
    deps.out(USAGE);
    return 2;
  }
  try {
    const repo = await deps.repo();
    if (!deps.hasModules()) await deps.install();
    const agent = await deps.agent(repo);
    const tracker = await trackerFor(repo, deps.gh);
    const closing = await main({ agent, git: gitOps, tracker, repo, today: deps.today, now: deps.now, gh: deps.gh, say: deps.out }, t);
    deps.out(closing);
    return closing.startsWith("locked:") ? 1 : 0;
  } catch (e) {
    if (e instanceof Paused) {
      deps.out(e.message);
      return 3;
    }
    deps.out(`error: ${(e as Error).message}`);
    return 1;
  }
}

// The composition root: it runs only for real, against npm and the SDK, so item 3's live run checks it, not mutants.
// Stryker disable all
const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** `npm ci --omit=dev` in the plugin; its output and the environment are never logged. */
function install(): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn("npm", ["ci", "--omit=dev"], { cwd: PLUGIN, stdio: "ignore", shell: process.platform === "win32" });
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`npm ci --omit=dev failed with exit ${code}`))));
  });
}

async function realAgent(repo: string): Promise<Agent> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  return makeAgent({ query, dir: join(repo, ".zunft", "state"), repo });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await run(process.argv.slice(2), {
    repo: async () => (await promisify(execFile)("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" })).stdout.trim(),
    hasModules: () => existsSync(join(PLUGIN, "node_modules")),
    install,
    agent: realAgent,
    today: () => new Date().toISOString().slice(0, 10),
    now: Date.now,
    out: (line) => console.log(line),
    gh: realGh,
  });
