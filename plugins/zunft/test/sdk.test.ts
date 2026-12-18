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
  write(worktree, "plan.md", "# Plan\n\n## Every place the change reaches\n\n- `src/`\n\n## Tasks\n");
  write(worktree, "src/a.ts", "export const a = 1;\n");
  git(worktree, "add", "-A");
  git(worktree, "commit", "-qm", "base");
  const dir = join(temp(t), ".zunft", "state");
  const saves: { sessionId: string | null; denials: number }[] = [];
  const watch: Watch = {
    sessionId: null,
    records: [],
    skills: [],
    denials: 0,
    save: async () => void saves.push({ sessionId: watch.sessionId, denials: watch.denials }),
  };
  const item = parseItem("012-x", "# Build X\nkind: feature\ndone when: green\nspec: spec.md\nplan: plan.md\n\nBody of X.\n") as Item;
  return { worktree, dir, watch, saves, item, job: { item, worktree, config: DEFAULTS, watch } };
}

const round = { fixRound: 0 as const, findings: [], veto: null, rejected: null };

test("the builder's first call stores its session id before the report, and every later call resumes it", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["baseline", "round", "ship"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.baseline(s.job), { status: "ready" });
  assert.equal(s.watch.sessionId, BUILDER);
  assert.equal(s.saves[0].sessionId, BUILDER, "saved as soon as the init message arrived");
  assert.equal(seen[0].options.resume, undefined);
  await agent.round({ ...s.job, ...round });
  await agent.ship(s.job);
  assert.deepEqual(seen.slice(1).map((c) => c.options.resume), [BUILDER, BUILDER]);
});

test("structured_output is parsed; a malformed one is a typed error", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["round", "malformed"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.round({ ...s.job, ...round }), { status: "pass", cause: "none", suite: { passed: 12, total: 12 } });
  await assert.rejects(agent.round({ ...s.job, ...round }), (e) => e instanceof ReportError && /^round report off its schema/.test(e.message));
});

test("a rate_limit_event updates the usage record", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["round"]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  assert.deepEqual(JSON.parse(readFileSync(join(s.dir, "usage.json"), "utf8")), {
    rateLimitType: "five_hour",
    utilization: 0.5,
    resetsAt: 1797000000,
    status: "allowed_warning",
  });
});

test("the hooks are wired: denied calls get the SDK's deny shape and count, records and Skill calls reach the watch", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round"]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  const denials = seen[0].hookOutputs.filter((o) => Object.keys(o as object).length);
  assert.deepEqual(denials, [
    { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Write outside the item's worktree: /etc/zunft-outside.txt" } },
    {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Bash runs git push, which only the program may run: git push origin HEAD:main",
      },
    },
  ]);
  assert.equal(s.watch.denials, 2);
  assert.deepEqual(s.watch.records, [{ kind: "unplanned", path: "docs/unplanned.md" }], "plan.md lists only src/");
  assert.deepEqual(s.watch.skills, ["mattpocock-skills:tdd"]);
  assert.deepEqual(s.saves.at(-1), { sessionId: BUILDER, denials: 2 }, "each change is saved at once");
  assert.equal(s.saves.length, 5, "the session id, two denials, one record and one skill: a call that changes nothing saves nothing");
});

test("with plan: none nothing is recorded for unplanned files", async (t) => {
  const s = setUp(t);
  const item = { ...s.item, plan: "none" };
  const { query } = fakeQuery(["round"]);
  await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, item, ...round });
  assert.deepEqual(s.watch.records, []);
});

test("every call runs in the worktree with its report's schema; reviewers, Beschau and ruling carry disallowedTools", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["baseline", "round", "review", "beschau", "ship", "ruling"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const from = git(s.worktree, "rev-parse", "HEAD");
  await agent.baseline(s.job);
  await agent.round({ ...s.job, ...round });
  await agent.review({ ...s.job, reviewer: "mattpocock-skills:code-review", from, earlier: [] });
  await agent.beschau({ ...s.job, from });
  await agent.ship(s.job);
  const repoDir = temp(t);
  await agent.rule({ item: s.item, why: "stuck", findings: [], config: DEFAULTS, repo: repoDir });
  const kinds = ["baseline", "round", "review", "beschau", "ship", "ruling"] as const;
  const readOnly = ["Write", "Edit", "NotebookEdit"];
  assert.deepEqual(
    seen.map((c) => c.options.disallowedTools),
    [undefined, undefined, readOnly, readOnly, undefined, readOnly],
  );
  assert.deepEqual(seen.map((c) => c.options.cwd), [s.worktree, s.worktree, s.worktree, s.worktree, s.worktree, repoDir]);
  kinds.forEach((kind, i) => assert.deepEqual(seen[i].options.outputFormat, { type: "json_schema", schema: schema(kind) }, kind));
  assert.deepEqual(seen.map((c) => c.options.settingSources), Array(6).fill(undefined), "user and project settings load");
  assert.deepEqual(seen.map((c) => c.options.model), [undefined, undefined, undefined, "haiku", undefined, undefined]);
  for (const event of ["PreToolUse", "PostToolUse"] as const) assert.ok(seen.every((c) => c.options.hooks?.[event]?.length), event);
  const logs = ["baseline-1", "beschau-1", "review-1", "round-1", "rule-1", "ship-1"].map((n) => `${n}.jsonl`);
  assert.deepEqual(readdirSync(join(s.dir, "log", "012-x")).sort(), logs);
  assert.ok(seen[0].prompt.includes("Body of X."), "the baseline names the item");
  assert.ok(seen[4].prompt.startsWith("012-x "), "the ship call names the item");
});

test("a reviewer runs its skill on the range through the Skill tool; its findings carry its name; a failed call is reviewer failed", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["review", "error"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const report = await agent.review({ ...s.job, reviewer: "mattpocock-skills:code-review", from: "abc1234", earlier: [] });
  assert.deepEqual(report, {
    status: "done",
    findings: [{ reviewer: "mattpocock-skills:code-review", severity: "Important", tag: "fix", file: "src/a.ts", line: 3, summary: "breaks the spec's resume rule" }],
  });
  // A slash command would run a forked skill as the fork, whose report never reaches this session: the Skill tool instead.
  assert.doesNotMatch(seen[0].prompt, /^\//);
  assert.match(seen[0].prompt, /Skill tool with skill mattpocock-skills:code-review and args abc1234\.\.HEAD/);
  assert.deepEqual(await agent.review({ ...s.job, reviewer: "code-review", from: "abc1234", earlier: [] }), {
    status: "reviewer failed",
    reason: "review: error_max_turns: Reached maximum number of turns (50)",
  });
});

test("the Beschau reads the round's diff, the item and the records; the ruling gets the item and findings", async (t) => {
  const s = setUp(t);
  const from = git(s.worktree, "rev-parse", "HEAD");
  write(s.worktree, "src/b.ts", "export const launcher = 1;\n");
  git(s.worktree, "add", "-A");
  git(s.worktree, "commit", "-qm", "b");
  s.watch.records.push({ kind: "unplanned", path: "skills/launcher/SKILL.md" });
  const { query, seen } = fakeQuery(["beschau", "ruling"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.deepEqual(await agent.beschau({ ...s.job, from }), { inScope: false, reason: "adds a launcher skill the item rules out" });
  for (const part of ["+export const launcher = 1;", "unplanned skills/launcher/SKILL.md", "Body of X.", "done when: green"]) assert.ok(seen[0].prompt.includes(part), part);
  const finding = { reviewer: "code-review", severity: "Important" as const, tag: "fix" as const, file: "src/a.ts", line: 3, summary: "breaks the spec's resume rule" };
  const ruling = await agent.rule({ item: s.item, why: "repeated fix findings", findings: [finding], config: DEFAULTS, repo: s.worktree });
  assert.deepEqual(ruling, { rule: true, ruling: "keep the reviewer's reading of the resume rule", openFindings: ["src/a.ts:3 breaks the spec's resume rule"], followUps: ["split the adapter"] });
  for (const part of ["repeated fix findings", "src/a.ts:3 breaks the spec's resume rule", "Body of X."]) assert.ok(seen[1].prompt.includes(part), part);
});

test("the builder is told the fix findings, the veto and why the last round did not count; a fix check, the earlier findings", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery(["round", "round", "review", "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const finding = { reviewer: "code-review", severity: "Important" as const, tag: "fix" as const, file: "src/a.ts", line: 3, summary: "breaks the resume rule" };
  await agent.round({ ...s.job, ...round });
  await agent.round({ ...s.job, fixRound: 2, findings: [finding], veto: "adds a launcher", rejected: "no test-first skill ran" });
  for (const part of ["adds a launcher", "no test-first skill ran"]) assert.ok(!seen[0].prompt.includes(part), part);
  for (const part of ["Important fix src/a.ts:3 breaks the resume rule", "adds a launcher", "no test-first skill ran", "Fix round 2"])
    assert.ok(seen[1].prompt.includes(part), part);
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc", earlier: [] });
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc", earlier: [finding] });
  assert.ok(!seen[2].prompt.includes("breaks the resume rule"));
  assert.ok(seen[3].prompt.includes("Important fix src/a.ts:3 breaks the resume rule"));
  const paragraphs = (i: number) => seen[i].prompt.split("\n\n").length;
  assert.equal(paragraphs(1), paragraphs(0) + 2, "the veto and the rejection add a paragraph each, and only when given");
  assert.equal(paragraphs(3), paragraphs(2) + 1, "the earlier findings add a paragraph, and only in a fix check");
});

test("each stream is logged to log/<name>/<step>-<n>.jsonl, with tokens masked", async (t) => {
  const s = setUp(t);
  const leak = { type: "assistant", message: { id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: `key ${TOKEN} here and ${TOKEN}` }], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }, parent_tool_use_id: null, uuid: "u", session_id: BUILDER } as unknown as SDKMessage;
  const { query } = fakeQuery([[leak, ...load("baseline")], "round", "round", "round"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.baseline(s.job);
  await agent.round({ ...s.job, ...round });
  await agent.round({ ...s.job, ...round, fixRound: 1 });
  const logs = join(s.dir, "log", "012-x");
  assert.deepEqual(readdirSync(logs).sort(), ["baseline-1.jsonl", "fix-1.jsonl", "round-1.jsonl"]);
  const text = readFileSync(join(logs, "baseline-1.jsonl"), "utf8");
  assert.equal(text.split("\n").filter(Boolean).length, 4);
  assert.ok(!text.includes(TOKEN));
  assert.ok(text.includes("key sk-" + "ant-*** here and sk-" + "ant-***"), "every token in a message");
  await agent.round({ ...s.job, ...round });
  assert.ok(existsSync(join(logs, "round-2.jsonl")));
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
});

test("a resume the SDK no longer knows falls back to a fresh builder session that reads the kept branch", async (t) => {
  const s = setUp(t);
  s.watch.sessionId = BUILDER;
  const { query, seen } = fakeQuery(["resume-gone", "fresh-round"]);
  const report = await makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round });
  assert.equal(report.status, "fail");
  assert.equal(seen[0].options.resume, BUILDER);
  assert.equal(seen[1].options.resume, undefined);
  assert.match(seen[1].prompt, /git log/);
  assert.equal(s.watch.sessionId, "2c8f1e7b-6d20-4d66-9e1f-4a7b3c0d5e22");
});

test("a builder call that fails is an error naming the step, not a report", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["error"]);
  await assert.rejects(makeAgent({ query, dir: s.dir, repo: s.worktree }).round({ ...s.job, ...round }), /^Error: round: error_max_turns: Reached maximum number of turns \(50\)$/);
});

test("reviewersInstalled reads the init message's skills and commands", async (t) => {
  const s = setUp(t);
  const { query } = fakeQuery(["review", "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.equal(await agent.reviewersInstalled(["mattpocock-skills:code-review", "code-review"]), true);
  assert.equal(await agent.reviewersInstalled(["mattpocock-skills:code-review", "ponytail:ponytail-review"]), false);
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
  for (const file of readdirSync(FIXTURES))
    for (const m of load(file.slice(0, -6)) as unknown as Record<string, unknown>[]) {
      const key = m.type === "system" ? `system/${m.subtype}` : m.type === "result" ? `result/${m.subtype === "success" ? "success" : "error"}` : String(m.type);
      assert.ok(required[key], `${file}: ${key}`);
      for (const field of required[key]) assert.ok(Object.hasOwn(m, field), `${file}: ${key} lacks ${field}`);
    }
});

const OTHER = "9f000000-0000-4000-8000-000000000009";
const INIT = load("baseline")[0];
const status = { type: "system", subtype: "status", status: null, uuid: "s", session_id: OTHER } as unknown as SDKMessage;
/** Not a system message, though it carries init's fields: it must never be read as one. */
const decoy = { ...INIT, type: "stream_event", session_id: OTHER, skills: [], slash_commands: [] } as unknown as SDKMessage;
const withResult = (name: string, change: object) => load(name).map((m) => (m.type === "result" ? { ...m, ...change } : m)) as SDKMessage[];
const writeCall = (path: string) =>
  ({
    type: "assistant",
    message: { id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "tool_use", id: "toolu_w", name: "Write", input: { file_path: path, content: "x" } }], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } },
    parent_tool_use_id: null,
    uuid: "w",
    session_id: OTHER,
  }) as unknown as SDKMessage;

test("an item with no plan, or a plan file that is missing, records no unplanned file; its prompt says plan: none", async (t) => {
  for (const plan of [null, "missing.md"]) {
    const s = setUp(t);
    const { query, seen } = fakeQuery(["round", "baseline"]);
    const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
    const item = { ...s.item, plan };
    await agent.round({ ...s.job, item, ...round });
    assert.deepEqual(s.watch.records, [], String(plan));
    await agent.baseline({ ...s.job, item });
    if (plan === null) assert.ok(seen[1].prompt.includes("plan: none") && !seen[1].prompt.includes("null"));
  }
});

test("only the init message sets the builder's session, and a reviewer's never does", async (t) => {
  const s = setUp(t);
  const baseline = load("baseline");
  const { query } = fakeQuery([[baseline[0], status, decoy, ...baseline.slice(1)], "review"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await agent.baseline(s.job);
  assert.equal(s.watch.sessionId, BUILDER);
  s.watch.sessionId = null;
  await agent.review({ ...s.job, reviewer: "code-review", from: "abc", earlier: [] });
  assert.equal(s.watch.sessionId, null);
});

test("a resumed session that fails or breaks after it started is an error, not a fresh start", async (t) => {
  const s = setUp(t);
  s.watch.sessionId = BUILDER;
  const { query, seen } = fakeQuery(["error", [INIT, new Error("socket closed")]]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: round: error_max_turns: Reached maximum number of turns \(50\)$/);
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
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: round: error_during_execution: No conversation found with session ID: 1b7e0d6a/);
  assert.equal(seen.length, 1, "no retry for a call that resumed nothing");
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: round: the stream ended without a result$/);
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: round: the stream ended without a result$/, "an empty stream");
  s.watch.sessionId = null;
  await assert.rejects(agent.round({ ...s.job, ...round }), /^Error: round: error_max_turns: first; second$/);
});

test("reviewersInstalled asks in the repo, reads only the init message, and stops the session there", async (t) => {
  const s = setUp(t);
  const { query, seen } = fakeQuery([[status, decoy, ...load("review")], [status]]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  assert.equal(await agent.reviewersInstalled(["mattpocock-skills:code-review"]), true);
  assert.equal(seen[0].prompt, "Reply OK.");
  assert.equal(seen[0].options.cwd, s.worktree);
  assert.equal(seen[0].options.abortController?.signal.aborted, true);
  assert.equal(await agent.reviewersInstalled([]), false, "a stream without init");
});

test("a reviewer's own reviewer failed passes through, and a rate-limited review pauses", async (t) => {
  const s = setUp(t);
  const failed = { status: "reviewer failed", reason: "the skill is not installed" };
  const { query } = fakeQuery([withResult("review", { structured_output: { report: failed } }), "rate-limit-rejected"]);
  const agent = makeAgent({ query, dir: s.dir, repo: s.worktree });
  const job = { ...s.job, reviewer: "code-review", from: "abc", earlier: [] };
  assert.deepEqual(await agent.review(job), failed);
  await assert.rejects(agent.review(job), (e) => e instanceof Paused);
});

test("a denied call stays denied when its count cannot be saved", async (t) => {
  const s = setUp(t);
  s.watch.save = async () => {
    if (s.watch.denials) throw new Error("ENOENT: rename .zunft/state/012-x.json.tmp");
  };
  const baseline = load("baseline");
  const { query, seen } = fakeQuery([[baseline[0], writeCall("/etc/zunft-outside.txt"), ...baseline.slice(1)]]);
  assert.deepEqual(await makeAgent({ query, dir: s.dir, repo: s.worktree }).baseline(s.job), { status: "ready" });
  assert.equal((seen[0].hookOutputs[0] as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(s.watch.denials, 1, "the count stays in memory for the next save");
});

test("the ruling's tool calls are checked like any other, in the repo", async (t) => {
  const s = setUp(t);
  const ruling = load("ruling");
  const { query, seen } = fakeQuery([[ruling[0], writeCall("/etc/zunft-outside.txt"), ruling[1]]]);
  const report = await makeAgent({ query, dir: s.dir, repo: s.worktree }).rule({ item: s.item, why: "stuck", findings: [], config: DEFAULTS, repo: s.worktree });
  assert.equal(report.rule, true);
  assert.deepEqual(seen[0].hookOutputs, [
    { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Write outside the item's worktree: /etc/zunft-outside.txt" } },
  ]);
});
