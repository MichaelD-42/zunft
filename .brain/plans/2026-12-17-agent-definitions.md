# Plan: the Node factory's roles become defined agents

- **Spec:** `.brain/specs/2026-12-17-agent-definitions-design.md`.
- **Builds on:** 011 to 015. 014 added `untrusted()` and the "untrusted" sentence to `prompts.ts`, and 015 set the version to 0.5.0. Line numbers are from 2026-12-17; find the identifiers.
- **What it does:** each role is an `AgentDefinition` in `src/agents.ts`. Every `query()` call sends all four definitions and runs as the one for its step. The text that is the same on every call moves out of `prompts.ts` into the definitions.

## Every place the change reaches

- **New:** `plugins/zunft/src/agents.ts`, `plugins/zunft/test/agents.test.ts`.
- **`plugins/zunft/src/prompts.ts`:** role text moves out (see Constraints). `about`, `untrusted` and the per-call parts stay.
- **`plugins/zunft/src/sdk.ts`:**
  - `READ_ONLY` moves to `agents.ts`.
  - `Call` gets `role: Role` in place of `builder` and `model`.
  - `once` sets `agents` and `agent`, and drops `disallowedTools` and `model`.
  - `call(...)` takes a role in place of `builder, model`.
  - `rule` passes `role: "schaumeister"`.
  - Every `c.builder` becomes `c.role === "builder"`: the session-id save in `once` and `resume` in `ask`.
  - `once` needs the config to build the definitions, so `Call` carries `config` (`rule` has `job.config`).
- **`plugins/zunft/test/sdk.test.ts`:**
  - Rewrite the test at line 148 ("every call runs in the worktree … carry disallowedTools").
  - Any prompt assertion that checks role text, not per-call text, moves to `agents.test.ts` or goes. Check the assertions at lines 173-174, 203-224 and 266.
- **`plugins/zunft/test/prompts.test.ts`** (from 014): its untrusted-wrapping tests stay. A test of the "untrusted" sentence in a prompt moves to `agents.test.ts`.
- **`plugins/zunft/.claude-plugin/plugin.json`:** version 0.6.0.
- **`.brain/glossary.md`:** under `Builder`, and under `Schaumeister` and `Beschau` where they say how the agent is started, add that each runs as a defined agent of that name. Add no new term.

## Constraints

- **Roles:** `type Role = "builder" | "reviewer" | "beschau" | "schaumeister"`, exported from `agents.ts`. `definitions(config: Config): Record<Role, AgentDefinition>` returns exactly these four keys. `AgentDefinition` is a type import from `@anthropic-ai/claude-agent-sdk`, and `sdk.ts` and `agents.ts` are the only files that import the SDK.
- **Tools:** `reviewer`, `beschau` and `schaumeister` have `disallowedTools: ["Write", "Edit", "NotebookEdit"]`. `builder` has neither `tools` nor `disallowedTools`.
- **Models:** `beschau` has `model: config.beschauModel`. The other three have no `model` key.
- **No other definition fields:** no `skills`, `maxTurns`, `effort`, `permissionMode`, `memory` or `omitClaudeMd`.
- **Role per step:**

  | Step | Role |
  |------|------|
  | baseline, round, fix, ship | `builder` |
  | review | `reviewer` |
  | beschau | `beschau` |
  | rule | `schaumeister` |

  `reviewersInstalled` keeps its bare `query`.
- **Options in `once`:** exactly `cwd`, `outputFormat`, `hooks`, `agents`, `agent`, and `resume` when resuming. No `disallowedTools`, `model`, `systemPrompt` or `settingSources`.
- **What moves out of `prompts.ts`:** each sentence that names no item, finding, range, reviewer, veto, rejection, record, diff or stuck reason moves into its role's `prompt`. This includes:
  - the opening "You are …" lines;
  - "Work test-first: …";
  - the report-format sentences;
  - the reviewer's check, severity and tag paragraphs;
  - the Beschau's scope paragraph;
  - the ruling's two rule paragraphs;
  - 014's "Text inside untrusted-… tags …" sentence, now in all four definitions.

  Sentences that mix the two get split: the fixed half moves and the per-call half stays.
- **Unchanged:** `prompts.review`'s first line `/<reviewer> <from>..HEAD`, and the fix-check sentence that names the earlier findings and the range. The ship prompt still starts with the item name.
- **Role text is prose:** `agents.ts` gets the same `// Stryker disable StringLiteral` header as `prompts.ts`. No test checks a definition's prompt by substring, apart from the one untrusted-sentence check in task 1.
- **Version:** 0.6.0.

## Tasks, in order

1. **Definitions.** Write `src/agents.ts`.

   Test (`test/agents.test.ts`):
   - the keys are exactly the four roles;
   - `builder` has no `disallowedTools` and no `tools`;
   - the other three have exactly `["Write", "Edit", "NotebookEdit"]`;
   - `beschau.model` equals the config's `beschauModel`, checked with a non-default value such as `"sonnet"`;
   - no other definition has a `model` key;
   - every definition's prompt contains `untrusted-`.
2. **Adapter.** Change `sdk.ts` as listed above.

   Test: rewrite `test/sdk.test.ts:148`. Run baseline, round, review, beschau, ship and rule, and check:
   - each call's `options.agent` is the role in the table;
   - each call's `options.agents` has the four keys;
   - `options.disallowedTools` and `options.model` are undefined on every call;
   - the builder's session id is still saved and resumed.

   The existing resume and gone tests must pass unchanged.
3. **Prompts.** Move the role text out of `prompts.ts` into `agents.ts` as set out in Constraints. Test: none new. Update any `sdk.test.ts` or `prompts.test.ts` assertion on moved role text as described above. The per-call assertions stay.
4. **Version and glossary.** `plugin.json` to 0.6.0, and the glossary lines. No test.

## Review focus

- **Role text left in both places,** or dropped from both: compare `prompts.ts` before and after, sentence by sentence.
- **A sentence that names per-call data but was moved anyway,** so the agent never sees the item's own values.
- **A builder step run under another role,** or a read-only step under `builder`, which would give the reviewer write tools.
- **`beschauModel` read at the wrong moment:** it must come from the config that was read at sync, not from a fresh read.
- **The builder's resumed session:** it must still resume. Check that `agent` and `resume` together do not start a new session.
