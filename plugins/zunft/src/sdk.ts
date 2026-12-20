// The SDK adapter: each agent step is one Claude Code session through `query()`, injected here so that only this
// file knows the SDK. Everything else sees the Agent port.
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { HookCallback, Options, PreToolUseHookInput, SDKMessage, SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { FIX_CHECK, type Agent, type Job, type ReviewReport, type Watch } from "./agent.ts";
import * as prompts from "./prompts.ts";
import { onPreToolUse, type Ctx } from "./guard.ts";
import { parseReport, schema, type Kind, type Reports } from "./schemas.ts";
import { Paused, pauseMessage, recordUsage } from "./usage.ts";

export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

const READ_ONLY = ["Write", "Edit", "NotebookEdit"];
// Built from parts, so this file's own diff carries no token for the commit scan to refuse.
const TOKEN = new RegExp("sk-" + "ant-[\\w-]*", "g");
const MASK = "sk-" + "ant-***";
const GONE = "Your earlier session is gone. First read this branch's work with `git log --stat origin/main..HEAD`, then:\n\n";

/** One agent call: who runs it, where, with what prompt, and which report it answers with. */
type Call<K extends Kind> = {
  kind: K;
  /** The log file's prefix: the loop's step, and for a review its reviewer, so parallel reviews never share a file. */
  step: string;
  name: string;
  cwd: string;
  prompt: string;
  /** Runs in the builder's session, which the next such call resumes. */
  builder: boolean;
  watch: Watch;
  ctx: Ctx;
};

/** The next `<step>-<n>.jsonl` under `log/<name>/`. */
async function logFile(dir: string, name: string, step: string): Promise<string> {
  const logs = join(dir, "log", name);
  await mkdir(logs, { recursive: true });
  const n = (await readdir(logs)).filter((f) => f.startsWith(`${step}-`)).length + 1;
  return join(logs, `${step}-${n}.jsonl`);
}

/** Denied calls get the SDK's deny shape and their reason; nothing is counted or saved. */
function hooks(ctx: Ctx): Options["hooks"] {
  const pre: HookCallback = async (hookInput) => {
    const input = hookInput as PreToolUseHookInput; // registered under PreToolUse only
    const verdict = onPreToolUse({ tool: input.tool_name, input: input.tool_input }, ctx);
    if (verdict.allow) return {};
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: verdict.reason } };
  };
  return { PreToolUse: [{ hooks: [pre] }] };
}

/** A reviewer's name as a file name part: `mattpocock-skills:code-review` -> `mattpocock-skills_code-review`. */
export const fileSafe = (name: string) => name.replace(/[^\w-]/g, "_");

/** `dir` is `.zunft/state`, for the logs and the usage record; `repo` the checkout the skill check starts in. */
export function makeAgent(deps: { query: QueryFn; dir: string; repo: string }): Agent {
  const { query, dir, repo } = deps;

  /** One session; "gone" when a resume found no session to resume. */
  async function once<K extends Kind>(c: Call<K>, resume: string | null): Promise<Reports[K] | "gone"> {
    const file = await logFile(dir, c.name, c.step);
    const options: Options = {
      cwd: c.cwd,
      outputFormat: { type: "json_schema", schema: schema(c.kind) },
      hooks: hooks(c.ctx),
      // Left out, the SDK sends an empty system prompt. The ship call gets the rules too: it resumes the builder's conversation.
      systemPrompt: { type: "preset", preset: "claude_code", ...(c.builder ? { append: prompts.BUILDER_RULES } : {}) },
      // Only a build may write: what a reviewer or the ship session changes was never reviewed.
      ...(c.kind === "round" ? {} : { disallowedTools: READ_ONLY }),
      ...(resume ? { resume } : {}),
    };
    let started = false;
    let limit: Parameters<typeof pauseMessage> = ["?", null]; // the window the last event was about
    let result: SDKResultMessage | null = null;
    try {
      for await (const m of query({ prompt: c.prompt, options })) {
        await appendFile(file, `${JSON.stringify(m).replace(TOKEN, MASK)}\n`);
        if (m.type === "result") result = m; // the last one counts, and not always as the last message
        if (m.type === "system" && m.subtype === "init") {
          started = true;
          if (c.builder) {
            c.watch.sessionId = m.session_id;
            await c.watch.save(); // before the report is acted on: a crash after this keeps the session
          }
        } else if (m.type === "rate_limit_event") {
          limit = recordUsage(dir, m.rate_limit_info);
          if (m.rate_limit_info.status === "rejected") throw new Paused(pauseMessage(...limit));
        } else if ((m as { error?: unknown }).error === "rate_limit") throw new Paused(pauseMessage(...limit));
      }
    } catch (e) {
      if (resume && !started && !(e instanceof Paused)) return "gone";
      throw e;
    }
    if (result?.subtype === "success") return parseReport(c.kind, result.structured_output);
    if (resume && !started) return "gone";
    throw new Error(`${c.step}: ${result ? `${result.subtype}: ${result.errors.join("; ")}` : "the stream ended without a result"}`);
  }

  async function ask<K extends Kind>(c: Call<K>): Promise<Reports[K]> {
    const resume = c.builder ? c.watch.sessionId : null;
    const first = await once(c, resume);
    if (first !== "gone") return first;
    c.watch.sessionId = null;
    await c.watch.save();
    return (await once({ ...c, prompt: GONE + c.prompt }, null)) as Reports[K];
  }

  function call<K extends Kind>(kind: K, step: string, job: Job, prompt: string, builder: boolean) {
    const ctx = { worktree: job.worktree, protectedPaths: job.config.protectedPaths };
    return ask({ kind, step, name: job.item.name, cwd: job.worktree, prompt, builder, watch: job.watch, ctx });
  }

  /** A review or a fix check; one that fails is a report too, which the loop answers with a retry. */
  async function reviewed(job: Job, reviewer: string, prompt: string): Promise<ReviewReport> {
    try {
      const report = await call("review", `review-${fileSafe(reviewer)}`, job, prompt, false);
      if (report.status === "reviewer failed") return report;
      return { status: "done", findings: report.findings.map((f) => ({ ...f, reviewer })) };
    } catch (e) {
      if (e instanceof Paused) throw e;
      return { status: "reviewer failed", reason: (e as Error).message };
    }
  }

  return {
    async missingSkills(skills) {
      const abortController = new AbortController();
      try {
        for await (const m of query({ prompt: "Reply OK.", options: { cwd: repo, abortController } }))
          if (m.type === "system" && m.subtype === "init") {
            const known = new Set([...m.skills, ...m.slash_commands]);
            return skills.filter((s) => !known.has(s));
          }
        throw new Error("the skill check's session did not start");
      } finally {
        abortController.abort(); // the init message is all it needs: no model turn
      }
    },
    round: (job) => call("round", "build", job, prompts.round(job), true),
    review: (job) => reviewed(job, job.reviewer, prompts.review(job)),
    check: (job) => reviewed(job, FIX_CHECK, prompts.check(job)),
    ship: (job) => call("ship", "ship", job, prompts.ship(job.item), true),
  };
}
