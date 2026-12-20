import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { GitError, gitOps, sh } from "../src/git.ts";
import { git, repo, temp, write } from "./helpers.ts";

test("a failing git command throws a GitError naming the command and git's message", async (t) => {
  const dir = repo(t);
  await assert.rejects(gitOps.run(dir, "rev-parse", "--verify", "nope"), (e: Error) => {
    assert.ok(e instanceof GitError);
    assert.match(e.message, /^git rev-parse --verify nope: fatal: .*\S$/);
    return true;
  });
  // With no stderr (git never started), the error's own message stands in.
  await assert.rejects(gitOps.run(join(dir, "missing"), "status"), (e: Error) => e.message === "git status: spawn git ENOENT");
  // Nor with an argument Node refuses to pass on, which gives an error without any output.
  await assert.rejects(gitOps.run(dir, "log", "a\0b"), /^Error: git log a\0b: The argument /);
});

test("yes-or-no operations answer false, not undefined", async (t) => {
  const dir = repo(t);
  write(dir, "a", "a\n");
  git(dir, "add", "a");
  git(dir, "commit", "-qm", "a");
  assert.equal(await gitOps.hasBranch(dir, "nope"), false);
  assert.equal(await gitOps.hasBranch(dir, "main"), true);
  assert.equal(await gitOps.removeWorktree(dir, join(dir, "nope")), false);
});

test("a CI command runs in the shell, in its directory, with stdin closed, and keeps the output's tail", async (t) => {
  const dir = temp(t);
  const ok = await sh(dir, `node -e "console.log('out'); console.error('err')" && node -e "console.log(process.cwd())"`);
  assert.equal(ok.ok, true);
  assert.match(ok.output, /^out\n/);
  assert.match(ok.output, /err/);
  assert.ok(ok.output.includes(dir.split(/[\\/]/).at(-1)!), ok.output);
  // A command waiting on stdin ends at once: stdin is closed.
  const stdin = await sh(dir, `node -e "process.stdin.on('end', () => process.exit(3)).resume()"`);
  assert.deepEqual(stdin.ok, false);
  const long = await sh(dir, `node -e "process.stdout.write('A'.repeat(100) + 'B'.repeat(2000)); process.exit(1)"`);
  assert.deepEqual(long, { ok: false, output: "B".repeat(2000) });
  // A shell that cannot start, here for a missing directory, fails with the spawn error.
  const missing = await sh(join(dir, "missing"), "true");
  assert.equal(missing.ok, false);
  assert.match(missing.output, /ENOENT/);
});

test("exclude adds its line once, after a final newline, and creates the file when missing", async (t) => {
  const dir = repo(t);
  const file = join(dir, ".git/info/exclude");
  writeFileSync(file, "# comment");
  await gitOps.exclude(dir, ".zunft/state/");
  await gitOps.exclude(dir, ".zunft/state/");
  assert.equal(readFileSync(file, "utf8"), "# comment\n.zunft/state/\n");
  writeFileSync(file, "a\r\n.zunft/state/\r\n");
  await gitOps.exclude(dir, ".zunft/state/");
  assert.equal(readFileSync(file, "utf8"), "a\r\n.zunft/state/\r\n");
  writeFileSync(file, "a\n");
  await gitOps.exclude(dir, "z/");
  assert.equal(readFileSync(file, "utf8"), "a\nz/\n");
  writeFileSync(file, "");
  await gitOps.exclude(dir, "x/");
  assert.equal(readFileSync(file, "utf8"), "x/\n");
  rmSync(join(dir, ".git/info"), { recursive: true });
  await gitOps.exclude(dir, "y/");
  assert.equal(readFileSync(file, "utf8"), "y/\n");
});

test("a rebase that conflicts is aborted, leaving no rebase in progress", async (t) => {
  const root = temp(t);
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const dir = join(root, "w");
  git(root, "clone", "-q", "-c", "core.autocrlf=false", origin, dir);
  for (const [k, v] of [["user.email", "t@example.invalid"], ["user.name", "t"]]) git(dir, "config", k, v);
  write(dir, "a", "base\n");
  git(dir, "add", "a");
  git(dir, "commit", "-qm", "base");
  git(dir, "push", "-q", "origin", "HEAD:main");
  write(dir, "a", "theirs\n");
  git(dir, "commit", "-qam", "theirs");
  git(dir, "push", "-q", "origin", "HEAD:main");
  git(dir, "reset", "-q", "--hard", "HEAD~1");
  write(dir, "a", "ours\n");
  git(dir, "commit", "-qam", "ours");
  git(dir, "fetch", "-q", "origin");
  assert.equal(await gitOps.rebase(dir, "origin/main"), false);
  assert.equal(existsSync(join(dir, ".git/rebase-merge")) || existsSync(join(dir, ".git/rebase-apply")), false);
  assert.equal(git(dir, "status", "--short"), "");
});

test("uncommitted lists changes and untracked files whatever the user's config hides; discard drops them and keeps ignored ones", async (t) => {
  const dir = repo(t);
  write(dir, ".gitignore", "node_modules/\n");
  write(dir, "a", "a\n");
  git(dir, "add", ".gitignore", "a");
  git(dir, "commit", "-qm", "a");
  git(dir, "config", "status.showUntrackedFiles", "no");
  write(dir, "node_modules/x", "x\n");
  assert.equal(await gitOps.uncommitted(dir), "");
  write(dir, "a", "changed\n");
  write(dir, "new/b", "b\n");
  write(dir, "staged", "s\n");
  git(dir, "add", "staged");
  git(dir, "init", "-q", "nested");
  write(dir, "nested/c", "c\n");
  assert.equal(await gitOps.uncommitted(dir), "M a\nA  staged\n?? nested/\n?? new/");
  await gitOps.discard(dir);
  assert.equal(await gitOps.uncommitted(dir), "");
  assert.equal(readFileSync(join(dir, "a"), "utf8"), "a\n");
  for (const gone of ["new", "staged", "nested"]) assert.equal(existsSync(join(dir, gone)), false, gone);
  assert.ok(existsSync(join(dir, "node_modules/x")));
});

test("git never asks on the terminal, and keeps the rest of the environment", async (t) => {
  const dir = repo(t);
  process.env.ZUNFT_TEST = "kept";
  t.after(() => void delete process.env.ZUNFT_TEST);
  git(dir, "config", "alias.env", "!node -p 'process.env.GIT_TERMINAL_PROMPT + process.env.ZUNFT_TEST'");
  assert.equal(await gitOps.run(dir, "env"), "0kept");
});

test("git in a folder that is no repo of its own fails, and never acts on the repo around it", async (t) => {
  const dir = repo(t);
  write(dir, "a", "a\n");
  git(dir, "add", "a");
  git(dir, "commit", "-qm", "a");
  write(dir, "a", "edited\n");
  write(dir, "worktrees/x/f", "f\n");
  await assert.rejects(gitOps.discard(join(dir, "worktrees/x")), /not a git repository/);
  assert.equal(readFileSync(join(dir, "a"), "utf8"), "edited\n");
  await assert.rejects(gitOps.discard(relative(process.cwd(), join(dir, "worktrees/x"))), /not a git repository/, "a relative path too");
});

test("a CI command that leaves a background process ends when it does, with its output", async () => {
  const started = Date.now();
  const left = `require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'inherit'}).unref()`;
  const result = await sh(process.cwd(), `node -e "${left};console.log('out');process.exitCode=3"`);
  assert.deepEqual(result, { ok: false, output: "out\n" });
  assert.ok(Date.now() - started < 15_000, "it did not wait for the process left behind");
});
