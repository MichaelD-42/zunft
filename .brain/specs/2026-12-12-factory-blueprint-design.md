# Factory as a blueprint, per-repo overlays, and a progress band

Agreed with the user in a grilling session on 2026-12-12. Built only after the first loop on brain 0.8.7 has run and `factory_runs.py` has compared it with the 0.8.3 runs; the backlog line naming this spec is split into queue items then. Phase 1 of the band is queue item `007` and ships before the rest.

## Why

The factory's protocol lives in one prose skill of about 2,800 words. Changing a step means editing prose that the orchestrator, the builder brief and the reviewer brief all depend on, and the 0.8.4 to 0.8.7 changes went out without a loop. Repos that run the factory (dotbrain, agentic-game-factory, document-extractor) need their own stages, such as a playtest after the build, and today the builder brief carries them as generic clauses. Queue item 001 went to stuck because a test could not tell a report line from indented prose in `SKILL.md`. Progress is visible only by reading `git log` and the journal.

## What we take from the Open Factory Spec

[Open Factory Spec v0.1](https://github.com/warpdotdev/open-factory-spec) (Warp, first published 2026-12-10) declares a factory as `factory.yaml` with a `blueprint` of stages, natural-language transitions and human gates, plus `workers/<name>/worker.md` and `stages/<name>.md`. Its only runtime is Warp's cloud product. We use it three ways:

- **Readable definition:** the blueprint replaces prose as the place to see the loop.
- **Executable definition:** the orchestrator loads the blueprint and drives it.
- **Benchmarks and per-stage files:** pinned tasks replayed across factory versions, and one prompt file per stage.

Not a goal: running on Warp Factories. We follow v0.1's structure and keys so the vocabulary matches, but we do not validate against its JSON Schemas, and nothing promises compatibility. The default `factory.yaml` also omits two keys v0.1 requires, `repositories` and `workerDefaults`: a plugin default belongs to no repository, and the factory picks no model, since subagents inherit the session's. Not a goal yet: product loops such as scriptorium's extraction pipeline; whether the format fits those is a separate decision after the per-repo factory works on agentic-game-factory.

OFS cannot express what keeps our loop safe (round limits, the progress rule, fixed report lines, a worktree per item, push to trunk), and its gates pause for a human, which the factory never does. These go under `x-brain` extension keys, which v0.1 allows on every object.

## Layout

The plugin ships the default factory:

```text
plugins/zunft/factory/
  factory.yaml                 # schemaVersion "0.1", blueprint, x-brain settings
  workers/orchestrator/worker.md   # workerRole: foreman
  workers/builder/worker.md
  workers/reviewer/worker.md
  workers/note/worker.md
  stages/<name>.md             # one prompt per stage: baseline, round, review, fix-check, ship, stuck, ...
```

`skills/factory/SKILL.md` shrinks to an interpreter: the Rules section (worktrees, single commit to `main`, no force-push, no skipped hooks, checks chained before the push) and "load the effective blueprint and drive it". `skills/factory/scripts/factory_check.py` checks a blueprint. A new user-only skill, `/brain:adapt`, writes and changes a repo's overlay.

## Overlays

A repo's `.brain/factory/factory.yaml` declares only what differs from the plugin's default, with `x-brain.extends: brain`:

- added stages, with the edges they insert;
- replaced stage prompts;
- added workers.

The effective blueprint is the plugin default with the overlay applied, computed at each iteration, so a plugin update reaches every repo without a copy to refresh. An overlay may not remove or bypass the protected stages: build, review, ship and stuck. OFS defines no inheritance between factories, so the merge rules are ours and `factory_check.py` implements them.

Rejected: a full copy per repo. It drifts from the plugin, which is the reason the 2026-11-28 decision put the strategy in a plugin rather than a per-repo file.

## Report fields live in the blueprint

Each worker declares its report lines in its frontmatter under `x-brain.report`: a field name, plus the allowed values where the field is a status (for the builder, `status: [ready, red-baseline, pass, fail, needs-approval]`; for a reviewer, `findings`). The orchestrator and the transitions read field names from there. This gives the contract test a marker it can find, which is what item 001 lacked: the test reads frontmatter instead of searching prose in fenced blocks. When this ships, item 001's branch is dropped and its test is rewritten against the frontmatter.

## Safety invariants

`/brain:adapt` refuses to finish unless `factory_check.py` passes on the effective blueprint:

1. From every stage there is a path to `end` or to stuck, and every cycle carries an `x-brain` no-progress limit whose exit is stuck. Stages carry `x-brain.kind` (`control`, `build`, `review`, `ship`, `note`) and the stage where a cycle re-enters carries `x-brain.noProgressLimit`; the invariants read these keys, never stage names.
2. No review or verify stage runs on the builder's worker.
3. The test suite gates the exit from the build scope, and ship comes only after review.
4. Only `ship` and `note` stages push. A `ship` stage is reachable only through a `review` stage and its prompt names the CI commands before the push; a `note` stage runs on the `note` worker and carries no code. (Restated on 2026-12-12: the note procedure pushes stuck notes, CI defects and closes, so "only ship pushes" would fail the default.)
5. No human gate inside the factory: a gate's answer is `needs-approval`, which leads to stuck. Human approval lives in refine.
6. The blueprint grants nothing: no secrets, no network policy, no permissions.
7. Every field a transition names is declared in some worker's `x-brain.report`.

Before a repo's first real loop on an adapted blueprint, `/brain:adapt` replays one pinned benchmark task on it.

`factory_check.py` needs PyYAML: it imports `yaml`, or is run through `uv run --with pyyaml`; if neither works, `/brain:adapt` stops and says why. The hooks stay stdlib-only and never parse YAML.

## Benchmarks

`.brain/evals/factory/` is a paid eval the user starts by hand, like the other evals. OFS task files pin `startingRepoRefs` to 40-character SHAs, but zunft uses SHA-256 object IDs (64 characters), so pins here are full 64-character IDs. Its first suite holds the six dotbrain items queued on 2026-12-12 and the five agentic-game-factory items from the 0.8.3 runs, each pinned to the commit it was built from. A run replays the suite on a given factory version and reports what `factory_runs.py` measures: rounds, fix rounds, source edits after a red run, findings by severity, tokens per role, and shipped or stuck.

## Progress

**Status file (phase 2).** The orchestrator writes `.brain/.factory-status.json` (machine-local, gitignored) at every stage change: item, stage, round, the last report's status, the suite count, the time. Stage names come from the blueprint, so the status means the same thing for adapted factories.

**Task items.** The orchestrator creates one Claude Code task per queue item at Pick, marks it in progress while the item is built, and completes it when the item ships, or with the suffix `stuck: <why>` when it is set aside. Builders do not write their plan steps as tasks.

**Band.** The brain plugin's own band, a module beside its Python hooks, drawn as one row above the prompt in any session whose repo has queue items or a status file:

`FACTORY ▸ <item> · <stage> · round <n> · suite <passed>/<total> · <N> queued · <S> shipped · <K> stuck · <age>`

The stuck count is red above zero, and the age turns amber after 10 minutes without a new status. Phase 1 (queue item 007) reads git only and shows the item, queued, shipped and stuck. Phase 2 adds stage, round, suite and age from the status file, with git as the fallback when no status file exists.

## Review convergence

Agreed with the user on 2026-12-12 after the zunft 001 and vogt 002 and 003 loops, where first passes returned six to eight Important robustness findings beyond the item, fix rounds answering them widened the surface, and each fix check that found one new Important finding on the fix round's own lines sent the item to stuck. It replaces dotbrain's stuck item `000-second-fix-check` and its reviewer-severity backlog line.

- **Severity.** A reviewer reports each finding at the severity its review skill gave it; disagreement goes in prose, never into the findings line.
- **Scope tag.** Each finding line carries `fix` or `follow-up`. `fix` means it breaks the item's done-when, its spec, a recorded decision, a rubric or a principle, and the line names which; Critical is always `fix`. Only `fix` findings at Critical or Important go to the builder. Important `follow-up` findings are filed after the ship as tickets naming the finding, the reviewer and the item: in zunft through step 8's tracker operations, in dotbrain as backlog lines in the ship's journal commit.
- **Second fix round.** When every Critical or Important `fix` finding of a fix check is new and on a line the last fix round wrote, the item gets one more fix round and a fix check limited to that round's lines. A repeated `fix` finding at any severity, or a `fix` finding on a line the fix round did not write, goes to stuck. At most two fix rounds per item. New `follow-up` findings in a fix check never send an item to stuck.
- **Resume.** When the user settles a stuck item, refine amends it and adds `resume: <branch head>; <open findings, or none>`. The factory then sends the open findings and the ruling to a builder on the kept branch as one fix round and runs the fix check on that round only. The resumed builder takes its baseline on origin/main, not on the kept branch, so `red-baseline` always means main is red and keeps the red-suite rule; a kept branch that is red still gets the fix round with the ruling. A fresh first pass runs only when the item's scope changed.
- **Open behaviour at refine.** Before queueing, refine lists what the item leaves unstated (failure paths, existing state it meets, concurrent writers, labels or state it leaves behind) and settles each with the user, into the item's text or a "not in scope" line.

dotbrain gets this as a port of the same text, built by its own loop first, because that loop builds everything until cutover; zunft's copy follows as its own item. Done when contract tests in each repo's skill tests find the scope tag in the reviewer brief's finding line, the second fix round with its two-round cap and repeat-to-stuck in step 7, the `resume:` line and the open-behaviour step in refine, and the severity clause in the reviewer brief. The real bar is the next loop after the dotbrain port, measured with `factory_runs.py` against the 2026-12-12 baseline (dotbrain: 8 stuck exits in 15 builder runs; vogt: 3 stucks in 4 items) and recorded in the journal.

## One home per rule

Agreed with the user on 2026-12-13, as the refinement of step 3 below. Most of 004 to 007's stuck findings were one rule stated in `SKILL.md`, `factory.yaml` and a worker brief, with a fix landing in one copy and missing the others. Step 3 gives each kind of rule one home:

- **Routing** (which report leads to which stage): only the `when` conditions of `factory.yaml`.
- **What the orchestrator does in a stage:** only `stages/<name>.md`. Stuck becomes `stages/stuck.md`; the note procedure becomes part of `workers/note/worker.md`.
- **What a worker does** (the builder's resume mechanics, a reviewer's re-run, the report lines): only that worker's `worker.md`.
- **`SKILL.md`:** the Rules section and the interpreter: read `factory.yaml`, run the current stage's file, follow the edge whose `when` holds. No step prose.

The orchestrator reads the files itself, with no interpreter script, until overlays (step 4) need a merge. The move changes no behaviour: where two copies disagree, the newer ruling in `decisions.md` wins, and with none the builder answers `needs-approval`. A test fails when a sentence of at least a tuned number of words appears in two of these files, so the next fix cannot land in two places again.

The user set that number to 8 on 2026-12-13, when item 009 was built. The item's bar had pointed at `builder/worker.md:41`, but the Resume bullet shares at most 4 words in a row with that line, so it counts as flagged against `builder/worker.md` through the 8-word clause it shares with line 67, "and the ruling (the user's or the orchestrator's)".

## Order of work

After the 0.8.7 comparison, split into queue items in this order. Each protocol item gets a loop run before the next one, per the rule in `CLAUDE.md`.

0. Review convergence, above: dotbrain's port first, then zunft's copy.
1. The default blueprint and worker files, with `x-brain.report`, describing today's protocol unchanged. Each brief's text moves into its worker file's body and `SKILL.md` points to it, so no report format exists twice; the contract test reads the worker files only, and also checks the step-5 clause that `ready` goes to step 6 (from dropped item 001).
2. `factory_check.py` with the seven invariants, tested against the default and against broken fixtures.
3. The orchestrator drives the blueprint; `SKILL.md` shrinks to the interpreter.
4. Overlays, plus `/brain:adapt` with the check and the one-task replay.
5. The status file, task items, and band phase 2.
6. `.brain/evals/factory/` and its first suite.
7. An overlay for agentic-game-factory, adapted with `/brain:adapt`.
