// The SDK adapter: each agent step is one Claude Code session through `query()`, injected here so that only this
// file knows the SDK. Everything else sees the Agent port.
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { HookCallback, Options, PostToolUseHookInput, PreToolUseHookInput, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Agent, Job, Watch } from "./agent.ts";
import { gitOps } from "./git.ts";
import * as prompts from "./prompts.ts";
import type { Item } from "./queue.ts";
import { onPreToolUse, planPaths, type Ctx } from "./schaumeister.ts";
import { parseReport, schema, type Kind, type Reports } from "./schemas.ts";
import { Paused, pauseMessage, readUsage, recordUsage } from "./usage.ts";

export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

const READ_ONLY = ["Write", "Edit", "NotebookEdit"];
// Built from parts, so this file's own diff carries no token for the commit scan to refuse.
const TOKEN = new RegExp("sk-" + "ant-[\\w-]*", "g");
const MASK = "sk-" + "ant-***";
const GONE = "Your earlier session is gone. First read this branch's work with `git log --stat origin/main..HEAD`, then:\n\n";

/** One agent call: who runs it, where, with what prompt, and which report it answers with. */
type Call<K extends Kind> = {
  kind: K;
  /** The log file's prefix: the loop's step. */
  step: string;
  name: string;
  cwd: string;
  prompt: string;
  /** The builder resumes its session and may write; everyone else gets no write tools. */
  builder: boolean;
  model?: string;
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

async function planOf(it: Item, worktree: string): Promise<string[] | null> {
  if (it.plan === null) return null; // `plan: none` names no file, so it reads as missing
  const text = await readFile(join(worktree, it.plan), "utf8").catch(() => null);
  return text === null ? null : planPaths(text);
}

function hooks(c: { watch: Watch; ctx: Ctx }): Options["hooks"] {
  const { watch, ctx } = c;
  const pre: HookCallback = async (hookInput) => {
    const input = hookInput as PreToolUseHookInput; // registered under PreToolUse only
    const verdict = onPreToolUse({ tool: input.tool_name, input: input.tool_input }, ctx);
    if (!verdict.allow) {
      watch.denials++;
      // A failed save must not lose the deny: the count stays in memory and the next save writes it.
      await watch.save().catch(() => undefined);
      return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: verdict.reason } };
    }
    if (verdict.records.length) {
      watch.records.push(...verdict.records);
      await watch.save();
    }
    return {};
  };
  const post: HookCallback = async (hookInput) => {
    const input = hookInput as PostToolUseHookInput; // registered for the Skill tool only
    watch.skills.push(String((input.tool_input as { skill?: unknown }).skill));
    await watch.save();
    return {};
  };
  return { PreToolUse: [{ hooks: [pre] }], PostToolUse: [{ matcher: "Skill", hooks: [post] }] };
}

/** `dir` is `.zunft/state`, for the logs and the usage record; `repo` the checkout the reviewer check starts in. */
export function makeAgent(deps: { query: QueryFn; dir: string; repo: string }): Agent {
  const { query, dir, repo } = deps;

  /** One session; "gone" when a resume found no session to resume. */
  async function once<K extends Kind>(c: Call<K>, resume: string | null): Promise<Reports[K] | "gone"> {
    const file = await logFile(dir, c.name, c.step);
    const options: Options = {
      cwd: c.cwd,
      outputFormat: { type: "json_schema", schema: schema(c.kind) },
      hooks: hooks(c),
      ...(c.builder ? {} : { disallowedTools: READ_ONLY }),
      ...(resume ? { resume } : {}),
      ...(c.model ? { model: c.model } : {}),
    };
    let started = false;
    let last: SDKMessage | null = null;
    try {
      for await (const m of query({ prompt: c.prompt, options })) {
        await appendFile(file, `${JSON.stringify(m).replace(TOKEN, MASK)}\n`);
        last = m;
        if (m.type === "system" && m.subtype === "init") {
          started = true;
          if (c.builder) {
            c.watch.sessionId = m.session_id;
            await c.watch.save(); // before the report is acted on: a crash after this keeps the session
          }
        } else if (m.type === "rate_limit_event") {
          const u = await recordUsage(dir, m.rate_limit_info);
          if (u.status === "rejected") throw new Paused(pauseMessage(u));
        } else if ((m as { error?: unknown }).error === "rate_limit") throw new Paused(pauseMessage(await readUsage(dir)));
      }
    } catch (e) {
      if (resume && !started && !(e instanceof Paused)) return "gone";
      throw e;
    }
    const result = last?.type === "result" ? last : null; // the result ends the stream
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

  async function call<K extends Kind>(kind: K, step: string, job: Job, prompt: string, builder: boolean, model?: string) {
    const ctx = { worktree: job.worktree, protectedPaths: job.config.protectedPaths, planPaths: await planOf(job.item, job.worktree) };
    return ask({ kind, step, name: job.item.name, cwd: job.worktree, prompt, builder, model, watch: job.watch, ctx });
  }

  return {
    async reviewersInstalled(reviewers) {
      const abortController = new AbortController();
      try {
        for await (const m of query({ prompt: "Reply OK.", options: { cwd: repo, abortController } }))
          if (m.type === "system" && m.subtype === "init") {
            const known = new Set([...m.skills, ...m.slash_commands]);
            return reviewers.every((r) => known.has(r));
          }
        return false;
      } finally {
        abortController.abort(); // the init message is all it needs: no model turn
      }
    },
    baseline: (job) => call("baseline", "baseline", job, prompts.baseline(job.item), true),
    round: (job) => call("round", job.fixRound ? "fix" : "round", job, prompts.round(job), true),
    async review(job) {
      try {
        const report = await call("review", "review", job, prompts.review(job), false);
        if (report.status === "reviewer failed") return report;
        return { status: "done", findings: report.findings.map((f) => ({ ...f, reviewer: job.reviewer })) };
      } catch (e) {
        if (e instanceof Paused) throw e;
        return { status: "reviewer failed", reason: (e as Error).message };
      }
    },
    async beschau(job) {
      const diff = await gitOps.run(job.worktree, "diff", `${job.from}..HEAD`);
      return call("beschau", "beschau", job, prompts.beschau(job.item, diff, job.watch.records), false, job.config.beschauModel);
    },
    ship: (job) => call("ship", "ship", job, prompts.ship(job.item), true),
    rule(job) {
      // Stryker disable next-line ArrayDeclaration: this watch is thrown away, so what its lists start with is never read
      const watch: Watch = { sessionId: null, records: [], skills: [], denials: 0, save: async () => undefined };
      const ctx = { worktree: job.repo, protectedPaths: job.config.protectedPaths, planPaths: null };
      const prompt = prompts.ruling(job.item, job.why, job.findings);
      return ask({ kind: "ruling", step: "rule", name: job.item.name, cwd: job.repo, prompt, builder: false, watch, ctx });
    },
  };
}
