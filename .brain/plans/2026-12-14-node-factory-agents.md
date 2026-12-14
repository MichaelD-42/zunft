# Plan: Node factory, item 2 (Agents)

- **Spec:** `.brain/specs/2026-12-14-node-factory-design.md`, Sequence item 2.
- **Builds on:** 011's core in `plugins/zunft/src/`: the `Agent` port and report types in `agent.ts`, the routing in `route.ts`, state in `state.ts`, config in `config.ts`, the tracker interface in `tracker.ts` with its shared test suite, and `main.ts`. Read those first. Where this plan names a module, extend it; don't duplicate it.
- **Scope:**
  - This item puts real agents behind the `Agent` port.
  - It adds the Schaumeister, the program's own checks, the GitHub Issues tracker, the usage check and the CLI.
  - No real model call runs in tests or CI: the first real run is item 3.
  - The current factory stays untouched.
  - No launcher skill and no plugin version bump.

## Every place the change reaches

- **`plugins/zunft/package.json` and `package-lock.json`:** add the dependency `@anthropic-ai/claude-agent-sdk`, pinned exactly to the version that's current when you install it (0.3.347 or later).
- **`plugins/zunft/src/`.** New files:
  - `sdk.ts`
  - `schemas.ts`
  - `prompts.ts`
  - `schaumeister.ts`
  - `checks.ts`
  - `usage.ts`
  - `trackers/github.ts`
  - `cli.ts`

  Modules that grow new fields: `config.ts`, `state.ts`, `agent.ts` and `main.ts` (wiring only).
- **`plugins/zunft/test/`:** one test file per new module, plus `test/fixtures/streams/*.jsonl`, the recorded SDK message streams.
- **`.zunft/config.json`:** the new keys with this repo's values.
- **`plugins/zunft/README.md`:** a short section, "Node factory (preview)", covering:
  - how to run `node <plugin>/src/cli.ts work <item> | --auto`;
  - that auth is your own `ANTHROPIC_API_KEY` or your local Claude Code login;
  - the exit codes;
  - that it is not yet the default factory.
- **Untouched:** `factory/`, `skills/`, the Python scripts and tests, and `.claude-plugin/plugin.json`.

## Constraints from the spec (hold for every task)

- **The SDK reaches the code only through `sdk.ts`.** It's injected there as a `query` function. Everything else sees the `Agent` port from 011.
- **Agent sessions.** Each agent step is one SDK `query()`:
  - `cwd` is the item's worktree;
  - `settingSources` is left at its default, so user and project settings, CLAUDE.md, skills and plugins all load;
  - `outputFormat: {type: 'json_schema', schema}` is set per report kind;
  - the result's `structured_output` goes through 011's report parser before anything trusts it.
- **Builder:** `resume: <sessionId from state>` on every call after the first. The session id comes from the init message and is written to state before the first report.
- **Tools by role:**

  | Role | `disallowedTools` |
  |---|---|
  | reviewers, Beschau, ruling | `Write`, `Edit`, `NotebookEdit` |
  | builder | none; the Schaumeister's hooks restrict it |

  Bash stays for reviewers, because the review skills need git.
- **Reviewers** run each skill in `config.reviewers` by prompt: `/<skill> <range>`, or a prompt naming the skill.
  - A reviewer that can't run its skill reports `reviewer failed`.
  - Routing already counts a second failure as stuck.
- **Schaumeister.**
  - A PreToolUse hook on every tool call.
  - Denials, each returned as `permissionDecision: 'deny'` with a one-line reason:
    - `Write`, `Edit` or `NotebookEdit` on a path outside the worktree;
    - a Bash command containing `git push`, `git reset --hard` or `git rebase`;
    - a write to a path matching `config.protectedPaths`, default `[".github/**"]`.
  - Records, allowed but written to state:
    - an edit to an existing test file, matched by the test-file pattern `(\.spec\.|\.test\.|/tests?/|_test\.|/test_)`;
    - a write to a path not in the plan's file list. The list is the backticked paths in the plan's "Every place the change reaches" section. With `plan: none`, nothing is recorded for this.
  - Each denial raises the round's denial count. 3 denials (`denialsPerRound`) make the round `fail`; the routing for that exists.
- **Beschau.**
  - It runs after every green round (round or fix), with `model: config.beschauModel`.
  - Its prompt holds the item, the round's diff (`git diff <round start>..HEAD`, computed by the program) and the Schaumeister's records.
  - It answers `{inScope: boolean, reason: string}`.
- **Ruling.** It runs on a stuck item only when 011's routing allows a ruling. Its schema is:

  ```
  {rule: true, ruling, openFindings[], followUps[]} | {rule: false, why}
  ```

  The prompt carries the limits from the decision of 2026-12-13: a ruling never changes `done when`, the agreed tests, Tunable ranges or the spec, and never weakens a check.
- **The program's own checks** decide whether a round counts:
  - **Skills:** a PostToolUse hook logs every `Skill` tool call to the round's state. A feature round counts only if a skill in `config.testFirstSkills` (default `["mattpocock-skills:tdd"]`) ran. A defect round counts only if one in `config.debugSkills` (default `["mattpocock-skills:diagnosing-bugs"]`) ran.
  - **Tests first:** if the round adds or changes test files, its first commit must touch only test files, and the CI commands run at that commit, in a temp worktree, must fail. A round that adds no test is not checked for this.
  - **Mutation:** if `config.mutation` is set, it runs at the round's head. Exit code 0 means no surviving mutant, anything else fails the round. A round with no source changes skips it.
- **Usage.**
  - Every `rate_limit_event` from any stream is stored as `.zunft/state/usage.json`: `{rateLimitType, utilization, resetsAt, status}`.
  - Before a new item or round, if `utilization >= config.usageThreshold` and `resetsAt` is later than now, the run stops with `paused: usage <type> at <n>%, resets <time>`.
  - An SDK rate-limit error saves state and stops the same way.
  - Neither counts as a failed round. The clock is injected.
- **GitHub tracker.**
  - It passes 011's shared tracker suite with a fake `gh` runner, and runs `gh` through an injected exec.
  - `markShipped` closes the issue with a comment naming the sha.
  - `markStuck` comments `stuck: <why>; branch factory/<name>`, unless a comment already names that branch. It swaps `ready-for-agent` for `needs-triage` only while `ready-for-agent` is on the issue.
  - `fileFollowUp` and `fileDefect` create issues.
  - Every write checks the issue first, so running an operation twice changes nothing.
- **The `ci` step.**
  - It runs `gh run list --branch main --limit 1 --json conclusion,databaseId,name,headSha`.
  - A failed run that no queue file names yet becomes `fileDefect` as `000-ci-<runid>`, naming the first failing job from `gh run view <id> --json jobs`.
  - With `gh` missing or failing, the step is skipped.
- **CLI.**
  - `node src/cli.ts work <item>` and `node src/cli.ts work --auto`.
  - If the plugin has no `node_modules`, it first runs `npm ci --omit=dev` in the plugin directory.
  - It imports the SDK only after that, with a dynamic `import()`.
  - It prints one line per step.
  - Exit codes: 0 for done, an empty queue or a handled stuck; 1 for an unexpected error; 2 for bad usage; 3 for paused (usage).
- **Prompts** live in `prompts.ts` as short template functions. They hold judgment only:
  - **builder:** build the item test-first from its plan; commit tests first in their own commit; commit before each report; report the schema;
  - **reviewer:** the severity mapping and the fix/follow-up tag rule from today's `factory/workers/reviewer/worker.md`, kept in substance;
  - **Beschau;**
  - **ruling.**

  Rules that the hooks, checks or schemas already enforce don't get repeated in prose.
- **No credential** is read, logged or written by the program. The SDK finds auth itself.
  - The run log stores the message streams. If a message contains `sk-ant-`, it is masked before being written.

## Tasks, in order

Each task writes its tests first and sees them fail.

1. **Config and state fields.**
   - `config.ts` gets `testFirstSkills`, `debugSkills`, `protectedPaths` and `labels` (`readyForAgent`, `needsTriage`).
   - `state.ts` gets the session id, the per-round Skill log, the denial count, the Schaumeister's records and the usage record.
   - Tests: the existing config and state tests, extended with the new fields.
2. **Schemas** in `schemas.ts`.
   - One JSON Schema per report kind in `agent.ts`.
   - Test `test/schemas.test.ts`: for every report kind, the fake agent's sample reports from 011 satisfy the schema's `required` and `properties` exactly, so neither side drifts.
3. **Schaumeister** in `schaumeister.ts`.
   - `onPreToolUse(call, ctx)` returns `allow`, `deny(reason)` or `record(kind, path)`.
   - Test `test/schaumeister.test.ts`, one case per rule:
     - a write inside the worktree is allowed, one outside is denied;
     - each of the three git commands is denied;
     - `.github/workflows/x.yml` is denied;
     - an existing test file is recorded;
     - a path not in the plan is recorded, and nothing is recorded with `plan: none`;
     - three denials mark the round `fail`.
4. **Checks** in `checks.ts`.
   - Test `test/checks.test.ts`, in temp repos:
     - the skill check, feature and defect, present and absent;
     - tests first: a test-only commit that is red passes; a first commit mixing source and tests fails; a test commit that is green fails; a round with no test changes is skipped;
     - mutation: exit 0 counts, exit 1 fails, no command set is skipped.
5. **Usage** in `usage.ts`.
   - Test `test/usage.test.ts` with an injected clock:
     - below the threshold, run;
     - at or above it with a future reset, paused with the message;
     - above it with a past reset, run;
     - no record, run.
6. **SDK adapter** in `sdk.ts` and `prompts.ts`.
   - `makeAgent({query, config, state, log})` implements the `Agent` port.
   - Test `test/sdk.test.ts` with a fake `query` replaying `test/fixtures/streams/*.jsonl`:
     - the builder's first call stores the session id, and the second call passes `resume`;
     - `structured_output` is parsed, and a malformed one is a typed error;
     - `rate_limit_event` updates the usage record;
     - the hooks are wired, so a denied call in the stream reaches the Schaumeister;
     - reviewer, Beschau and ruling calls carry `disallowedTools`;
     - the stream is logged to `.zunft/state/log/<name>/<step>-<n>.jsonl` with `sk-ant-` masked;
     - a rate-limit error becomes the paused outcome.
7. **GitHub tracker** in `trackers/github.ts`.
   - Test: 011's shared tracker suite, run against it with a fake `gh` runner. Plus idempotency: each operation run twice makes its writes once.
8. **The `ci` step** in `main.ts`.
   - Test, added to `test/main.test.ts` with a fake `gh`:
     - a red run files `000-ci-<id>` once;
     - a run already named by a queue file files nothing;
     - `gh` missing skips the step.
9. **CLI** in `cli.ts`.
   - Test `test/cli.test.ts`, spawning `node src/cli.ts` with an injected fake agent through an env-gated test hook, or by calling its exported `run(argv, deps)`:
     - bad arguments exit 2 with usage;
     - `work --auto` on an empty queue exits 0 with `queue empty`;
     - paused exits 3;
     - a missing `node_modules` triggers the install, with the install runner faked.
10. **README section and this repo's config.**
    - Test: `.zunft/config.json` still parses, which 011's config test covers.

## Review focus

- **Hook bypass.**
  - The Schaumeister sees Bash only as a command string. A write outside the worktree through Bash (`cd .. && sed -i`, `tee /abs/path`) is not caught. That's a known limit and needs a `shortcut:` comment naming it. The reviewer checks that nothing claims more.
  - Check that a denied call really can't proceed: the hook's return shape must be the SDK's deny shape, `hookSpecificOutput.permissionDecision`.
- **Session resume.**
  - The id must be written to state before the builder's first report is acted on, or a crash at that point loses the session.
  - A resume of an id the SDK no longer knows must fall back to a fresh session that reads the branch. It must not crash the run.
- **Secrets.**
  - Nothing in the logs or state carries an auth value.
  - `npm ci` output and env dumps are not logged.
- **Fake-real drift.**
  - The recorded streams must use the SDK's real message shapes (the types in its `sdk.d.ts`). A hand-invented shape lets the tests pass on input the SDK never sends.
- **The tests-first check's temp worktree** must be removed on every path, including failure.
- **Scope:** no launcher skill, no plugin version bump, no change to `factory/` or `skills/`.
