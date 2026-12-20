# Bounded review: plan

Spec: `.brain/specs/2026-12-20-bounded-review-design.md`. Plugin 0.8.0. All paths under `plugins/zunft/`.

## Constraints for every task

- At most one full review and two fix checks per run of an item; `maxRounds` still counts every build.
- Steps and `EDGES` stay. No new config key. No mutation run.
- Names: `History.reviewed: string[]`, `Agent.check(job: Job & { findings: Finding[]; from: string }): Promise<ReviewReport>`, reviewer name `fix-check`, log `review-fix-check-<n>.jsonl`, ticket title `Left over from <item>`.

## Tasks

1. **Routing and state** (`src/route.ts`, `src/state.ts`; `test/route.test.ts`, `test/state.test.ts`). Each review adds its commit to `reviewed`. A `fix` finding goes to build while fewer than three reviews ran and a build is left, else to stuck. Tests: the first, second and third review with and without `fix`; `maxRounds` first; `open` and `reviewed` survive a red build; a state without `reviewed` is from an older zunft.
2. **The loop** (`src/agent.ts`, `src/main.ts`; `test/main.test.ts`). With `reviewed` empty every reviewer runs on the branch; otherwise only `check` runs, from the last reviewed commit with the open findings, with one retry. Tests: range and findings of both checks; leftovers in one ticket; a run paused in a check resumes at the check; a check that fails twice is stuck; a requeued item gets a full review again.
3. **The session** (`src/prompts.ts`, `src/sdk.ts`; `test/sdk.test.ts`). `prompts.check` holds the spec's rule 3. No write tools, schema `review`. Tests: prompt holds the findings and range, log name, reviewer name, a failed call is `reviewer failed`.
4. **Status page** (`src/page.ts`; `test/page.test.ts`). Configured reviewers show `Not run` on a build after a finished review.
5. **Docs and version:** `docs/factory-loop.md`, `README.md`s, glossary, decision, backlog, `.claude-plugin/plugin.json` 0.8.0.

## Review focus

- A builder that amends a reviewed commit: the range must still show the change.
- A fix build that is red first and green later: the check reads from the last reviewed commit, not the last build.
- A pause or crash between review and check: never a second full review.
- A finding filed twice, by the review and by a check in other words.
