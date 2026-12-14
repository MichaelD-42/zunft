# Node factory core: the loop as a tested Node program, driven by a fake agent
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later, and `test/route.test.ts` has a case for every edge in the plan's Routing table, and `test/main.test.ts` ships one item to a temp origin as one commit through the fake agent
spec: .brain/specs/2026-12-14-node-factory-design.md
plan: .brain/plans/2026-12-14-node-factory-core.md
source: backlog

Item 1 of the spec's Sequence. It builds the program's deterministic core in TypeScript under `plugins/zunft/src/`:
- the queue parser
- the config and state with the lock
- the `fixLines` port
- routing as a pure function
- the backlog tracker
- the secret scan
- `main()` over the git, tracker and agent ports

A fake agent stands in for every agent step: no SDK, no `gh`. The current factory (`factory/`, `skills/work/`, the Python scripts and tests, the pytest CI job) stays untouched and keeps running. The plan's Constraints hold for every task, with exact values.

Open behaviour, settled:
- **State location.** `.zunft/state/` lives in the checkout the program runs from. The program adds `.zunft/state/` to `.git/info/exclude` itself the first time it writes state, idempotently, and never edits `.gitignore` for it.
- **Missing config.** A repo with no `.zunft/config.json` on `origin/main` routes sync to close, with "no .zunft/config.json". It never falls back to defaults silently.
- **Old and new together.** The old `/zunft:work` and this program never run on the same queue at once. In this item nothing starts the program outside its tests, so no lock is shared with the old loop.
- **Temp repos.** Tests create their repos under the OS temp dir and delete them, and never touch this repo's git state.
- **Leftovers.** The item leaves no labels or state behind outside tests.

Not in scope:
- the SDK adapter, the Schaumeister's checks and Beschau, the program's own skill, test-first and mutation checks of a builder, the GitHub Issues tracker, the usage check, and the CLI and `/zunft:work` launcher (all item 2)
- the `factory_runs` and `doctor` ports (cutover)

Tests: `node:test` files under `plugins/zunft/test/`, as the plan's tasks list them.
- Unit tests for the queue parser, config, state and lock, fixLines (ported case by case from `tests/test_fix_lines.py`), routing (one case per edge, plus the backlog's dead ends), the tracker (a shared suite) and the secret scan.
- One behaviour test, `test/main.test.ts`: a temp repo with a bare origin and a scripted fake agent cover a clean ship, a fix round, stuck, a ruling, resume after a crash, `--auto` draining two items, and a staged token.
Tunable: none
