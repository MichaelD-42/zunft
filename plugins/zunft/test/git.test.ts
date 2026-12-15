import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  git(root, "clone", "-q", origin, dir);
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
  assert.equal(await gitOps.rebase(dir), false);
  assert.equal(existsSync(join(dir, ".git/rebase-merge")) || existsSync(join(dir, ".git/rebase-apply")), false);
  assert.equal(git(dir, "status", "--short"), "");
});
