# Node factory cutover: zunft doctor in TypeScript, /zunft:work launches the program, the blueprint and Python go
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later including `test/doctor.test.ts`; `node src/cli.ts doctor` in this repo prints one line per check and exits 0; and `git ls-files plugins/zunft/factory plugins/zunft/tests plugins/zunft/skills/work/scripts pyproject.toml uv.lock` prints nothing
spec: .brain/specs/2026-12-17-node-factory-cutover-design.md
plan: .brain/plans/2026-12-17-node-factory-cutover.md
source: backlog

Item 4 of the Node factory's Sequence, after the attended live run has shipped 014. Build it by hand with the Node program, attended: `node plugins/zunft/src/cli.ts work 015-node-factory-cutover`. Never run it through `/loop /zunft:work`, which this item deletes.

`doctor.py` becomes `src/doctor.ts` and `node src/cli.ts doctor` (checks origin, ci, gh, plugins, versions with ponytail pinned at 5.4.0, auth; read-only, never blocks, exit 0), and `work --auto` logs its non-`ok` lines once. `factory_runs.py` is dropped, not ported. `/zunft:work` launches `node <plugin root>/src/cli.ts work --auto` in the background and explains the exit codes; a missing `.zunft/config.json` prints `run /zunft:setup` and exits 1, and `/zunft:setup` writes that file. The blueprint (`factory/`), `skills/work/scripts/`, `plugins/zunft/tests/`, `pyproject.toml`, `uv.lock`, `.brain/scripts/mutate.sh` and `test_mutate.py`, the `pytest` CI job and the Python `.gitignore` and `ci` lines are deleted. The decisions, glossary terms, backlog lines and doc lines the plan's tasks 6 and 7 name are deleted or rewritten exactly as listed. The plugin goes to 0.5.0. The spec and the plan's Constraints hold with exact values.

Not in scope: porting `factory_runs.py`, tests of skill or doc wording, changes to the program's loop, routing or agents beyond doctor and the CLI, requeueing 016.

Tests: new `plugins/zunft/test/doctor.test.ts` with a temp home and repo (each check's ok and missing line, versions changed and ok, plugins merged from three settings files with the local file winning, auth for ANTHROPIC_API_KEY, CLAUDE_CODE_OAUTH_TOKEN and neither, no file changed); `test/cli.test.ts` (doctor exits 0 with six lines, usage names doctor, a missing config prints `run /zunft:setup` and exits 1).
Tunable: none
