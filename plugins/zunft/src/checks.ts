// The program's own checks on a round the builder reports as passing: they decide whether it counts, in place of
// the report lines a builder once wrote about itself. Each returns null when the round counts, or why it does not.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { gitOps, sh } from "./git.ts";
import type { Kind } from "./queue.ts";
import { isTestFile } from "./schaumeister.ts";

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const lines = (s: string) => s.split("\n").filter(Boolean);
const changed = async (dir: string, from: string) => lines(await gitOps.run(dir, "diff", "--name-only", `${from}..HEAD`));

/** A feature round counts only if a test-first skill ran in it, a defect round only if a debugging skill did. */
export function skillCheck(kind: Kind, skills: string[], config: Config): string | null {
  const [wanted, what] = kind === "feature" ? [config.testFirstSkills, "test-first"] : [config.debugSkills, "debugging"];
  return wanted.some((s) => skills.includes(s)) ? null : `no ${what} skill ran (${wanted.join(", ")})`;
}

/**
 * A round that changes test files commits them first, alone, and they fail there: the CI commands run at that commit
 * in a temp worktree, removed afterwards on every path.
 */
export async function testsFirst(dir: string, from: string, ci: string[]): Promise<string | null> {
  if (!(await changed(dir, from)).some(isTestFile)) return null;
  const [first] = lines(await gitOps.run(dir, "rev-list", "--reverse", `${from}..HEAD`));
  const id = first.slice(0, 12);
  const source = lines(await gitOps.run(dir, "diff-tree", "--no-commit-id", "--name-only", "-r", first)).filter((f) => !isTestFile(f));
  if (source.length) return `the round's first commit ${id} changes more than test files: ${source.join(", ")}`;
  const temp = await mkdtemp(join(tmpdir(), "zunft-tests-first-"));
  try {
    await gitOps.run(dir, "worktree", "add", "-q", "--detach", temp, first);
    for (const command of ci) if (!(await sh(temp, command)).ok) return null;
    return `the round's new tests pass at ${id}, before the code`;
  } finally {
    await rm(temp, { recursive: true });
    await gitOps.run(dir, "worktree", "prune");
  }
}

/** The config's mutation command at the round's head: exit 0 means no surviving mutant. Skipped with no source change. */
export async function mutation(dir: string, from: string, command: string | null): Promise<string | null> {
  if (command === null || !(await changed(dir, from)).some((f) => !isTestFile(f))) return null;
  const result = await sh(dir, command);
  return result.ok ? null : `mutation failed: ${oneLine(result.output).slice(-300)}`;
}
