---
name: factory
description: Use only when started as `/loop /zunft:factory` - orchestrates the next `.brain/queue/` item through builder and reviewer subagents and pushes it to main without asking the user
---

# Factory

One iteration takes one queue item to `main`, or sets it aside as stuck. The user is on the loop, not in it: they refined every queue item with `/zunft:refine`, so the item is the approved design. Ask the user nothing. A question you would ask, or a block you can't get past, goes into the stuck note instead: never end a turn on a question.

This session is the **orchestrator**. It decides, dispatches and checks. It never edits code, never commits in a builder's worktree, never runs the test suite and never reads a diff. One **builder** subagent per item does that work, and fresh **reviewer** subagents check it. Each of them answers with a short report in a fixed format, and you decide from the report alone. Wait for each report before the next step; one subagent works at a time. That keeps this session's context small over many iterations.

**Run this session in auto mode.** The plugin grants no permissions, and subagents inherit the session's mode. A permission prompt halts the loop until the user answers it.

## Rules

These apply to the orchestrator and go verbatim into every builder brief.

- Work only in a worktree the Agent tool created for a subagent (`isolation: "worktree"`). Claude Code's sandbox lets a session write only to worktrees it created itself, so `git worktree add` worktrees are read-only there. Never edit, commit or switch branches in the main checkout: a refine session may be working there.
- Every change reaches `origin` as a single commit pushed to `main`. Never push a `factory/*` branch, never force-push, never skip hooks, never rewrite `main`.
- Chain checks and pushes with `&&`, so a failing check stops the push.
- Search `.brain/` before deciding anything. Write decisions to `.brain/decisions.md` and terms to `.brain/glossary.md` in the worktree, never to a second glossary or ADR folder.
- Paid or credentialed checks (evals that start model sessions) are not part of the test suite. If one covers the change, say so in the journal line.

## Iteration

Each step ends on a condition you can check.

1. **Sync.** Run `git fetch origin`. Add `.claude/worktrees/` to `.git/info/exclude` if it is missing. Run `git worktree prune`. For each other worktree under `.claude/worktrees/` that no live subagent of this session uses: if `git worktree list --porcelain` shows it locked by a process that no longer runs, run `git worktree unlock <path>`; then run `git worktree remove <path>`, without `--force`, and `git branch -D` its `worktree-agent-*` branch once the worktree is gone. Leave a worktree that is locked by a running process or that `remove` refuses, and name it in this iteration's report. If `git cat-file -e origin/main:docs/agents/issue-tracker.md` fails, stuck notes and flaky tests have no tracker mapping to go through: report `no tracker mapping: run /zunft:setup` and end the iteration. Done when `origin/main` is current, holds the mapping, and no removable worktree is left.
2. **CI.** Run `gh run list --branch main --limit 1 --json conclusion,databaseId,name,headSha`. If it failed and no queue file on `origin/main` names its run id, write a defect item `000-ci-<runid>.md` with `done when: the CI run on main passes`, naming the run and its first failing job (`gh run view <id> --json jobs`). Push it with the note procedure. Skip this step if `gh` is missing or the call fails. Done when no unrecorded red run is left.
3. **Pick.** List the queue with `git ls-tree --name-only origin/main .brain/queue/` and take the lowest-named `*.md`. If there is none, report "queue empty", end the iteration, and schedule the next wake-up about 30 minutes out. Done when you have an item, or have ended the iteration.
4. **Recovery check.** Let `<name>` be the file name without `.md`. If the branch `factory/<name>` already exists, this is a recovery from a crashed run. If `git worktree list` shows a worktree holding that branch and no builder named `build-<name>` from this session answers, run `git worktree remove <its path>`, without `--force`. If that refuses, go to **Stuck** with the why "a stale worktree <path> holds factory/<name>". Done when no worktree holds `factory/<name>`, or a live builder does.
5. **Builder.** If a builder named `build-<name>` from this session still answers, use it. Otherwise start one with the Agent tool: `subagent_type: general-purpose`, `name: build-<name>`, `isolation: "worktree"`, and the prompt from **Builder brief** below, filled in. Done when you hold the builder's baseline report. Keep its `worktree:` path. On `status: ready`, go to step 6.
   - `red-baseline`: write `000-red-suite.md` with the note procedure (`kind: defect`, `done when: the suite passes on origin/main`, the `cause` line as its text), run `git worktree remove <the builder's worktree>`, delete the branch if `git diff --quiet origin/main factory/<name>` shows no change (its only commit is the empty start commit), and end the iteration. The item stays queued behind the defect.
6. **Rounds.** Send `round` to the builder with SendMessage until a round report says `status: pass`. On `status: needs-approval`, go to **Stuck** with its `cause` line as the why: only the user can approve a departure from the item or its spec. A round report does not count when its `skills` line names no test-first skill (for a feature) or no debugging skill (for a defect) while one is in your skill listing, or when `suite` has more tests than the report before but `red` says none, or when it says `status: pass` with a `mutants` count above 0 surviving: send `round: invoke the skills the brief names with the Skill tool, see each new test fail before its code, and leave no surviving mutant` instead. Compare each report with the one before: the round made progress when `suite` passes more tests, or `cause` changed. After 3 rounds in a row without progress, go to **Stuck**. Done when a report says `pass`.
7. **Review.** The first pass runs these reviewers in this order, one at a time, each as a fresh subagent (`general-purpose`, `isolation: "worktree"`) with the prompt from **Reviewer brief**. After each report, run `git worktree remove <its worktree>`, then `git branch -D <its branch>`:
   1. `mattpocock-skills:code-review`.
   2. Claude Code's built-in `code-review` at its default level, never max or ultra.
   3. `ponytail:ponytail-review`, always last.

   Skip a reviewer whose skill is not installed. On a `findings: reviewer failed` report, run that reviewer once more; if it fails again, go to **Stuck** with its reason. Minor findings are optional: they never send the change back. If the first pass lists Critical or Important findings, note the builder's last `head`, send all those findings in one message, `fix: <the finding lines>`, and take its round report. Treat that report as in step 6: on `needs-approval`, go to **Stuck**; on `fail`, send `round` until it passes or step 6's no-progress rule sends the item to **Stuck**. Then run the fix check: the reviewers whose reports had Critical or Important findings, then `ponytail-review`, each with the fix-check form of the brief, reviewing `<the noted head>..HEAD` against the findings it answers. If the fix check lists a Critical or Important finding, go to **Stuck**. Done when the first pass or the fix check lists no Critical or Important finding.
8. **Ship.** Before sending it, read the item's `source:` line with `git show origin/main:.brain/queue/<name>.md`. Send `ship` to the builder. On `pushed: <sha>`, run `git fetch origin` and check that `git log origin/main -1 --format=%h` matches it. Then run `git worktree remove <the builder's worktree>` and `git branch -D factory/<name>`. Then, if `source:` names an issue or a round report's `flaky` line named a test, run the note procedure with these tracker operations: close the source issue as the mapping's "When a ticket is closed" section says, with a comment naming `<sha>`, and publish a ticket for each flaky test to the issue tracker: the test, how often it failed and passed, and the item that met it. With `source: backlog` or no `source:` line, the queue file's removal in the ship already closed the ticket. On `failed:` from the builder, go to **Stuck** with that reason. Done when `origin/main` shows the commit, the worktree is gone, and the note procedure, where it ran, reported `pushed:`.

Then go to **Before the next iteration**.

## Builder brief

The builder's prompt is the body of `factory/workers/builder/worker.md` in this plugin. Fill in its placeholders, with the Rules section above in place of `<the Rules section of the factory skill, verbatim>`. Its frontmatter's `x-brain.report` declares the lines of each report.

## Reviewer brief

The reviewer's prompt is the body of `factory/workers/reviewer/worker.md` in this plugin, with its placeholders filled in and its fix-check line kept only for a fix check. Its frontmatter's `x-brain.report` declares the lines of its report.

## Stuck

Run `git worktree remove <the builder's worktree>`, without `--force`: the builder commits before every report, so the tree is clean. Keep the branch. Read the item's `source:` line with `git show origin/main:.brain/queue/<name>.md`. With the note procedure, put the stuck note `stuck: <why, one line>; branch factory/<name>` on the source tracker: for an issue in `source:`, as tracker operations, comment the stuck note on that issue only when no comment on it names `factory/<name>`, and replace its `ready-for-agent` label with `needs-triage` only while `ready-for-agent` is on it; for `source: backlog` or no `source:` line (the factory's own `000-` items), publish `<title> (stuck: <why, one line>; branch factory/<name>)` to the issue tracker as `docs/agents/issue-tracker.md` says. Delete the queue file, publish a ticket to the issue tracker for each test on the builder's `flaky` lines, and add a journal line saying what was tried, ending with `factory: <rounds> rounds, <fix rounds> fix rounds, stuck at <step>`. Take the why from the last round report's `cause` or `check` line, the last review report's `findings:` lines, the ship report's `failed:` reason, the stale worktree that step 4 could not remove, or the reviewer that failed twice and its reason. Only this note reaches `main`, never the failed work. Done when the note is on `origin/main` and the next iteration can start.

## Note procedure

For queue, tracker and journal changes that carry no code. A tracker operation the mapping does as a file edit (the backlog's) goes into the edits; one that calls `gh` goes into the tracker operations, which run after the push. Start a fresh subagent with the Agent tool: `subagent_type: general-purpose`, `isolation: "worktree"`, and the body of `factory/workers/note/worker.md` in this plugin as its prompt, with the edits and tracker operations filled in. Its frontmatter's `x-brain.report` declares the lines of its report.

Then run `git worktree remove` on the path its `worktree:` line names and `git branch -D` on its `branch:` line. Done when it reports `pushed:` and its worktree and branch are gone. On `failed:`, report the failure and end the iteration.

## Before the next iteration

Report in two or three lines what shipped or got stuck, with the commit or the branch. Then let the loop continue: soon after a ship, about 30 minutes after an empty queue or a missing tracker mapping.
