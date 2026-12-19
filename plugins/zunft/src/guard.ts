// The deny list every agent session runs under: a verdict on each tool call before it runs. A denied call is refused
// with its reason and nothing else happens.
import { isAbsolute, relative, resolve, sep } from "node:path";

export type Call = { tool: string; input: unknown };
export type Ctx = { worktree: string; protectedPaths: string[] };
export type Verdict = { allow: true } | { allow: false; reason: string };

const WRITES: Record<string, string> = { Write: "file_path", Edit: "file_path", NotebookEdit: "notebook_path" };
// The subcommand is the first word after git's own options (`git -C dir push`).
const GIT = /\bgit(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+(push|rebase|reset\b[^;&|\n]*--hard)\b/;

/** A glob as a regex: `**` any path, `*` any name, a trailing `/` everything under it. */
function glob(pattern: string): string {
  const body = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*|\*/g, (m) => (m === "**" ? ".*" : "[^/]*"));
  return pattern.endsWith("/") ? `${body}.*` : body;
}

export function onPreToolUse(call: Call, ctx: Ctx): Verdict {
  const input = (call.input ?? {}) as Record<string, unknown>;
  // Bash, PowerShell, Monitor and any later tool that runs a command.
  if (typeof input.command === "string") {
    const hit = GIT.exec(input.command);
    if (hit) return { allow: false, reason: `${call.tool} runs git ${hit[1].startsWith("reset") ? "reset --hard" : hit[1]}, which only the program may run: ${input.command}` };
    // shortcut: a command is seen only as a string, so a write outside the worktree through one (`cd .. && sed -i`, `tee /abs/path`) is not caught; catch it only with a sandbox around the agent.
    return { allow: true };
  }
  const key = WRITES[call.tool];
  if (!key) return { allow: true };
  const path = String(input[key]);
  const rel = relative(ctx.worktree, resolve(ctx.worktree, path)).split(sep).join("/");
  if (rel === ".." || rel.startsWith("../") || isAbsolute(rel)) return { allow: false, reason: `${call.tool} outside the item's worktree: ${path}` };
  if (ctx.protectedPaths.some((p) => new RegExp(`^${glob(p)}$`).test(rel))) return { allow: false, reason: `${call.tool} on protected path ${rel}` };
  return { allow: true };
}
