# Plan: the Node factory's loop in four steps (plugin 0.6.0)

Spec: `.brain/specs/2026-12-18-simple-loop-design.md`. Built attended in a session, test-first, on main after 015-node-factory-cutover has shipped. All paths are under `plugins/zunft/` unless they start with `.brain/`, `.zunft/` or `docs/`.

## Every place the change reaches

- `src/route.ts`: `STEPS`, `At`, `Why`, `History`, `Outcomes`, `next()`, new `EDGES`; `fresh`, `isDefectItem` stay; `rulingAllowed`, `FixRound`, `placeFinding` use go.
- `src/main.ts`: housekeeping before the loop, the four step functions, `runOnce`; `resumed`, `askRuler`, `pushRequeue`, `redRun`, `fileRedSuite`, `beschau`, `fixCheck`, `ownChecks` go; `gh` leaves `Deps`.
- `src/state.ts`: `State` without `records`, `skills`, `denials`, `requeue`; `Rec` and `Requeue` go.
- `src/config.ts`: the ten retired keys go, `maxRounds` comes.
- `src/agent.ts`: `Agent` without `baseline`, `beschau`, `rule`; `RoundReport` without `suite`; `Watch` holds `sessionId` and `save` only.
- `src/schemas.ts`: kinds `round`, `review`, `ship`.
- `src/prompts.ts`: `baseline`, `beschau`, `ruling` go; `round` without fix-round numbers and veto; `review` without the slash command and the fix-check paragraph.
- `src/sdk.ts`: hooks deny only (no Skill post-hook, no records); reviews run through `Promise.all` in main; `beschau`, `rule`, `baseline` go.
- `src/schaumeister.ts` becomes `src/guard.ts`: `onPreToolUse` returns allow or deny only; `planPaths`, `isTestFile`, `Rec` go.
- `src/checks.ts`, `src/fixLines.ts`: deleted, with `test/checks.test.ts`, `test/fixLines.test.ts`.
- `src/tracker.ts`, `src/trackers/backlog.ts`, `src/trackers/github.ts`: `fileDefect` goes, with its cases in `test/trackerSuite.ts`.
- `src/serve.ts`: the in-flight card shows rounds only (no fix rounds, denials or veto); the step track follows the new `STEPS`.
- `src/cli.ts`, `src/doctor.ts` (from 015): any use of retired config keys or `gh` for the ci step.
- Tests: `test/route.test.ts`, `test/main.test.ts`, `test/state.test.ts`, `test/config.test.ts`, `test/schemas.test.ts`, `test/sdk.test.ts`, `test/schaumeister.test.ts` (becomes `test/guard.test.ts`), `test/serve.test.ts`, `test/cli.test.ts`, `test/helpers.ts`.
- `.zunft/config.json`: retired keys out, `npm run mutate` not in `ci` but run before each release (changed on 2026-12-19), `maxRounds` left at its default.
- Docs: `README.md` (plugin), `docs/factory-loop.md`, `.brain/glossary.md` (Beschau, Fix check, Schaumeister go; Round, Stuck, Tunable rewritten), `.brain/decisions.md`, `.brain/capabilities.md`, `.brain/journal/`, `.claude-plugin/plugin.json` (0.6.0).

## Tasks

1. **The reviewer that never answered.** Change `prompts.review` to ask for the skill through the Skill tool, no leading slash command. Test in `test/sdk.test.ts`: the review prompt does not start with `/`. Then one live review per reviewer on a small branch (`node src/cli.ts` is not needed: a scratch script calling `makeAgent(...).review`), both returning a report. If `code-review` still returns none, stop and report: the reviewer list changes, not the design.
2. **Routing.** Rewrite `route.ts` to the spec's table. Tests in `test/route.test.ts`, one per row: the edge taken and the history it leaves; the cap (`maxRounds` 4: build 4 red goes to stuck, review with fix findings after build 4 goes to stuck); `needs-approval`; a reviewer failing twice; and a test that walks every outcome of every step through `next()` and fails on any transition missing from `EDGES`.
3. **State and config.** `State` and `Config` to the spec; `parseState` rejects a 0.5.0 step with `.zunft/state/<name>.json is from an older zunft: finish or stop the item first`; `parseConfig` rejects each retired key as unknown and accepts `maxRounds` (a whole number of at least 1). Tests in `test/state.test.ts`, `test/config.test.ts`.
4. **Agent port.** `agent.ts`, `schemas.ts`, `prompts.ts`, `sdk.ts`, `guard.ts` to the spec. Tests: `test/schemas.test.ts` (three kinds), `test/sdk.test.ts` (deny without counting, no Skill hook, builder resume unchanged), `test/guard.test.ts` (the deny cases of today's `schaumeister.test.ts`, no records).
5. **The loop.** `main.ts`: housekeeping, the four steps, reviews in parallel with one retry each. Tests in `test/main.test.ts` through the fake agent: a clean item ships; red CI then green; review findings then clean; the cap; a red baseline stops with exit 1 and leaves the queue file; a defect item skips the baseline; a requeued item's existing branch is kept; a crash after each step resumes there; the usage pause.
6. **Removals.** Delete `checks.ts`, `fixLines.ts` and their tests, `fileDefect` and its suite cases, `gh` from `Deps` and `cli.ts`.
7. **Page and docs.** `serve.ts` and its tests; `.zunft/config.json`; the docs listed above; `plugin.json` 0.6.0.

8. **brain 0.9 hand-over** (`.brain/specs/2026-12-18-brain-0.9-handover.md`; the user settled each point on 2026-12-18). Drop `.brain/capabilities.md`: delete the file, `addCapability` in `src/brain.ts`, the ship report's `capability` field and prompt line, and their tests in `test/brain.test.ts` and `test/main.test.ts`. Delete `.brain/scripts/` (the cosmic-ray wrapper; Python left with 015) and the cosmic-ray bullet of `docs/principles.md`'s Mutator principle. Rewrite every reference: `docs/agents/issue-tracker.md:24` and the `.brain/backlog.md` format comment (no capabilities line), `docs/factory-loop.md` ("See:" line), `skills/refine/SKILL.md` (search list without capabilities), `skills/setup/SKILL.md` (no `/brain:setup`: setup writes the backlog mapping and creates `.brain/backlog.md` and `.brain/queue/` itself, from dotbrain's templates at commit 315d052), `README.md` (the factory calls `brain:brain` for decisions, glossary and journal only).

## Constraints for every task

- `maxRounds` default 4; usage threshold unchanged at 0.8.
- No new dependency. No new config key beyond `maxRounds`.
- Every gate stays: `npm test`, `npm run typecheck`, `npm run mutate` at its break threshold of 100. A surviving mutant is killed or carries a `Stryker disable` comment with its reason; no threshold is lowered.

## Review focus

- A crash between ship's push and the state file's removal: the next start must see the item shipped, not ship it twice.
- A requeued item whose branch is far behind main: the rebase at ship conflicts and goes to stuck, never a force.
- The deny list still holds for reviewers (no write tools) and the builder (protected paths, git push).
