# Cutover: the Node program becomes the factory, and the blueprint and Python go

Item 4 of `.brain/specs/2026-12-14-node-factory-design.md`'s Sequence, refined on 2026-12-17. It runs after the attended live run (backlog: item 3, which ships `014-untrusted-ci-output` by hand). It is built by the Node program itself, attended, with `node src/cli.ts work 015-node-factory-cutover`, never by `/loop /zunft:work`, so the old loop never deletes itself mid-run.

## Changes

1. **`zunft doctor`.** `doctor.py` is ported to `src/doctor.ts` and the CLI command `node src/cli.ts doctor`. It keeps doctor.py's checks: origin and `origin/main`, a `.github/workflows/*.yml`, `gh` on PATH, mattpocock-skills and ponytail enabled in the merged settings, and the installed versions against a pin constant `TESTED = {"mattpocock-skills": "1.3.1", "ponytail": "5.4.0"}` (raised from 5.3.3: three factory items ran on 5.4.0 on 2026-12-15). It adds the auth line the 2026-12-14 spec asked for: `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, or the Claude Code login when neither is set. It drops the `.claude/worktrees/` exclude, since the program keeps worktrees under `.zunft/state/` and writes its own exclude. It prints one `ok`, `missing` or `changed` line per check, writes no file and always exits 0. It takes the home directory and the repo as parameters; only the CLI passes the real ones. `work --auto` runs it once at start and writes every line that is not `ok` to its log; it never blocks.
2. **`factory_runs.py` is dropped, not ported.** It reads Claude Code transcripts; the program already sees every SDK result message. A backlog line asks the program to log tokens per role in `.zunft/state/log/` and `serve` to show them. This amends the 2026-12-14 spec's "after porting doctor and factory_runs".
3. **`/zunft:work` becomes a launcher.** Its SKILL.md runs `node <plugin root>/src/cli.ts work --auto` from the repo root in the background, then reports the exit code: 0 done, 1 error or lock held, 2 usage, 3 paused. The plugin root is two directories above the skill's base directory. It needs no `/loop`: the program loops itself. When `.zunft/config.json` is missing, the CLI prints `run /zunft:setup` and exits 1. The README says a plain terminal suits an overnight run better.
4. **`/zunft:setup` writes the config.** One new step: if `.zunft/config.json` is missing, write one with the tracker setup chose and the CI commands read from the repo's workflow, and confirm them with the user. Its wording is left to evals.
5. **Deleted.** `factory/` (factory.yaml, stages/, workers/), `skills/work/scripts/` (doctor.py, factory_check.py, factory_runs.py, fix_lines.py), `plugins/zunft/tests/` (including test_skills.py: wording is left to evals), root `pyproject.toml` and `uv.lock`, `.brain/scripts/mutate.sh` and `.brain/scripts/test_mutate.py`, the `pytest` job in `.github/workflows/test.yml`, the Python entries in `.gitignore`, and the two Python commands in `.zunft/config.json`'s `ci`.
6. **Brain and docs.** The plan lists by heading each decision, glossary term and backlog line to delete or rewrite, and each doc line to change. The builder follows the list.
7. **Version.** `plugins/zunft/.claude-plugin/plugin.json` goes from 0.4.1 to 0.5.0, and its description says the program builds items, not subagents of a session.

## Not in scope

- Porting `factory_runs.py`.
- Tests of skill wording.
- Changes to the Node program's loop, routing or agents beyond doctor, the CLI command and the missing-config message.
- Requeueing 016 (the audit step): that follows this item.

Lost: `factory_runs.py`'s transcript summary until the program logs tokens per role; the pytest checks on setup and refine wording; Python as a second toolchain for `.brain/scripts`.
