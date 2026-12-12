# Factory as a blueprint, per-repo overlays, and a progress band

Agreed with the user in a grilling session on 2026-12-12. Built only after the first loop on brain 0.8.7 has run and `factory_runs.py` has compared it with the 0.8.3 runs; the backlog line naming this spec is split into queue items then. Phase 1 of the band is queue item `007` and ships before the rest.

## Why

The factory's protocol lives in one prose skill of about 2,800 words. Changing a step means editing prose that the orchestrator, the builder brief and the reviewer brief all depend on, and the 0.8.4 to 0.8.7 changes went out without a loop. Repos that run the factory (dotbrain, agentic-game-factory, document-extractor) need their own stages, such as a playtest after the build, and today the builder brief carries them as generic clauses. Queue item 001 went to stuck because a test could not tell a report line from indented prose in `SKILL.md`. Progress is visible only by reading `git log` and the journal.

## What we take from the Open Factory Spec

[Open Factory Spec v0.1](https://github.com/warpdotdev/open-factory-spec) (Warp, first published 2026-12-10) declares a factory as `factory.yaml` with a `blueprint` of stages, natural-language transitions and human gates, plus `workers/<name>/worker.md` and `stages/<name>.md`. Its only runtime is Warp's cloud product. We use it three ways:

- **Readable definition:** the blueprint replaces prose as the place to see the loop.
- **Executable definition:** the orchestrator loads the blueprint and drives it.
- **Benchmarks and per-stage files:** pinned tasks replayed across factory versions, and one prompt file per stage.

Not a goal: running on Warp Factories. We follow v0.1's structure and keys so the vocabulary matches, but we do not validate against its JSON Schemas, and nothing promises compatibility. Not a goal yet: product loops such as scriptorium's extraction pipeline; whether the format fits those is a separate decision after the per-repo factory works on agentic-game-factory.

OFS cannot express what keeps our loop safe (round limits, the progress rule, fixed report lines, a worktree per item, push to trunk), and its gates pause for a human, which the factory never does. These go under `x-brain` extension keys, which v0.1 allows on every object.

## Layout

The plugin ships the default factory:

```text
plugins/brain/factory/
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

1. From every stage there is a path to `end` or to stuck, and every cycle carries an `x-brain` no-progress limit whose exit is stuck.
2. No review or verify stage runs on the builder's worker.
3. The test suite gates the exit from the build scope, and ship comes only after review.
4. Only the ship stage pushes, and only after the repo's CI commands.
5. No human gate inside the factory: a gate's answer is `needs-approval`, which leads to stuck. Human approval lives in refine.
6. The blueprint grants nothing: no secrets, no network policy, no permissions.
7. Every field a transition names is declared in some worker's `x-brain.report`.

Before a repo's first real loop on an adapted blueprint, `/brain:adapt` replays one pinned benchmark task on it.

`factory_check.py` needs PyYAML: it imports `yaml`, or is run through `uv run --with pyyaml`; if neither works, `/brain:adapt` stops and says why. The hooks stay stdlib-only and never parse YAML.

## Benchmarks

`.brain/evals/factory/` is a paid eval the user starts by hand, like the other evals. Its first suite holds the six dotbrain items queued on 2026-12-12 and the five agentic-game-factory items from the 0.8.3 runs, each pinned to the commit it was built from. A run replays the suite on a given factory version and reports what `factory_runs.py` measures: rounds, fix rounds, source edits after a red run, findings by severity, tokens per role, and shipped or stuck.

## Progress

**Status file (phase 2).** The orchestrator writes `.brain/.factory-status.json` (machine-local, gitignored) at every stage change: item, stage, round, the last report's status, the suite count, the time. Stage names come from the blueprint, so the status means the same thing for adapted factories.

**Task items.** The orchestrator creates one Claude Code task per queue item at Pick, marks it in progress while the item is built, and completes it when the item ships, or with the suffix `stuck: <why>` when it is set aside. Builders do not write their plan steps as tasks.

**Band.** The brain plugin's own band, a module beside its Python hooks, drawn as one row above the prompt in any session whose repo has queue items or a status file:

`FACTORY ▸ <item> · <stage> · round <n> · suite <passed>/<total> · <N> queued · <S> shipped · <K> stuck · <age>`

The stuck count is red above zero, and the age turns amber after 10 minutes without a new status. Phase 1 (queue item 007) reads git only and shows the item, queued, shipped and stuck. Phase 2 adds stage, round, suite and age from the status file, with git as the fallback when no status file exists.

## A second fix check for findings on the fix's own lines

Agreed with the user on 2026-12-12 after the 0.8.7 loop, and in item 008 right after it, where four of five fix checks sent the item to stuck and every time the built-in `code-review` rated new problems on lines the fix round wrote as Important (001, 005, 007, 008). Only an earlier finding the fix left unfixed still goes straight to stuck. A fix check that lists only new Critical or Important findings, all on lines the fix round wrote, gets one more fix round and a second fix check limited to that round's lines; any Critical or Important finding there goes to stuck. A fix-check reviewer marks a repeated finding by starting its summary with `unfixed:`, so the orchestrator can tell the two apart from the report alone. The loop stays bounded: at most two fix rounds per item. This ships as its own item before step 1 below, and step 1 then describes the protocol with it.

## Order of work

After the 0.8.7 comparison, split into queue items in this order. Each protocol item gets a loop run before the next one, per the rule in `CLAUDE.md`.

0. The second fix check, above, as a change to `SKILL.md` step 7 and the reviewer brief.
1. The default blueprint and worker files, with `x-brain.report`, describing today's protocol unchanged. Each brief's text moves into its worker file's body and `SKILL.md` points to it, so no report format exists twice; the contract test reads the worker files only, and also checks the step-5 clause that `ready` goes to step 6 (from dropped item 001).
2. `factory_check.py` with the seven invariants, tested against the default and against broken fixtures.
3. The orchestrator drives the blueprint; `SKILL.md` shrinks to the interpreter.
4. Overlays, plus `/brain:adapt` with the check and the one-task replay.
5. The status file, task items, and band phase 2.
6. `.brain/evals/factory/` and its first suite.
7. An overlay for agentic-game-factory, adapted with `/brain:adapt`.
