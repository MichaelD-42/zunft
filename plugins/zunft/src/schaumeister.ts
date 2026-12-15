// The Schaumeister's deterministic checks: a verdict on each tool call an agent makes, before it runs. Denials stop
// the call; records allow it and write it down for the Beschau.
import { existsSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Rec } from "./state.ts";

export type Call = { tool: string; input: unknown };
/** `planPaths`: the plan's file list, or null when the item has `plan: none`. */
export type Ctx = { worktree: string; protectedPaths: string[]; planPaths: string[] | null };
export type Verdict = { allow: true; records: Rec[] } | { allow: false; reason: string };

const WRITES: Record<string, string> = { Write: "file_path", Edit: "file_path", NotebookEdit: "notebook_path" };
// The subcommand is the first word after git's own options (`git -C dir push`).
const GIT = /\bgit(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+(push|rebase|reset\b[^;&|\n]*--hard)\b/;
/** A test file by its path relative to the worktree. */
export const isTestFile = (rel: string) => /(\.spec\.|\.test\.|\/tests?\/|_test\.|\/test_)/.test(`/${rel}`);

/** A glob as a regex: `**` any path, `*` any name, a trailing `/` everything under it. */
function glob(pattern: string): string {
  const body = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*|\*/g, (m) => (m === "**" ? ".*" : "[^/]*"));
  return pattern.endsWith("/") ? `${body}.*` : body;
}

/** The backticked paths in the plan's "Every place the change reaches" section. */
export function planPaths(plan: string): string[] {
  const lines = plan.split("\n");
  const start = lines.findIndex((l) => l.startsWith("#") && l.includes("Every place the change reaches"));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const stop = rest.findIndex((l) => l.startsWith("#"));
  const section = stop < 0 ? rest : rest.slice(0, stop);
  return section.flatMap((l) => [...l.matchAll(/`([^`\s]+)`/g)].map((m) => m[1])).filter((p) => /[./]/.test(p));
}

export function onPreToolUse(call: Call, ctx: Ctx): Verdict {
  const input = (call.input ?? {}) as Record<string, unknown>;
  if (call.tool === "Bash") {
    const hit = GIT.exec(String(input.command));
    if (hit) return { allow: false, reason: `Bash runs git ${hit[1].startsWith("reset") ? "reset --hard" : hit[1]}, which only the program may run: ${input.command}` };
    // shortcut: Bash is seen only as a command string, so a write outside the worktree through Bash (`cd .. && sed -i`, `tee /abs/path`) is not caught; catch it only with a sandbox around the agent.
    return { allow: true, records: [] };
  }
  const key = WRITES[call.tool];
  if (!key) return { allow: true, records: [] };
  const path = String(input[key]);
  const abs = resolve(ctx.worktree, path);
  const rel = relative(ctx.worktree, abs).split(sep).join("/");
  if (rel === ".." || rel.startsWith("../") || isAbsolute(rel)) return { allow: false, reason: `${call.tool} outside the item's worktree: ${path}` };
  if (ctx.protectedPaths.some((p) => new RegExp(`^${glob(p)}$`).test(rel))) return { allow: false, reason: `${call.tool} on protected path ${rel}` };
  const records: Rec[] = [];
  if (isTestFile(rel) && existsSync(abs)) records.push({ kind: "test-edit", path: rel });
  if (ctx.planPaths && !ctx.planPaths.some((p) => new RegExp(`(^|/)${glob(p)}$`).test(rel))) records.push({ kind: "unplanned", path: rel });
  return { allow: true, records };
}
