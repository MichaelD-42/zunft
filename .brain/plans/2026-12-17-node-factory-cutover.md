# Plan: Node factory cutover

- **Spec:** `.brain/specs/2026-12-17-node-factory-cutover-design.md`; background in `.brain/specs/2026-12-14-node-factory-design.md`, Sequence item 4.
- **Builds on:** 011, 012, 013 and 014 (shipped by the attended live run). Line numbers are from 2026-12-17; find the identifiers.
- **What it does:** `zunft doctor` in TypeScript, `/zunft:work` as a launcher, `/zunft:setup` writing `.zunft/config.json`, and every file of the blueprint factory and of Python deleted, with the brain and docs brought in line.

## Every place the change reaches

- **New:** `plugins/zunft/src/doctor.ts`, `plugins/zunft/test/doctor.test.ts`.
- **`plugins/zunft/src/cli.ts`:** the `doctor` command and its usage line; `work --auto` runs doctor once and logs non-`ok` lines; a missing `.zunft/config.json` prints `run /zunft:setup` and exits 1. Tests in `test/cli.test.ts`.
- **`plugins/zunft/skills/work/SKILL.md`:** rewritten as the launcher.
- **`plugins/zunft/skills/setup/SKILL.md`:** one step writing `.zunft/config.json` when missing.
- **Deleted:**
  - `plugins/zunft/factory/` (factory.yaml, stages/, workers/)
  - `plugins/zunft/skills/work/scripts/` (doctor.py, factory_check.py, factory_runs.py, fix_lines.py)
  - `plugins/zunft/tests/`
  - root `pyproject.toml`, `uv.lock`
  - `.brain/scripts/mutate.sh`, `.brain/scripts/test_mutate.py`
- **`.github/workflows/test.yml`:** delete the `pytest` job; the `node` job stays.
- **`.gitignore`:** delete `__pycache__/`, `.pytest_cache/`, `.venv/`.
- **`.zunft/config.json`:** `ci` keeps only `cd plugins/zunft && npm ci && npm run typecheck && npm test`.
- **`plugins/zunft/.claude-plugin/plugin.json`:** version 0.5.0; description: queued items are built by the Node program through Claude Code sessions to trunk.
- **Docs:** `README.md`, `plugins/zunft/README.md`, `docs/factory-loop.md`, `docs/agents/triage-labels.md` (see task 6).
- **Brain:** `.brain/decisions.md`, `.brain/glossary.md`, `.brain/backlog.md` (see task 7).

## Constraints

- **doctor's lines, in this order:** `origin`, `ci`, `gh`, `plugins`, `versions`, `auth`. Each starts with `ok `, `missing ` or `changed `. Wording after the word follows doctor.py's (`plugins/zunft/skills/work/scripts/doctor.py` before deletion). `auth` is always `ok` and names the source: `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, or `Claude Code login`.
- **Pins:** `TESTED = {"mattpocock-skills": "1.3.1", "ponytail": "5.4.0"}`, a constant in `doctor.ts`. The installed version is read from `<home>/.claude/plugins/installed_plugins.json`, user scope or this repo's `projectPath`, as doctor.py did.
- **Enabled plugins:** the merge of `<home>/.claude/settings.json`, `<repo>/.claude/settings.json` and `<repo>/.claude/settings.local.json`, later files winning, as doctor.py did.
- **doctor never writes a file, never blocks and always exits 0.** `doctor(home, repo, env)` is pure apart from reads; only the CLI passes `os.homedir()`, the repo and `process.env`.
- **Launcher:** runs `node <plugin root>/src/cli.ts work --auto` from the repo root in the background; plugin root is two directories above the skill's base directory; exit codes 0 done, 1 error or lock held, 2 usage, 3 paused. No `/loop`.
- **Version:** 0.5.0.

## Tasks, in order

1. **doctor.** Port the checks into `src/doctor.ts`. Test (`test/doctor.test.ts`, temp home and repo): each check's `ok` and `missing` line; `versions` `changed` for a pinned plugin at another version and `ok` at the pin; `plugins` merging the three settings files with the local file winning; `auth` for `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN` and neither; no file in home or repo changes.
2. **CLI.** `doctor` command and usage line; `work --auto` logs doctor's non-`ok` lines once at start; missing config prints `run /zunft:setup`, exit 1. Test (`test/cli.test.ts`): `doctor` exits 0 and prints six lines; the usage names `doctor`; a repo without `.zunft/config.json` gives the message and exit 1.
3. **Launcher skill.** Rewrite `skills/work/SKILL.md`: frontmatter description "Use to start the zunft factory on this repo's queue: runs the Node program until the queue is empty or it pauses"; body as in Constraints. No test (wording).
4. **Setup step.** Add the `.zunft/config.json` step to `skills/setup/SKILL.md`. No test (wording).
5. **Delete.** Every path under Deleted; the `pytest` job; the `.gitignore` and `.zunft/config.json` lines. Check: `git ls-files plugins/zunft/factory plugins/zunft/tests plugins/zunft/skills/work/scripts pyproject.toml uv.lock` prints nothing, and `rg -n "python3|pytest|uv run|factory\.yaml|stages/|workers/" --hidden -g '!.brain/journal/**' -g '!.brain/specs/**' -g '!.brain/plans/**'` finds no live reference.
6. **Docs.**
   - `README.md`: the loop builds items through the Node program, not builder and reviewer subagents (:5); drop the dotbrain-takes-over sentence (:9); `/zunft:work` starts the program, no `/loop` (:34, :38); drop "the factory blueprint and worker briefs" (:42); the dev command is `cd plugins/zunft && npm ci && npm run typecheck && npm test` (:51).
   - `plugins/zunft/README.md`: drop "(preview)" and "still runs the prose loop until cutover" (:13-20); name `node <plugin>/src/cli.ts doctor` instead of doctor.py (:39).
   - `docs/factory-loop.md`: describe the program's steps (`sync → ci → pick → … → close`) instead of the blueprint and the orchestrator (:11, :17, :23, :31); stopping is Ctrl-C or the lock, not ending a `/loop`.
   - `docs/agents/triage-labels.md:10` and the same line in `plugins/zunft/skills/setup/templates/docs/agents/triage-labels.md` if present: `/brain:refine` → `/zunft:refine`.
7. **Brain.**
   - **decisions.md, delete:** "The report-contract test waits for the blueprint's worker frontmatter…" (2026-12-12); "zunft builds the blueprint factory beside dotbrain's prose factory…" (2026-12-12); "The default blueprint's close stage is…" (2026-12-13); "In the default blueprint only `round` leads back to itself…" (2026-12-13); "`factory_check.py` takes the stuck stage to be a `note` stage…" (2026-12-13); "Fix-check finding lines carry no repeat/new/outside marker; the orchestrator decides" (2026-12-13); "The blueprint's sync stage leads to close when origin/main has no tracker mapping" (2026-12-13); "A resumed item takes its baseline on origin/main; the second fix round has its own stages" (2026-12-13).
   - **decisions.md, rewrite:** "The orchestrator resolves a stuck item itself…" and "The orchestrator rules once per item…" say "the Schaumeister" instead of "the orchestrator" and drop references to stage files; "zunft's skills are `work`, `refine` and `setup`…" drops "worker files"; "Pocock and ponytail stay plugins, pinned…" names `doctor.ts` instead of doctor.py.
   - **decisions.md, add:** `## 2026-12-17: The Node program is zunft's only factory; the blueprint and Python are gone`, with `Replaces:` naming the deleted "zunft builds the blueprint factory beside dotbrain's prose factory" and `Lost:` from the spec.
   - **glossary.md, delete:** Blueprint, Stage, Note procedure, Worker.
   - **glossary.md, rewrite:** Orchestrator becomes "The Node program's loop (`main()` in `plugins/zunft/src/main.ts`): it picks items, runs agents, counts rounds and routes on their reports; it never edits code." Fix check drops "then ponytail".
   - **backlog.md, delete:** "Warn against running dotbrain's `brain:factory` and `/zunft:work` on the same queue…", "Protect a ruling the user wrote into a resettled item…", "Define the builder's report when the resume baseline's switch back fails…", "Make `factory_check.py` read meaning, not substrings…", "Close the default blueprint's dead ends…", "Keep a fix-round `status: pass` that does not count by step 6's rules out of `fix-check`…", "Blueprint steps 4 to 7 of .brain/specs/2026-12-12-factory-blueprint-design.md…".
   - **backlog.md, add:** "The Node program logs tokens per role in `.zunft/state/log/` and `zunft serve` shows them, replacing factory_runs.py (.brain/specs/2026-12-17-node-factory-cutover-design.md)".
8. **Version.** plugin.json 0.5.0 and its description.

## Review focus

- Does anything still call a deleted file: a skill, a doc, CI, `.zunft/config.json`, a hook, `.brain/scripts/`?
- Is doctor truly read-only and non-blocking, including when `installed_plugins.json` or a settings file is missing or malformed?
- Does the launcher find the plugin root from the installed plugin cache as well as from this repo's checkout?
- Did any decision that still holds for the Node program get deleted rather than rewritten?
