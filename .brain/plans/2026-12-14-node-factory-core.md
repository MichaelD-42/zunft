# Plan: Node factory, item 1 (Core)

Spec: `.brain/specs/2026-12-14-node-factory-design.md`, section Sequence, item 1. This item builds the program's deterministic core. A fake agent stands in for every agent step, so the SDK does not appear yet. The current factory (`factory.yaml`, `stages/`, `workers/`, the Python scripts) stays untouched and keeps running.

## Every place the change reaches

- **New** `plugins/zunft/package.json`:
  - `"type": "module"`, `"engines": {"node": ">=22.18"}`;
  - scripts `test` (`node --test`), `typecheck` (`tsc --noEmit`) and `mutate` (`stryker run`);
  - devDependencies `typescript`, `@types/node`, `@stryker-mutator/core`.
- **New** `plugins/zunft/package-lock.json`, committed.
- **New** `plugins/zunft/tsconfig.json`: `strict`, `noEmit`, `module`/`moduleResolution` `nodenext`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`. The last one is what keeps the code runnable by Node's type stripping: no `enum`, no `namespace`, no parameter properties.
- **New** `plugins/zunft/stryker.config.json`: the `command` test runner running `npm test`, mutating `src/**/*.ts`.
- **New** `plugins/zunft/src/` and `plugins/zunft/test/`. The modules are listed per task below.
- **`.gitignore`**: add `node_modules/`, `reports/` and `.stryker-tmp/`.
- **`.github/workflows/test.yml`**: add a `node` job on the same `[ubuntu-latest, windows-latest]` matrix.
  - It checks out the commit the same way the `pytest` job does (the SHA-256 workaround, copied).
  - Then `actions/setup-node` with `node-version: "22.18"`, then in `plugins/zunft`: `npm ci && npm run typecheck && npm test`.
  - Mutation does not run in CI; the full run is too slow, the same reasoning as cosmic-ray.
- **`.zunft/config.json`** for this repo: committed, with the values listed under Constraints.
- **`.brain/capabilities.md`**: the ship adds the line.
- **Untouched:** `factory/`, `skills/work/`, `skills/work/scripts/*.py`, `tests/*.py`, `pyproject.toml`, the `pytest` CI job.

## Constraints from the spec (hold for every task)

- **Node only.** Code is TypeScript under `erasableSyntaxOnly`, run directly by Node ≥ 22.18. There is no build step and no runtime dependency in this item.
- **Domain types make illegal states impossible:**
  - each step's report is a discriminated union on `status`;
  - `Step` is a string union;
  - parsed input (queue file, config, state) is a typed value, never a loose record.
- **Boundary discipline.**
  - The queue file, `config.json` and state files are parsed once where they enter. A parse error is a typed error, never a guess.
  - A malformed queue file routes to stuck, with the parse error as its reason.
  - `config.json` rejects any key it does not know; that is the guarantee there is no auth field.
- **Steps:**
  - `sync`, `ci`, `pick`, `recovery`, `baseline`, `round`, `beschau`, `review`, `fix`, `fixCheck`, `ship`, `stuck`, `close`.
  - `fix` and `fixCheck` carry `fixRound: 1 | 2`. They replace `fix-2` and `fix-check-2`.
- **Caps** (`config.json` defaults, and this repo's values):

  | Cap | Value |
  |---|---|
  | `noProgressRounds` | 3 |
  | `maxFixRounds` | 2 |
  | `reviewerFailures` | 2 |
  | `denialsPerRound` | 3 |
  | `beschauVetoes` | 2 |
  | `parallel` | 1 |
  | `usageThreshold` | 0.8 |

- **Other `config.json` values:**
  - `reviewers`: `["mattpocock-skills:code-review", "code-review"]`;
  - `beschauModel`: `"haiku"`;
  - `tracker`: `"backlog"`;
  - `ci`: this repo's CI commands, as a list;
  - `mutation`: the mutation command, or `null`.
- **State.**
  - Each item's state is written after every step to `.zunft/state/<name>.json`. It holds the step, the counters, the builder session id, the noted head, the findings and the Schaumeister's records.
  - Writes are atomic: write a temp file, then rename.
  - A run that finds a state file resumes at its step.
  - A lock file `.zunft/state/lock` holds the pid. A second run refuses while that pid is alive.
- **Git.** Only the program runs git. The ship does:
  - fetch;
  - rebase onto `origin/main` in the item's worktree;
  - `reset --soft origin/main`;
  - remove the queue file;
  - the capabilities line (for a feature) and the journal entry;
  - the secret scan;
  - one commit;
  - the CI commands;
  - `push origin HEAD:main`.

  Each step stops on failure, like `&&`. The program never force-pushes, and never pushes a `factory/*` branch.
- **Secret scan.**
  - Before every commit, the program scans the staged diff for `sk-ant-`, `CLAUDE_CODE_OAUTH_TOKEN=` and `ANTHROPIC_API_KEY=`.
  - A match refuses the commit, with no override, and routes to stuck.
- **Ship prose.** The builder's ship report gives the parts that need judgment: `commitSubject`, `commitBody`, `capability` (features only) and `learned`. The program writes them into fixed places:
  - the commit message;
  - the capabilities line `- <date>: <capability>`;
  - the journal entry `## <title>`, which is `learned` followed by `factory: <rounds> rounds, <fix rounds> fix rounds, review <first pass | fix check>`.
- **Progress.**
  - A round report carries `suite: {passed, total}` as numbers.
  - The program also runs the CI commands itself, and a `pass` with a red CI does not count.
  - "No progress" means 3 counted rounds in a row whose `passed` does not exceed the round before it (decision 2026-12-13).
- **Fix checks.**
  - A fix check reviews only `<noted head>..HEAD`.
  - A finding is a repeat when its file, line and summary match an earlier finding's.
  - It is outside when `fixLines` places none of its locations on a line the fix round wrote.
- **The tracker** is the five-operation interface: `listReady`, `markShipped`, `markStuck`, `fileFollowUp`, `fileDefect`. Only the backlog implementation is built in this item.

## Tasks, in order

Each task writes its tests first and sees them fail. Tests use `node:test` and `node:assert/strict`.

1. **Scaffold.**
   - Write `package.json`, `tsconfig.json`, `.gitignore`, the CI job and `test/smoke.test.ts`, which imports `src/index.ts`.
   - Test: `npm test` and `npm run typecheck` run green on an empty module.
   - Files: those listed.
2. **Queue item parser** in `src/queue.ts`.
   - `parseItem(name, text)` returns an `Item` (title, kind, doneWhen, spec, plan, source, resume?, ruled?, body), or a `ParseError` naming the line.
   - Test: `test/queue.test.ts`.
     - Every header line, required and optional.
     - A missing title, an unknown kind or a missing `done when` gives an error.
     - `resume:` is split into head and findings.
     - Every queue file in this repo's git history parses: read them with `git log --all --diff-filter=A --name-only -- .brain/queue/`.
3. **Config** in `src/config.ts`.
   - `parseConfig(json)` applies the defaults and rejects unknown keys and out-of-range values.
   - Tests in `test/config.test.ts`:
     - the defaults;
     - an unknown key, including `apiKey`, is rejected;
     - this repo's `.zunft/config.json` parses.
4. **State** in `src/state.ts`.
   - `State` type, `parseState`, `writeState` (atomic) and `readState`.
   - The lock: `acquireLock` and `releaseLock`. A stale pid is taken over.
   - Tests in `test/state.test.ts`:
     - a write and read round trip;
     - a crash between the temp write and the rename leaves the old state;
     - a second lock while the pid is alive refuses;
     - a lock with a dead pid is taken over.
5. **Fix lines** in `src/fixLines.ts`.
   - Port of `skills/work/scripts/fix_lines.py`: `written(noted, branch)` and `placeFinding(finding, written)`. The location regex and the pure-deletion rule are kept.
   - Test: `test/fixLines.test.ts`, ported from `tests/test_fix_lines.py` case by case, running against a temp git repo.
6. **Routing** in `src/route.ts`.
   - `next(step, outcome, history, config)` returns the next `Step` and the counter updates. It is pure.
   - Test: `test/route.test.ts`, one case per edge:

     | From | Outcome | Next |
     |---|---|---|
     | sync | no `.zunft/config.json` on `origin/main`, or no reviewer installed | close |
     | sync | otherwise | ci |
     | ci | (always) | pick |
     | pick | queue empty | close |
     | pick | item found | recovery |
     | recovery | stale worktree that refuses removal | stuck |
     | recovery | otherwise | baseline |
     | baseline | red, item is `000-` | round |
     | baseline | red, other item | close, filing defect `000-red-suite` |
     | baseline | ready, resumes | fix 1 |
     | baseline | ready, does not resume | round |
     | round | `needs-approval` | stuck |
     | round | no progress ×3 | stuck |
     | round | fail, or not counted | round |
     | round | 3 denials | fail, so round |
     | round | pass | beschau |
     | beschau | first veto | round, with the reason |
     | beschau | second veto | stuck |
     | beschau | in scope, after a round | review |
     | beschau | in scope, after a fix | fixCheck |
     | review | a reviewer failed twice | stuck |
     | review | a fix finding | fix 1 |
     | review | none | ship |
     | fix | as round | pass goes to beschau |
     | fixCheck | a reviewer failed twice | stuck |
     | fixCheck | a repeated fix finding | stuck |
     | fixCheck | a fix finding outside the round's lines | stuck |
     | fixCheck | new in-lines fix finding, `fixRound` 1 | fix 2 |
     | fixCheck | any fix finding, `fixRound` 2 | stuck |
     | fixCheck | none | ship |
     | ship | pushed | close |
     | ship | failed | stuck |
     | stuck | ruling allowed | close, requeued |
     | stuck | otherwise | close, with the stuck note |
     | close | (always) | end |

     Also add one case per dead end the backlog lists:
     - a pushed sha missing from `origin/main` goes to stuck;
     - a red baseline whose defect filing failed goes to stuck;
     - a failed CI note is logged, and the run continues to pick.

     Every `Step` × outcome pair must route somewhere: the type makes a missing case a compile error.
7. **Backlog tracker** in `src/tracker.ts` (the interface) and `src/trackers/backlog.ts`.
   - `markShipped` happens through the ship commit (the queue file is removed).
   - `markStuck` and `fileFollowUp` add lines to `.brain/backlog.md`, in today's wording.
   - `fileDefect` writes a `000-` queue file.
   - Test: `test/tracker.test.ts`, a shared suite a GitHub implementation must also pass in item 2, run against the backlog implementation in a temp repo.
8. **Secret scan** in `src/secrets.ts`.
   - Test: `test/secrets.test.ts`. Each of the three patterns is refused, and a clean diff passes.
9. **The loop** in `src/main.ts`, `src/git.ts` and `src/agent.ts`.
   - `src/agent.ts` holds the `Agent` port: each agent step's request and report types.
   - `src/git.ts` holds the real git operations.
   - `main({agent, git, tracker, config, repo})` runs one item, or `--auto`.
   - Test: `test/main.test.ts`, the behaviour test. A temp repo with a bare `origin` and a scripted fake agent covers:
     - a clean item ships as one commit on `origin/main`, with the queue file gone and the journal and capabilities lines written;
     - one fix round, then ship;
     - a stuck item leaves its note and keeps its branch, and `main` holds no work;
     - a ruling requeues with `ruled:` and `resume:`;
     - a crash mid-round (the fake agent throws) resumes from state at the same step on the next run;
     - `--auto` drains two items, then exits with `queue empty`;
     - a staged token stops the ship.
10. **Ported Python** (the `fix_lines.py` part).
    - Nothing calls `fix_lines.py` from the new code.
    - `factory_runs.py` and `doctor.py` stay Python until cutover; see the note under Review focus.
11. **Mutation.**
    - Run `npm run mutate`.
    - Kill or justify every survivor in `src/`: each needs a killing test, or its line deleted as dead.
    - The ship's journal line records the score.

## Review focus

Failure modes no task's test covers:

- **Type stripping.**
  - Any `enum`, `namespace` or parameter property breaks the run on Node and passes `tsc`.
  - An import without its `.ts` extension fails only at runtime.
- **Windows.**
  - Path separators in `fixLines` and in state paths.
  - Atomic rename over an existing file.
  - CRLF in queue files: `.gitattributes` must keep LF, or the parser must accept CRLF.
- **Git edge cases in the ship.**
  - A rebase conflict must leave the worktree clean and route to stuck, never half-applied.
  - A rejected push (main moved) must refetch and retry, not force.
- **Idempotency.**
  - Running `main` twice on the same state, or after a crash between "commit" and "push", must not commit twice or lose the commit.
- **The lock.**
  - A pid that has been reused by another process is a known limit. It needs a `shortcut:` comment.
- **The fake agent.**
  - It must use the same report types as the real adapter in item 2, so the tests cannot pass on shapes the SDK will never return.
- **Scope.**
  - No SDK call, no `gh` call and no change under `factory/` or `skills/`.
  - `factory_runs.py` is not ported in this item: nothing in the new loop uses it before cutover. This deviates from the spec's item 1 list; the port moves to cutover with `doctor`.
