# Node factory agents: SDK adapter, Schaumeister, the program's own checks, GitHub tracker, usage check and CLI
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later with every test the plan's tasks list, and `node src/cli.ts` with no arguments exits 2 printing usage
spec: .brain/specs/2026-12-14-node-factory-design.md
plan: .brain/plans/2026-12-14-node-factory-agents.md
source: backlog
ruled: orchestrator
resume: 170d6d2; Important fix: decision 2026-12-14 (every step replays after a crash) and Make Operations Idempotent principle plugins/zunft/src/main.ts:303 replayed ship's git show <merge-base>:<queue file> has no catch, so when the builder merged a main that had already lost the queue file, the ship step throws on every replay and never finishes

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

Orchestrator ruling (2026-12-15): the second fix check's main.ts:303 finding is fixed the way the reviewer pointed to: the replayed ship's read of the queue file at the merge-base gets back the catch the HEAD^ read had, so a failed read skips markShipped and the replay finishes instead of throwing; a test pins that the replay finishes when the merge-base has no queue file. The main.ts:302 finding (a branch kept from an earlier stuck pick has a merge-base before the current pick, so a replay can read an outdated source: line) moves out of this item's scope into a backlog follow-up: it needs the pick to carry the item's source in state, a design change beyond this item.
