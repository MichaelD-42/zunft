# Node factory agents: SDK adapter, Schaumeister, the program's own checks, GitHub tracker, usage check and CLI
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later with every test the plan's tasks list, and `node src/cli.ts` with no arguments exits 2 printing usage
spec: .brain/specs/2026-12-14-node-factory-design.md
plan: .brain/plans/2026-12-14-node-factory-agents.md
source: backlog

Item 2 of the spec's Sequence, built on 011's core. It puts real Claude Code sessions behind the `Agent` port through `@anthropic-ai/claude-agent-sdk`, pinned exactly. It also adds:
- the Schaumeister: PreToolUse denials and records, the Beschau after every green round, and the ruling on a stuck item;
- the program's own checks: the skill log, tests first, and mutation;
- the GitHub Issues tracker;
- the `ci` step;
- the usage check;
- the CLI `node src/cli.ts work <item> | --auto`.

The plan's Constraints hold for every task, with their exact values.

Open behaviour, settled:
- No real model call runs in tests or CI. The SDK is injected as `query` and fed recorded streams that use the SDK's real message shapes.
- The first real run is item 3, attended.
- A resume id the SDK no longer knows falls back to a fresh builder session that reads the kept branch.
- A Bash write outside the worktree is a known limit of the Schaumeister. It carries a `shortcut:` comment and is never claimed as covered.
- The CLI installs `node_modules` with `npm ci --omit=dev` when they're missing, and logs no install output or environment.

Not in scope:
- the `/zunft:work` launcher skill and the plugin version bump (both at cutover);
- the live run (item 3);
- parallel runs;
- the status page (013).

Tests: `node:test` files under `plugins/zunft/test/`, as the plan's tasks list them: `schemas`, `schaumeister`, `checks`, `usage`, `sdk` (fake `query` over `test/fixtures/streams/*.jsonl`), the GitHub tracker through 011's shared suite with a fake `gh`, the `ci` step in `main.test.ts`, and `cli`.
Tunable: none
