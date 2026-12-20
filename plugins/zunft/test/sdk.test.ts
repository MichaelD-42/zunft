// The SDK adapter, fed recorded streams in the SDK's own message shapes through a fake `query`. No model call runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HookCallbackMatcher, HookInput, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Watch } from "../src/agent.ts";
import { DEFAULTS } from "../src/config.ts";
import { parseItem, type Item } from "../src/queue.ts";
import { ReportError, schema } from "../src/schemas.ts";
import { BUILDER_RULES } from "../src/prompts.ts";
import { makeAgent, type QueryFn } from "../src/sdk.ts";
import { Paused } from "../src/usage.ts";
import { git, repo, temp, write, type T } from "./helpers.ts";

const FIXTURES = join(import.meta.dirname, "fixtures", "streams");
const BUILDER = "1b7e0d6a-5c1f-4c55-8d0e-3f6a2b9c4d11";
const TOKEN = "sk-" + "ant-api03-abcDEF_123";
const load = (name: string) =>
  readFileSync(join(FIXTURES, `${name}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SDKMessage);

type Seen = { prompt: string; options: Options; hookOutputs: unknown[] };

/** A `query` that replays one fixture per call and, like Claude Code, runs the hooks on each tool_use before it. */
function fakeQuery(fixtures: (string | (SDKMessage | Error)[])[]) {
  const seen: Seen[] = [];
  const query: QueryFn = ({ prompt, options = {} }) => {
    const call: Seen = { prompt, options, hookOutputs: [] };
    seen.push(call);
    const next = fixtures.shift();
    assert.ok(next, "a query beyond the fixtures given");
    const messages = typeof next === "string" ? load(next) : next;
    const run = async (event: "PreToolUse" | "PostToolUse", tool: string, input: unknown) => {
      const outputs = [];
      for (const m of (options.hooks?.[event] ?? []) as HookCallbackMatcher[])
        if (!m.matcher || new RegExp(`^(${m.matcher})$`).test(tool))
          for (const hook of m.hooks) {
            const base = { session_id: BUILDER, transcript_path: "/t.jsonl", cwd: options.cwd ?? "" };
            const hookInput = { ...base, hook_event_name: event, tool_name: tool, tool_input: input, tool_use_id: "toolu", ...(event === "PostToolUse" ? { tool_response: {} } : {}) };
            outputs.push(await hook(hookInput as HookInput, "toolu", { signal: new AbortController().signal }));
          }
      return outputs;
    };
    return (async function* () {
      for (const m of messages) {
        if (m instanceof Error) throw m;
        if (m.type === "assistant")
          for (const block of m.message.content)
            if (block.type === "tool_use") {
              const pre = await run("PreToolUse", block.name, block.input);
              call.hookOutputs.push(...pre);
              const denied = pre.some((o) => (o as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === "deny");
              if (!denied) await run("PostToolUse", block.name, block.input);
            }
        yield m;
      }
    })();
  };
  return { query, seen };
}

function setUp(t: T) {
  const worktree = repo(t);
  write(worktree, "src/a.ts", "export const a = 1;\n");
  git(worktree, "add", "-A");
  git(worktree, "commit", "-qm", "base");
  const dir = join(temp(t), ".zunft", "state");
  const saves: (string | null)[] = [];
  const watch: Watch = { sessionId: null, save: async () => void saves.push(watch.sessionId) };
  const item = parseItem("012-x", "# Build X\nkind: feature\ndone when: green\nspec: spec.md\nplan: plan.md\n\nBody of X.\n") as Item;
  return { worktree, dir, watch, saves, item, job: { item, worktree, config: DEFAULTS, watch } };
}

const round = { findings: [], rejected: null };
const finding = { reviewer: "code-review", tag: "fix" as const, file: "src/a.ts", line: 3, summary: "breaks the resume rule" };

test("the builder's first call stores its session id before the report, and every later call resumes it", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round", "round", "ship"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.round({ ...s.job, ...round }), { status: "pass", cause: "none" });
  assert.equal(s.watch.sessionId, BUILDER);
  assert.deepEqual(s.saves, [BUILDER], "saved as soon as the init message arrived, and nothing else is saved");
  assert.equal(seen[0].options.resume, undefined);
  await agent.round({ ...s.job, ...round });
  assert.deepEqual(await agent.ship(s.job), { commitSubject: "Node factory agents", commitBody: "The SDK adapter and the Schaumeister.", learned: "Hooks see Bash only as a string." });
  assert.deepEqual(seen.slice(1).map((c) => c.options.resume), [BUILDER, BUILDER]);
});

test("a malformed structured_output is a typed error", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["malformed"]);
  await assert.rejects(makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round }), (e) => e instanceof ReportError && /^round report off its schema/.test(e.message));
});

test("a rate_limit_event updates the usage record", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["round"]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  assert.deepEqual(JSON.parse(readFileSync(join(s.dir, "usage"), "utf8")), {
    five_hour: { utilization: 0.51, resetsAt: 1797000000, status: "allowed" },
    seven_day: { utilization: 0.22, resetsAt: 1797789600, status: "allowed" },
  });
});

test("the deny list is wired: denied calls get the SDK's deny shape and reason, allowed calls nothing", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round"]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  assert.deepEqual(seen[0].hookOutputs, [
    {},
    { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Write outside the item's worktree: /etc/zunft-outside.txt" } },
    {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Bash runs git push, which only the program may run: git push origin HEAD:main",
      },
    },
    {},
  ]);
  assert.deepEqual(Object.keys(seen[0].options.hooks ?? {}), ["PreToolUse"], "no hook beyond the deny list");
});

test("every call runs in the worktree with its report's schema and the deny list; only a build can write", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round", "review", "ship"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.round({ ...s.job, ...round });
  await agent.review({ ...s.job, reviewer: "mattpocock-skills:code-review", from: git(s.worktree, "rev-parse", "HEAD") });
  await agent.ship(s.job);
  assert.deepEqual(seen.map((c) => c.options.disallowedTools), [undefined, ["Write", "Edit", "NotebookEdit"], ["Write", "Edit", "NotebookEdit"]]);
  assert.deepEqual(seen.map((c) => c.options.cwd), [s.worktree, s.worktree, s.worktree]);
  (["round", "review", "ship"] as const).forEach((kind, i) => assert.deepEqual(seen[i].options.outputFormat, { type: "json_schema", schema: schema(kind) }, kind));
  assert.deepEqual(seen.map((c) => [c.options.settingSources, c.options.model]), Array(3).fill([undefined, undefined]), "user and project settings load, the default model runs");
  assert.deepEqual(seen[2].options.systemPrompt, seen[0].options.systemPrompt, "the ship call resumes the builder's session under the same rules");
  assert.ok(seen.every((c) => c.options.hooks?.PreToolUse?.length));
  assert.deepEqual(readdirSync(join(s.dir, "log", "012-x")).sort(), ["build-1.jsonl", "review-mattpocock-skills_code-review-1.jsonl", "ship-1.jsonl"]);
  for (const part of ["Body of X.", "done when: green", "plan: plan.md"]) assert.ok(seen[0].prompt.includes(part), part);
  assert.ok(seen[2].prompt.startsWith("012-x "), "the ship call names the item");
});

test("every session gets Claude Code's own system prompt, the builder's with the builder rules after it, on every call", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round", "round", "review", "resume-gone", "fresh-round"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.round({ ...s.job, ...round });
  await agent.round({ ...s.job, findings: [finding], rejected: null });
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc" });
  await agent.round({ ...s.job, ...round });
  const preset = { type: "preset", preset: "claude_code" };
  const rules = { ...preset, append: BUILDER_RULES };
  assert.deepEqual(seen.map((c) => c.options.systemPrompt), [rules, rules, preset, rules, rules]);
});

test("a reviewer runs its skill on the range through the Skill tool; its findings carry its name; a failed call is reviewer failed", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["review", "error"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const report = await agent.review({ ...s.job, reviewer: "mattpocock-skills:code-review", from: "abc1234" });
  assert.deepEqual(report, {
    status: "done",
    findings: [{ reviewer: "mattpocock-skills:code-review", tag: "fix", file: "src/a.ts", line: 3, summary: "breaks the spec's resume rule" }],
  });
  // A slash command would run a forked skill as the fork, whose report never reaches this session: the Skill tool instead.
  assert.doesNotMatch(seen[0].prompt, /^\//);
  assert.match(seen[0].prompt, /Skill tool with skill mattpocock-skills:code-review and args abc1234\.\.HEAD/);
  assert.deepEqual(await agent.review({ ...s.job, reviewer: "code-review", from: "abc1234" }), {
    status: "reviewer failed",
    reason: "review-code-review: error_max_turns: Reached maximum number of turns (50)",
  });
});

test("a fix check gets the findings and the range, runs no review skill, writes no file, and reports under its own name", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["review", "error"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const job = { ...s.job, findings: [finding, { ...finding, file: "src/b.ts", summary: "loses a row" }], from: "abc1234" };
  assert.deepEqual(await agent.check(job), {
    status: "done",
    findings: [{ reviewer: "fix-check", tag: "fix", file: "src/a.ts", line: 3, summary: "breaks the spec's resume rule" }],
  });
  for (const part of ["abc1234..HEAD", "src/a.ts:3 breaks the resume rule", "src/b.ts:3 loses a row", "Body of X."]) assert.ok(seen[0].prompt.includes(part), part);
  assert.doesNotMatch(seen[0].prompt, /Skill tool/);
  assert.deepEqual(seen[0].options.disallowedTools, ["Write", "Edit", "NotebookEdit"]);
  assert.equal(seen[0].options.resume, undefined, "a session of its own, not the builder's");
  assert.deepEqual(seen[0].options.outputFormat, { type: "json_schema", schema: schema("review") });
  assert.deepEqual(readdirSync(join(s.dir, "log", "012-x")), ["review-fix-check-1.jsonl"]);
  assert.deepEqual(await agent.check(job), { status: "reviewer failed", reason: "review-fix-check: error_max_turns: Reached maximum number of turns (50)" });
});

test("parallel reviews each log to their own file", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["review", "review", "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await Promise.all(["code-review", "mattpocock-skills:code-review"].map((reviewer) => agent.review({ ...s.job, reviewer, from: "abc" })));
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc" });
  const logs = join(s.dir, "log", "012-x");
  assert.deepEqual(readdirSync(logs).sort(), ["review-code-review-1.jsonl", "review-code-review-2.jsonl", "review-mattpocock-skills_code-review-1.jsonl"]);
  for (const f of readdirSync(logs)) assert.equal(readFileSync(join(logs, f), "utf8").split("\n").filter(Boolean).length, load("review").length, f);
});

test("parallel reviews that each get a rate_limit_event both report", async (t) => {
  const s = setUp(t);
  const limit = load("round").find((m) => m.type === "rate_limit_event")!;
  const [init, ...rest] = load("review").filter((m) => m.type !== "rate_limit_event");
  const { query } = fakeQuery(Array.from({ length: 40 }, () => [init, limit, ...rest]));
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  for (let i = 0; i < 20; i++)
    for (const r of await Promise.all(["a", "b"].map((reviewer) => agent.review({ ...s.job, reviewer, from: "abc" })))) assert.equal(r.status, "done", JSON.stringify(r));
});

test("the first build is told the item, a later one the open findings and why the last one did not count", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round", "round", "round"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.round({ ...s.job, ...round });
  await agent.round({ ...s.job, findings: [finding], rejected: "CI failed: npm test" });
  await agent.round({ ...s.job, findings: [], rejected: "CI failed: npm test" });
  assert.ok(seen[0].prompt.includes("Body of X.") && !seen[0].prompt.includes("did not count"));
  for (const part of ["Fix each of these findings", "src/a.ts:3 breaks the resume rule", "The last build did not count: CI failed: npm test"]) assert.ok(seen[1].prompt.includes(part), part);
  assert.ok(seen[1].prompt.includes("Body of X.") && seen[1].prompt.includes("spec: spec.md"), "a fix build may run in a new session, which never read the item");
  const paragraphs = (i: number) => seen[i].prompt.split("\n\n").length;
  assert.equal(paragraphs(2), paragraphs(0) + 1, "the rejection adds a paragraph, and only when given");
});

test("each stream is logged to log/<name>/<step>-<n>.jsonl, with tokens masked", async (t) => {
  const s = setUp(t);
  const leak = { type: "assistant", message: { id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: `key ${TOKEN} here and ${TOKEN}` }], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }, parent_tool_use_id: null, uuid: "u", session_id: BUILDER } as unknown as SDKMessage;
  const { query } = fakeQuery([[leak, ...load("round")], "round"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.round({ ...s.job, ...round });
  const logs = join(s.dir, "log", "012-x");
  const text = readFileSync(join(logs, "build-1.jsonl"), "utf8");
  assert.equal(text.split("\n").filter(Boolean).length, load("round").length + 1);
  assert.ok(!text.includes(TOKEN));
  assert.ok(text.includes("key sk-" + "ant-*** here and sk-" + "ant-***"), "every token in a message");
  await agent.round({ ...s.job, ...round });
  assert.ok(existsSync(join(logs, "build-2.jsonl")));
});

test("a rate-limit error becomes the paused outcome, with the stored usage in its message", async (t) => {
  for (const [fixture, message] of [
    ["rate-limit-rejected", "paused: usage seven_day at 100%, resets 2026-12-11T14:40:00.000Z"],
    ["rate-limit-error", "paused: usage five_hour at 97%, resets 2026-12-11T14:40:00.000Z"],
  ]) {
    const s = setUp(t);
    const { query } = fakeQuery([fixture]);
    await assert.rejects(makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round }), (e) => e instanceof Paused && e.message === message, fixture);
  }
  const unnamed = setUp(t);
  const { query } = fakeQuery([load("rate-limit-error").filter((m) => m.type !== "rate_limit_event")]);
  const paused = makeAgent({ query, dir: unnamed.dir, repo: unnamed.worktree }).round({ ...unnamed.job, ...round });
  await assert.rejects(paused, (e) => e instanceof Paused && e.message === "paused: usage ? at ?%, resets ?", "no event named the window");
});

test("a resume the SDK no longer knows falls back to a fresh builder session that reads the kept branch", async (t) => {
  const s = setUp(t);
  s.watch.sessionId = BUILDER;
  const { query, seen } = fakeQuery(["resume-gone", "fresh-round"]);
  const report = await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  assert.equal(report.status, "fail");
  assert.equal(seen[0].options.resume, BUILDER);
  assert.equal(seen[1].options.resume, undefined);
  assert.match(seen[1].prompt, /^Your earlier session is gone\. First read .*git log/);
  assert.equal(s.watch.sessionId, "2c8f1e7b-6d20-4d66-9e1f-4a7b3c0d5e22");
});

test("a builder call that fails is an error naming the step, not a report", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["error"]);
  await assert.rejects(makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round }), /^Error: build: error_max_turns: Reached maximum number of turns \(50\)$/);
});

test("missingSkills names each skill that is neither among the init message's skills nor its commands", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["review", "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.missingSkills(["mattpocock-skills:code-review", "code-review"]), []);
  assert.deepEqual(await agent.missingSkills(["a:b", "mattpocock-skills:code-review", "ponytail:ponytail"]), ["a:b", "ponytail:ponytail"]);
});

test("the recorded streams hold the fields the SDK's types require", () => {
  const required: Record<string, string[]> = {
    "system/init": ["type", "subtype", "apiKeySource", "claude_code_version", "cwd", "tools", "mcp_servers", "model", "permissionMode", "slash_commands", "output_style", "skills", "plugins", "uuid", "session_id"],
    "result/success": ["type", "subtype", "duration_ms", "duration_api_ms", "is_error", "num_turns", "result", "stop_reason", "total_cost_usd", "usage", "modelUsage", "permission_denials", "uuid", "session_id"],
    "result/error": ["type", "subtype", "duration_ms", "duration_api_ms", "is_error", "num_turns", "stop_reason", "total_cost_usd", "usage", "modelUsage", "permission_denials", "errors", "uuid", "session_id"],
    assistant: ["type", "message", "parent_tool_use_id", "uuid", "session_id"],
    user: ["type", "message", "parent_tool_use_id"],
    rate_limit_event: ["type", "rate_limit_info", "uuid", "session_id"],
  };
  for (const file of readdirSync(FIXTURES).filter((f) => f.endsWith(".jsonl")))
    for (const m of load(file.slice(0, -6)) as unknown as Record<string, unknown>[]) {
      const key = m.type === "system" ? `system/${m.subtype}` : m.type === "result" ? `result/${m.subtype === "success" ? "success" : "error"}` : String(m.type);
      assert.ok(required[key], `${file}: ${key}`);
      for (const field of required[key]) assert.ok(Object.hasOwn(m, field), `${file}: ${key} lacks ${field}`);
    }
});

const OTHER = "9f000000-0000-4000-8000-000000000009";
const INIT = load("round")[0];
const status = { type: "system", subtype: "status", status: null, uuid: "s", session_id: OTHER } as unknown as SDKMessage;
/** Not a system message, though it carries init's fields: it must never be read as one. */
const decoy = { ...INIT, type: "stream_event", session_id: OTHER, skills: [], slash_commands: [] } as unknown as SDKMessage;
/** A reviewer's write is refused like any other session's: reviewers run under the same deny list. */
test("a reviewer's tool calls are checked by the deny list too", async (t) => {
  const s = setUp(t);
  const review = load("review");
  const { query, seen } = fakeQuery([[review[0], writeCall("/etc/zunft-outside.txt"), ...review.slice(1)]]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).review({ ...s.job, reviewer: "code-review", from: "abc" });
  assert.deepEqual(seen[0].hookOutputs, [
    { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Write outside the item's worktree: /etc/zunft-outside.txt" } },
    {},
  ]);
});

const withResult = (name: string, change: object) => load(name).map((m) => (m.type === "result" ? { ...m, ...change } : m)) as SDKMessage[];
const writeCall = (path: string) =>
  ({
    type: "assistant",
    message: { id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "tool_use", id: "toolu_w", name: "Write", input: { file_path: path, content: "x" } }], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } },
    parent_tool_use_id: null,
    uuid: "w",
    session_id: OTHER,
  }) as unknown as SDKMessage;

test("only the init message sets the builder's session, and a reviewer's never does", async (t) => {
  const s = setUp(t);
  const built = load("round");
  const { query } = fakeQuery([[built[0], status, decoy, ...built.slice(1)], "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.round({ ...s.job, ...round });
  assert.equal(s.watch.sessionId, BUILDER);
  s.watch.sessionId = null;
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc" });
  assert.equal(s.watch.sessionId, null);
});

test("a resumed session that fails or breaks after it started is an error, not a fresh start", async (t) => {
  const s = setUp(t);
  s.watch.sessionId = BUILDER;
  const { query, seen } = fakeQuery(["error", [INIT, new Error("socket closed")]]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: build: error_max_turns: Reached maximum number of turns \(50\)$/);
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: socket closed$/);
  assert.equal(seen.length, 2);
});

test("a resumed stream that breaks before it started falls back to a fresh session; a rate limit there pauses", async (t) => {
  const s = setUp(t);
  s.watch.sessionId = BUILDER;
  const limited = load("rate-limit-rejected").filter((m) => m.type !== "system");
  const { query, seen } = fakeQuery([[new Error("no session")], "fresh-round", limited]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.equal((await agent.round({ ...s.job, ...round })).status, "fail");
  assert.equal(seen[1].options.resume, undefined);
  await assert.rejects(agent.round({ ...s.job, ...round }), (e) => e instanceof Paused);
  assert.equal(seen.length, 3);
});

test("a fresh call that never started, or ended without a result, is an error with every reason", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["resume-gone", [INIT], [], withResult("error", { errors: ["first", "second"] })]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: build: error_during_execution: No conversation found with session ID: 1b7e0d6a/);
  assert.equal(seen.length, 1, "no retry for a call that resumed nothing");
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: build: the stream ended without a result$/);
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: build: the stream ended without a result$/, "an empty stream");
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: build: error_max_turns: first; second$/);
});

test("missingSkills asks in the repo, reads only the init message, and stops the session there", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery([[status, decoy, ...load("review")], [status]]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.missingSkills(["mattpocock-skills:code-review"]), []);
  assert.equal(seen[0].prompt, "Reply OK.");
  assert.equal(seen[0].options.cwd, s.worktree);
  assert.equal(seen[0].options.abortController?.signal.aborted, true);
  await assert.rejects(agent.missingSkills([]), /^Error: the skill check's session did not start$/);
});

test("a reviewer's own reviewer failed passes through, and a rate-limited review pauses", async (t) => {
  const s = setUp(t);
  const failed = { status: "reviewer failed", reason: "the skill is not installed" };
  const { query } = fakeQuery([withResult("review", { structured_output: { report: failed } }), "rate-limit-rejected"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const job = { ...s.job, reviewer: "code-review", from: "abc" };
  assert.deepEqual(await agent.review(job), failed);
  await assert.rejects(agent.review(job), (e) => e instanceof Paused);
});


test("a message after the result does not undo it", async (t) => {
  const s = setUp(t);
  const lost = { type: "system", subtype: "session_writes_lost", error_code: "ENOSPC", lost: ["transcript"], uuid: "l", session_id: BUILDER } as unknown as SDKMessage;
  const { query } = fakeQuery([[...load("round"), lost]]);
  assert.deepEqual(await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round }), { status: "pass", cause: "none" });
});
