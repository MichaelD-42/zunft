// `zunft doctor`: one `ok <what>`, `missing <what>: <fix>` or `changed <what>: <fix>` line per prerequisite of the
// factory. It only reads: it writes no file, never blocks and never throws.
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { parseConfig } from "./config.ts";
import { gitOps } from "./git.ts";

/** The versions the factory last ran a loop on: their skills' text is part of its protocol. */
export const TESTED: Record<string, string> = { "mattpocock-skills": "1.3.1", ponytail: "5.3.3" };

const line = (passed: boolean, what: string, fix: string) => (passed ? `ok ${what}` : `missing ${what}: ${fix}`);
const succeeds = (repo: string, ...args: string[]) =>
  gitOps.run(repo, ...args).then(
    () => true,
    // Stryker disable next-line ArrowFunction: undefined is as false as false
    () => false,
  );
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const name = (key: string) => key.split("@")[0];

function json(path: string): unknown {
  try {
    // Stryker disable next-line StringLiteral: JSON.parse reads a Buffer as UTF-8 too
    return JSON.parse(readFileSync(path, "utf8"));
    // Stryker disable next-line BlockStatement: undefined reads as no settings and no config, as null does
  } catch {
    return null;
  }
}

/** Local only: the ref from the last fetch, so no network call, ssh prompt or leftover process. */
async function origin(repo: string): Promise<string> {
  if (!(await succeeds(repo, "remote", "get-url", "origin"))) return line(false, "origin remote", "git remote add origin <url>");
  const main = await succeeds(repo, "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main");
  return line(main, "origin/main", "git fetch origin (push main first if the remote is empty)");
}

/** The checkout's config: the factory itself reads origin/main's, and names what is wrong with it. */
function ci(repo: string): string {
  const config = parseConfig(JSON.stringify(json(join(repo, ".zunft", "config.json"))));
  const commands = "error" in config ? [] : config.ci;
  const what = "ci commands in .zunft/config.json";
  return commands.length ? `ok ${what}: ${commands.join(", ")}` : line(false, what, "add the one that runs the tests under `ci`; without it only the reviews check a build");
}

function runnable(path: string): boolean {
  let file = false;
  try {
    accessSync(path, constants.X_OK);
    file = statSync(path).isFile();
  } catch {}
  return file;
}

function gh(env: NodeJS.ProcessEnv): string {
  const exe = process.platform === "win32" ? "gh.exe" : "gh";
  // Stryker disable next-line StringLiteral: without a PATH any text that names no directory finds nothing
  const found = (env.PATH ?? "").split(delimiter).some((dir) => dir && runnable(join(dir, exe)));
  return line(found, "gh on PATH", "install the GitHub CLI (https://cli.github.com), then gh auth login");
}

function plugins(home: string, repo: string): string {
  const enabled: Record<string, unknown> = {};
  // Claude Code's order: the repo's settings override the user's, and settings.local.json overrides both.
  for (const path of [join(home, ".claude", "settings.json"), join(repo, ".claude", "settings.json"), join(repo, ".claude", "settings.local.json")]) {
    const settings = json(path);
    if (isObject(settings) && isObject(settings.enabledPlugins)) Object.assign(enabled, settings.enabledPlugins);
  }
  const on = new Set(Object.keys(enabled).filter((k) => enabled[k] === true).map(name));
  const off = ["mattpocock-skills", "ponytail"].filter((n) => !on.has(n));
  return line(!off.length, `${off.join(", ") || "mattpocock-skills, ponytail"} enabled in the Claude Code settings`, "install and enable with /plugin");
}

/** Each pinned plugin's installed versions, user scope or this repo's; empty when the file is missing or malformed. */
function installed(home: string, repo: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const file = json(join(home, ".claude", "plugins", "installed_plugins.json"));
  if (!isObject(file) || !isObject(file.plugins)) return found;
  for (const [key, entries] of Object.entries(file.plugins)) {
    if (!Array.isArray(entries)) return new Map();
    // A user-scope install has no projectPath; one scoped to another project says nothing about this repo.
    // resolve(): git prints the repo with `/` on Windows, where Claude Code writes `\`.
    const here = (p: unknown) => p == null || (typeof p === "string" && resolve(p) === resolve(repo));
    const mine = entries.filter((e) => isObject(e) && here(e.projectPath));
    if (!mine.every((e) => typeof e.version === "string")) return new Map();
    const versions = found.get(name(key)) ?? new Set<string>();
    for (const e of mine) versions.add(e.version);
    found.set(name(key), versions);
  }
  return found;
}

/** `ok` when each installed pinned plugin is at its pin, else `changed` naming each one that is not. */
function versions(home: string, repo: string): string {
  const all = installed(home, repo);
  const found = Object.keys(TESTED).flatMap((n) => (all.get(n)?.size ? [[n, [...all.get(n)!].sort()] as const] : []));
  const changed = found.filter(([n, v]) => v.join() !== TESTED[n]).map(([n, v]) => `${n} ${v.join(", ")} (tested ${TESTED[n]})`);
  if (changed.length) return `changed ${changed.join("; ")}: read each release's changes, run a loop on it, then raise TESTED in doctor.ts`;
  return found.length ? `ok ${found.map(([n]) => `${n} ${TESTED[n]}`).join(", ")} as tested` : "ok no plugin versions to compare";
}

/** The Claude Code login is used when neither variable is set, so auth is always ok. */
function auth(env: NodeJS.ProcessEnv): string {
  const source = ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"].find((k) => env[k]) ?? "Claude Code login";
  return `ok auth from ${source}`;
}

/** The six lines, in order: origin, ci, gh, plugins, versions, auth. */
export async function doctor(home: string, repo: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  return [await origin(repo), ci(repo), gh(env), plugins(home, repo), versions(home, repo), auth(env)];
}
