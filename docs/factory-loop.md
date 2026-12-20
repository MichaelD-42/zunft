# The factory loop

The factory lets Claude work through agreed tasks on its own while you stay on the loop, not in it. In a refine session you decide what gets built and in what order. The factory builds, checks, reviews and ships each item to `main`, and asks you nothing.

It is a Node program, [`plugins/zunft/src/`](../plugins/zunft/src/). The program picks the items, runs git and the CI commands, pushes, and decides the next step from each report ([`route.ts`](../plugins/zunft/src/route.ts)). Claude Code sessions do the rest: a builder, the reviewers, and the builder again for the ship commit's message.

## The four steps

- **build:** one builder session gets the item, or the review findings it has to fix. If it reports `pass`, left nothing uncommitted and is on the item's branch, the program runs the repo's `ci` commands in the item's worktree. They are the only gate before review. Files they leave behind are discarded. The [builder's rules](../plugins/zunft/src/prompts.ts) are part of its system prompt: the smallest change that meets the item, a test for new logic and bug fixes, the docs the change makes wrong, a last look over the diff for what can go, and, in the functions it had to change, a fix for an old bug and a small clean-up, each in a commit of its own.
- **review:** the first review is the full one: every configured reviewer reads the whole branch at the same time. After that, a fix check, one session without a review skill, reads only what changed since the last review, against the findings the builder had to answer. An item gets one full review and at most two fix checks. A reviewer or check that returns no valid report runs once more. Afterwards the worktree goes back to the commit they started from. Each finding of the full review gets one of three tags and no severity:
  - `fix` goes back to the builder: the change breaks what the item asked for, a recorded decision, a rubric or a principle (outside Markdown files), brings a bug, lacks a test it needs, adds what nobody asked for, leaves a document wrong, has a simpler version the reviewer names, or leaves an old bug in a function it changes.
  - `old-bug` is a bug from before the change anywhere else. The ship files each as a ticket of its own, marked `Defect:`.
  - `cosmetic` is names, wording and style. The ship files all of an item's as one ticket.

  In a fix check, `fix` has a higher bar: a wrong result, a crash, lost data, a security hole or an unmet requirement of the item, and only when the session reproduced it. Anything smaller, an unanswered finding included, is `cosmetic` there and goes into the same ticket.
- **ship:** the commits the reviewers read, and nothing added since, become one commit on top of `origin/main`, with the journal entry and the tickets for what its reviews found beyond the item. The `ci` commands run again on it before the push.
- **stuck:** the source tracker gets a note with the reason and the branch, and the item leaves the queue. A person decides what happens next.

| From | To | When |
|---|---|---|
| build | build | the builder did not report `pass`, left work uncommitted or off the branch, or CI is red |
| build | review | `pass` and CI is green |
| build | stuck | the builder reports `needs-approval`, or the last allowed build failed |
| review | build | a finding is tagged `fix` |
| review | ship | no such finding |
| review | stuck | a reviewer or fix check failed twice, or there are `fix` findings in the second fix check or with no build left |
| ship | stuck | the rebase conflicts, git or a hook refuses the commit, CI is red, the diff holds a credential, or the push fails |

An item in progress whose queue file was deleted or broken on `main` goes to stuck when the next run resumes it; a deleted one gets no note.

Two limits bound the loop. Reviews end after the second fix check. And `maxRounds`, 4 by default, counts every build of the item that ends with a report, whether it follows a red CI run or a review.

## Before and after

A run first checks that the configured reviewers and the builder's skills are installed and enabled. If one is missing it builds nothing, names it and stops with exit code 1; `/zunft:setup` installs the plugins zunft needs.

Before the first step, the program reads `.zunft/config.json` from `origin/main` and finishes an item that an earlier run left unfinished. Otherwise it takes the queue file with the lowest name and opens a worktree on the branch `factory/<name>`. A branch that already exists is kept, so a requeued item carries on from its earlier work.

It then runs the `ci` commands on that worktree, unless it holds earlier work of a requeued item, which may be what is red. If they fail, the run stops with `red baseline: ...` and exit code 1, and the item stays in the queue. Repair the suite first, or queue a `kind: defect` item for it: a defect skips this check, because the red suite may be the defect.

After a ship or a stuck note, the worktree and the state file go. A shipped item's branch is deleted; a stuck item's branch stays if it holds work, and its worktree stays too if that work is uncommitted or was committed off the branch, and in the second case the note names it. Credentials in a reason are masked.

## Running it

1. Run `/zunft:setup` to name the source tracker and the `ci` commands, and to install the plugins zunft needs.
2. In one session, run `/zunft:refine` and work through tickets with Claude until a few are queued.
3. Run `/zunft:work`, or `node <plugin>/src/cli.ts work --auto` from the repo root in a plain terminal, which suits an overnight run better; `<plugin>` is the `installPath` that `claude plugin list --json` shows for `zunft@zunft`. The program loops by itself until the queue is empty or it pauses.

The [plugin README](../plugins/zunft/README.md) lists the commands, the config keys and the exit codes.

The program pauses, with exit code 3, when one of your Claude usage windows, the five-hour or the weekly one, has reached `usageThreshold`, or when Claude refuses a session or warns without giving a number. At the weekly limit that can mean standing still for days. It checks before it picks an item and before every build, and it also stops at once when a session is refused. The line names the window and its reset; start it again after that time, and it carries on at the step it had reached.

## Watching and steering

- **Watch:** `work` prints one line per step, one when an item ends with the commit or the reason, and the address of a local status page. It shows the backlog, the queue and the last ten items that ended, stuck ones first, and the item in progress: the steps it took, every build with its CI and reviews, its time and its cost at list prices. A card or a field opens the details. Queue and backlog are the ones on `origin/main`, as the program sees them, so an item you have not pushed is not there yet. `Retro` marks an item that got stuck or took more than one build. Afterwards, read `git log` on `main` and the journal, where each entry ends with a `factory:` line counting the builds.
- **Steer:** add, rename, edit or delete queue files and push. The program reads the queue from `origin/main` before each pick. A file name becomes a branch name, so it must be one git takes: letters of any script are fine; spaces, any of `~^:?*[\`, `..`, `@{`, a dot at either end or `.lock` at the end are not, and send the item to stuck.
- **Settle a stuck item:** put your ruling into the item's text and queue it again under the same name. The builder finds its earlier work, uncommitted files included.
- **Stop:** Ctrl-C. The next run carries on from the step it had reached.

## State and logs

Everything the program keeps on your machine is in `.zunft/state/`, which it excludes from git: one `<name>.json` for the item in progress, the `lock`, the latest numbers of every usage window in `usage`, a `<name>.baseline` while the first `ci` run goes on, and the worktrees in `worktrees/`. An item whose worktree folder has lost its `.git`, or was never finished, gets a new worktree from its branch. After you change the Claude login or API key, delete `.zunft/state/usage`: its numbers belong to the old one and can pause every run until their window resets. Every session's messages are in `log/<name>/`, one file per session, and stay after the item ends. `steps.jsonl` beside them has one line per decision of the program, with the output of the CI commands; the status page reads both. A second run exits at once while a live one holds the lock.

## Scope

- One item at a time, and one run per checkout.
- The program has to keep running. There is no cron runner.
