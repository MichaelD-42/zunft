// The real git and shell operations the loop runs. Only the program runs them; agents never push.
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

export class GitError extends Error {}

/** Runs git in `cwd`, which must be the top folder of a checkout. */
async function git(cwd: string, ...args: string[]): Promise<string> {
  try {
    // Stryker disable next-line ObjectLiteral: without its cwd, git would run in the sandbox's own repo and could push to its origin
    const { stdout } = await promisify(execFile)("git", ["-c", "core.quotePath=false", ...args], {
      cwd,
      // Without credentials git would ask for a username on the terminal, and an unattended run would wait forever.
      // The worktrees lie inside the user's checkout: in one that lost its `.git`, git must fail, not go on to the checkout.
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CEILING_DIRECTORIES: dirname(resolve(cwd)) },
      encoding: "utf8",
      maxBuffer: 1 << 28,
    });
    return stdout.trim();
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    // A pre-push hook's own words are on stdout.
    throw new GitError(`git ${args.join(" ")}: ${(`${err.stdout ?? ""}${err.stderr ?? ""}` || err.message).trim()}`);
  }
}

const ok = (p: Promise<unknown>) => p.then(
  () => true,
  () => false,
);

/** Runs one CI command through the shell; the output's tail names a failure. */
export function sh(cwd: string, command: string): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, shell: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ ok: false, output: e.message }));
    // A process the command left in the background holds the pipes open, maybe for ever: closing them ends the wait.
    child.on("exit", () => setTimeout(() => (child.stdout.destroy(), child.stderr.destroy()), 1000).unref());
    child.on("close", (code) => resolve({ ok: code === 0, output: output.slice(-2000) }));
  });
}

export const gitOps = {
  run: git,
  fetch: (repo: string) => git(repo, "fetch", "-q", "origin"),
  /** A file's text on origin/main, or null when it has none. */
  show: (repo: string, path: string) => git(repo, "show", `origin/main:${path}`).catch(() => null),
  head: (dir: string, ref = "HEAD") => git(dir, "rev-parse", ref),
  isAncestor: (dir: string, a: string, b: string) => ok(git(dir, "merge-base", "--is-ancestor", a, b)),
  hasBranch: (repo: string, branch: string) => ok(git(repo, "rev-parse", "--verify", "-q", `refs/heads/${branch}`)),
  deleteBranch: (repo: string, branch: string) => git(repo, "branch", "-D", branch),

  /** Adds a line to the repo's `.git/info/exclude` once. */
  async exclude(repo: string, line: string): Promise<void> {
    const common = await git(repo, "rev-parse", "--git-common-dir");
    const file = join(isAbsolute(common) ? common : join(repo, common), "info", "exclude");
    const text = await readFile(file, "utf8").catch(() => "");
    if (text.split(/\r?\n/).includes(line)) return;
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`);
  },

  /** The path of the worktree that has `branch` checked out, or null. */
  async worktreeHolding(repo: string, branch: string): Promise<string | null> {
    const list = await git(repo, "worktree", "list", "--porcelain");
    for (const block of list.split("\n\n")) {
      const lines = block.split("\n");
      if (lines.includes(`branch refs/heads/${branch}`)) return resolve(lines[0].slice("worktree ".length)); // git prints `/` on Windows too
    }
    return null;
  },
  /** Whether the worktree's checkout was finished: git writes the index last. */
  hasIndex: async (dir: string) => existsSync(resolve(dir, await git(dir, "rev-parse", "--git-path", "index"))),
  /** Never forced: a worktree with uncommitted work refuses, and stays. */
  removeWorktree: (repo: string, path: string) => ok(git(repo, "worktree", "remove", path)),
  /** Checks `branch` out at `path`, creating it from origin/main when it does not exist. */
  async addWorktree(repo: string, path: string, branch: string): Promise<void> {
    if (await gitOps.hasBranch(repo, branch)) await git(repo, "worktree", "add", "-q", path, branch);
    else await git(repo, "worktree", "add", "-q", "-b", branch, path, "origin/main");
  },
  addDetached: (repo: string, path: string) => git(repo, "worktree", "add", "-q", "--detach", path, "origin/main"),
  /** Deletes a worktree in whatever state a kill left it: a folder without its `.git`, an entry without its folder, a locked one. None there is no error. */
  async dropWorktree(repo: string, path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
    await ok(git(repo, "worktree", "remove", "-f", "-f", path));
  },

  /** What git status lists, untracked files included whatever the user's config says; empty for a clean worktree. */
  uncommitted: (dir: string) => git(dir, "status", "--porcelain", "--untracked-files=normal"),
  /** Back to HEAD: tracked changes and untracked files go, nested repos included; ignored ones such as node_modules stay. */
  async discard(dir: string): Promise<void> {
    await git(dir, "reset", "-q", "--hard");
    await git(dir, "clean", "-ffdq");
  },

  /** Rebases onto `onto`; a conflict aborts, so the worktree is left as it was. */
  async rebase(dir: string, onto: string): Promise<boolean> {
    if (await ok(git(dir, "rebase", "-q", onto))) return true;
    await git(dir, "rebase", "--abort").catch(() => undefined);
    return false;
  },
  /** Whether a rebase was cut off halfway, by either of git's two backends. */
  async rebasing(dir: string): Promise<boolean> {
    const paths = await git(dir, "rev-parse", "--git-path", "rebase-merge", "--git-path", "rebase-apply");
    return paths.split("\n").some((p) => existsSync(resolve(dir, p)));
  },
  resetSoft: (dir: string, to: string) => git(dir, "reset", "-q", "--soft", to),
  addAll: (dir: string) => git(dir, "add", "-A"),
  stagedDiff: (dir: string) => git(dir, "diff", "--cached", "--no-color", "--no-ext-diff"),
  commit: (dir: string, subject: string, body: string) =>
    git(dir, "commit", "-q", "-m", subject, ...(body ? ["-m", body] : [])),
  /** Pushes HEAD to main, never forced. Null, or why it was refused: main moved, or a hook. */
  push: (dir: string): Promise<string | null> => git(dir, "push", "-q", "origin", "HEAD:main").then(() => null, (e: Error) => e.message),
};

export type Git = typeof gitOps;
