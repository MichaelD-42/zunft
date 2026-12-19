# The Node factory's loop: four steps, one cap

On 2026-12-18 the user found the loop far from simple: 13 steps, 33 transitions, seven tunables and four kinds of agent session (builder, reviewers, the Beschau, the Schaumeister's ruling), each added to fix a pilot failure. They asked for a minimal system with few moving parts and settled the design in two grilling rounds the same day. The same day's live run showed the cost: 014 stuck because one reviewer's report never arrived, 015 stuck on a gate it could not change, and the loop went on to 016.

Plugin 0.6.0, after 015-node-factory-cutover (0.5.0) ships: it builds on 015's `cli.ts`, `doctor.ts` and README.

## The loop

Four steps: `build`, `review`, `ship`, `stuck`. Everything else is plain code before or after them, not a step.

- **Before the first step** (today's sync, ci, pick, recovery, baseline): fetch, read `.zunft/config.json` from origin/main, resume an item a state file names, else pick the lowest ready item, make its worktree on `factory/<name>` (an existing branch is kept, so a requeued item carries on from its earlier work), and run the config's `ci` commands in the worktree. A kept worktree without work of its own first moves up to origin/main; one that holds earlier work, committed or not, skips this baseline, since that work may be what is red. Files a killed baseline left are not such work: they go, and it runs again. A red baseline on a feature item stops the run with `red baseline: <command>: <output tail>` and exit 1, leaving the queue file where it is; a defect item skips the baseline, since its red suite is the defect.
- **build**: one builder session, given either the item or the open `fix` findings of the last review. After a `pass` the program first checks the worktree: uncommitted work rejects the build, naming the files, and so does a worktree that is not on `factory/<name>`. Then it runs the `ci` commands there and discards what they leave. Green and a `pass` report go to review; otherwise back to build with the reason, until the cap.
- **review**: every configured reviewer runs at the same time on `merge-base..HEAD`, the whole branch; the step notes HEAD before they start, and afterwards puts the worktree and the branch back there, without files they leave. A reviewer whose report is missing or off its schema runs once more inside the step; a second failure sends the item to stuck. `fix` findings go back to build; with none, the item goes to ship. `old-bug` and `cosmetic` findings add up over the item's reviews, without exact repeats, and are kept for ship (changed on 2026-12-19, see `2026-12-19-review-tags-design.md`).
- **ship**: as today, a ship session for the commit message and the learned line, without write tools, then one squashed commit of what was reviewed, whatever was committed since, on origin/main with the queue file removed, the journal line and the tickets for those findings. A push that reports failure still counts when the commit is on origin/main. A commit that git or a hook refuses is a failed ship. A failed ship puts the worktree back on its branch, clean.
- **stuck**: a stuck note through the tracker, naming the step, the reason and the branch, with credentials in the reason masked. An item stuck again for another reason gets a new note. A person decides what happens next. An item in flight whose queue file is gone from main or no longer parses goes here too; when the file is gone, no note is written.
- **After ship or stuck**: the worktree is removed, the state file deleted, and the branch deleted after a ship or when it holds nothing. A stuck item's uncommitted work keeps its worktree and branch, and a requeue finds them. So do commits made off the branch, and the note then names the worktree. A worktree folder without its `.git`, which a killed removal leaves, is deleted and made again before use, and the program's git never looks above the folder it is given, so it cannot act on the user's checkout.

The transitions, kept as an `EDGES` table in `route.ts` that a test holds `next()` to:

| from | to | when |
|---|---|---|
| build | build | uncommitted work or the wrong branch, CI red or the report is not `pass`, under the cap |
| build | review | CI green and `pass` |
| build | stuck | `needs-approval`, the cap is reached, or the queue file is gone or malformed on a resume |
| review | build | `fix` findings, under the cap |
| review | ship | no `fix` findings |
| review | stuck | a reviewer failed twice, `fix` findings at the cap, or the queue file is gone or malformed on a resume |
| ship | stuck | the ship failed, or the queue file is gone or malformed on a resume |

A ship that lands and a stuck note end the item.

**The cap.** `maxRounds`, default 4, counts every build session of the item that ends with a report: the first build and each one after a rejected build or a review. One cut off by a usage pause or an error does not count. Build number `maxRounds + 1` never starts; the item goes to stuck instead.

## What goes

- The Beschau, its prompt, report schema, veto counter and `beschauModel`.
- The Schaumeister's records (test edits, unplanned paths), the Skill log and denial counting; `planPaths`.
- The ruling: `rule`, its schema and prompt, the `Requeue` state, `ruled:` and `resume:` queue lines, and `rulingAllowed`.
- Fix checks and `fixLines.ts`; the second fix round's own steps.
- The program's checks on a green build: `skillCheck`, `testsFirst`, `mutation` (`checks.ts`). Test-first stays an instruction in the build prompt, and the reviewers judge it. A repo that wants mutation testing puts its command in `ci`. zunft runs its own (`npm run mutate`) before each release instead, changed on 2026-12-19.
- Filing CI runs on GitHub as `000-ci-*` defects (`gh` leaves `Deps`), and filing `000-red-suite`.
- The baseline agent session: the program runs `ci` itself.
- The round report's `suite` counts and the no-progress rule.
- Config keys `parallel`, `beschauModel`, `noProgressRounds`, `maxFixRounds`, `reviewerFailures`, `denialsPerRound`, `beschauVetoes`, `mutation`, `testFirstSkills`, `debugSkills`. They become unknown keys, which the parser rejects, so every repo's `.zunft/config.json` drops them with this change.

## What stays

- The deny list on every session: writes outside the worktree or on `protectedPaths`, and `git push`, `rebase` and `reset --hard` through any tool that takes a command, such as Bash, PowerShell or Monitor. A denied call is refused and not counted.
- The builder resuming its own session; the session logs under `.zunft/state/log/`.
- One state file per item, written after every step, so a crash resumes at that step. It holds the name, the step (with the reviewed commit or the stuck reason), the open findings, the builder's session id, the round count and the findings to file.
- The usage pause before pick and before every build. Since 2026-12-19 it reads the numbers where real events hold them, under the undocumented `unifiedWindows`, and judges every window there by `usageThreshold`, the weekly one too. `usage` keeps each window's latest numbers, so an event for one cannot hide another. With several past the threshold, the pause lasts until the latest reset. It also pauses on a refusal and on a warning without a number.
- The tracker port, minus `fileDefect`.
- Two reviewers by default, `mattpocock-skills:code-review` and `code-review`.

## The reviewer that never answered

014 stuck because the built-in `code-review` skill runs in a forked context. The review prompt opens with `/code-review <range>`, so the session runs the skill as that fork; the fork calls `StructuredOutput` itself, and the outer session ends with `result: "Command completed"` and no `structured_output`. Its log says `Skill code-review is already executing in this forked context`. `mattpocock-skills:code-review` does not fork and answered both times. The review prompt therefore no longer starts with the slash command: it asks the session to run the skill through the Skill tool and then answer with the report, so the fork returns its text to the session that owns the schema. That a forked skill called through the Skill tool hands its text back is not yet shown: the first task of the plan runs one live review of each reviewer before anything else is built on it.

## Upgrading

A state file from 0.5.0 names a step that no longer exists or holds `records`, and fails to parse; the error says to delete the file, which starts the item over; its branch keeps the work. The plugin version goes to 0.6.0, so repos running the loop pick the change up, and the next loop runs on it before the next protocol change.

## Not in scope

The status page's new design (B, with the flow chart drawn from `EDGES`), which follows as 0.6.1. 014's untrusted-output prompts and 016's agent definitions, both refined again afterwards. The audit step.
