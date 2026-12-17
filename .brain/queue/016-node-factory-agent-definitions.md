# Run the Node factory's roles as defined agents instead of seed prompts
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later, including `test/agents.test.ts` and the rewritten role test in `test/sdk.test.ts`; and the `options` object built in `once` in `src/sdk.ts` has no `disallowedTools` or `model` key
spec: .brain/specs/2026-12-17-agent-definitions-design.md
plan: .brain/plans/2026-12-17-agent-definitions.md
source: backlog

Runs after 015 (the cutover) and is built by the Node program. Each role becomes an `AgentDefinition` in a new `src/agents.ts`:
- `builder` runs baseline, round, fix and ship;
- `reviewer`, `beschau` and `schaumeister` run review, the Beschau and the ruling, and are read-only.

Every `query()` call sends all four through `agents` and runs as its role through `agent`. The role text that is the same on every call moves out of `prompts.ts` into the definitions, including 014's "untrusted" sentence. The per-call parts and `untrusted()` stay in `prompts.ts`. Tool blocks and the Beschau's model move from the session options into the definitions. The plugin goes to 0.6.0.

Running as an agent replaces Claude Code's default system prompt, so the builder's role prompt must say how it works and commits. `settingSources` stays unset, so CLAUDE.md, plugins and skills still load.

Not in scope:
- preloading skills per role (backlog);
- `maxTurns` or `effort`;
- plugin agent files;
- special handling for a builder session started before 0.6.0, which resumes as `builder`;
- changing the `beschauModel` config key.

Tests:
- **New `plugins/zunft/test/agents.test.ts`:**
  - the definitions are exactly the four roles;
  - `builder` blocks no tools;
  - `reviewer`, `beschau` and `schaumeister` each block exactly Write, Edit and NotebookEdit;
  - `beschau`'s model is the config's `beschauModel`, tested with a non-default value;
  - no other definition sets a model;
  - every definition's prompt contains `untrusted-`.
- **`plugins/zunft/test/sdk.test.ts:148` rewritten:**
  - each step's call runs as its role: baseline, round, fix and ship as `builder`, review as `reviewer`, Beschau as `beschau`, ruling as `schaumeister`;
  - every call carries all four definitions;
  - no call sets `disallowedTools` or `model`;
  - the builder's session still resumes.
- Role text is not tested by substring.

Tunable: none
