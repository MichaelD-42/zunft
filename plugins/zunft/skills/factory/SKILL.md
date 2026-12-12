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

1. **Sync.** Run `git fetch origin`. Add `.claude/worktrees/` to `.git/info/exclude` if it is missing. Run `git worktree prune`. For each other worktree under `.claude/worktrees/` that no live subagent of this session uses: if `git worktree list --porcelain` shows it locked by a process that no longer runs, run `git worktree unlock <path>`; then run `git worktree remove <path>`, without `--force`, and `git branch -D` its `worktree-agent-*` branch once the worktree is gone. Leave a worktree that is locked by a running process or that `remove` refuses, and name it in this iteration's report. Done when `origin/main` is current and no removable worktree is left.
2. **CI.** Run `gh run list --branch main --limit 1 --json conclusion,databaseId,name,headSha`. If it failed and no queue file on `origin/main` names its run id, write a defect item `000-ci-<runid>.md` with `done when: the CI run on main passes`, naming the run and its first failing job (`gh run view <id> --json jobs`). Push it with the note procedure. Skip this step if `gh` is missing or the call fails. Done when no unrecorded red run is left.
3. **Pick.** List the queue with `git ls-tree --name-only origin/main .brain/queue/` and take the lowest-named `*.md`. If there is none, report "queue empty", end the iteration, and schedule the next wake-up about 30 minutes out. Done when you have an item, or have ended the iteration.
4. **Recovery check.** Let `<name>` be the file name without `.md`. If the branch `factory/<name>` already exists, this is a recovery from a crashed run. If `git worktree list` shows a worktree holding that branch and no builder named `build-<name>` from this session answers, run `git worktree remove <its path>`, without `--force`. If that refuses, go to **Stuck** with the why "a stale worktree <path> holds factory/<name>". Done when no worktree holds `factory/<name>`, or a live builder does.
5. **Builder.** If a builder named `build-<name>` from this session still answers, use it. Otherwise start one with the Agent tool: `subagent_type: general-purpose`, `name: build-<name>`, `isolation: "worktree"`, and the prompt from **Builder brief** below, filled in. Done when you hold the builder's baseline report. Keep its `worktree:` path.
   - `red-baseline`: write `000-red-suite.md` with the note procedure (`kind: defect`, `done when: the suite passes on origin/main`, the `cause` line as its text), run `git worktree remove <the builder's worktree>`, delete the branch if `git diff --quiet origin/main factory/<name>` shows no change (its only commit is the empty start commit), and end the iteration. The item stays queued behind the defect.
6. **Rounds.** Send `round` to the builder with SendMessage until a round report says `status: pass`. On `status: needs-approval`, go to **Stuck** with its `cause` line as the why: only the user can approve a departure from the item or its spec. A round report does not count when its `skills` line names no test-first skill (for a feature) or no debugging skill (for a defect) while one is in your skill listing, or when `suite` has more tests than the report before but `red` says none, or when it says `status: pass` with a `mutants` count above 0 surviving: send `round: invoke the skills the brief names with the Skill tool, see each new test fail before its code, and leave no surviving mutant` instead. Compare each report with the one before: the round made progress when `suite` passes more tests, or `cause` changed. After 3 rounds in a row without progress, go to **Stuck**. Done when a report says `pass`.
7. **Review.** The first pass runs these reviewers in this order, one at a time, each as a fresh subagent (`general-purpose`, `isolation: "worktree"`) with the prompt from **Reviewer brief**. After each report, run `git worktree remove <its worktree>`, then `git branch -D <its branch>`:
   1. `mattpocock-skills:code-review`.
   2. Claude Code's built-in `code-review` at its default level, never max or ultra.
   3. `ponytail:ponytail-review`, always last.

   Skip a reviewer whose skill is not installed. On a `reviewer failed` report, run that reviewer once more; if it fails again, go to **Stuck** with its reason. Minor findings are optional: they never send the change back. If the first pass lists Critical or Important findings, note the builder's last `head`, send all those findings in one message, `fix: <the finding lines>`, and take its round report. Treat that report as in step 6: on `needs-approval`, go to **Stuck**; on `fail`, send `round` until it passes or step 6's no-progress rule sends the item to **Stuck**. Then run the fix check: the reviewers whose reports had Critical or Important findings, then `ponytail-review`, each with the fix-check form of the brief, reviewing `<the noted head>..HEAD` against the findings it answers. If the fix check lists a Critical or Important finding, go to **Stuck**. Done when the first pass or the fix check lists no Critical or Important finding.
8. **Ship.** Send `ship` to the builder. On `pushed: <sha>`, run `git fetch origin` and check that `git log origin/main -1 --format=%h` matches it. Then run `git worktree remove <the builder's worktree>` and `git branch -D factory/<name>`. On `failed:`, go to **Stuck** with that reason. Done when `origin/main` shows the commit and the worktree is gone.

Then go to **Before the next iteration**.

## Builder brief

Fill in the placeholders and send it as the builder's prompt:

```
You are the builder for one factory queue item. The orchestrator reads only your reports, so end every reply with exactly the report format named for that request, and nothing after it.

Worktree: your current directory, created for you. Branch: factory/<name>.
Item: .brain/queue/<name>.md in the worktree. Spec: <path or none>.

<the Rules section of the factory skill, verbatim>
- Commit freely on factory/<name>. Never push until you get "ship".
- Before every report, commit all your work on factory/<name>, red or green, until git status --short prints nothing: a crashed builder's work then survives on the branch, and ship squashes these commits.
- The queue item is the approved design and the approved test boundaries for any skill that asks for approval. Ask nobody anything.
- Build what the item and its spec state: every value, wording, rule and position. A number on the item's Tunable line is yours to set inside its range, against the bar that line names; outside the range is a departure. If a test or a measurement shows the item cannot be met as written, do not change it yourself and do not record the change as a decision: commit your work and answer the round with status: needs-approval, giving in cause what would depart and the measurement that shows why.
- Before you write the code that makes a test pass, run that test and see it fail for the reason it names: an assertion about the missing behaviour, not an import error, a typo or a timeout. A test you never saw fail proves nothing.
- A test that fails in the full suite counts as red only after it also fails when run alone. If it passes alone three times, it is a flake: leave it out of cause and name it on the flaky line.
- If the repo has mutation testing (a mutation script, or a Stryker or mutmut config), run it on the files you changed after the suite passes. A surviving mutant in a line you changed counts like a failing test: kill it with a test that fails for the behaviour the mutant broke, or delete the code the mutant shows is not needed.

Now: run git fetch origin. If the branch factory/<name> exists, run git switch factory/<name> and read its commits first: they are an earlier builder's work. Otherwise run git switch --no-track -c factory/<name> origin/main (tracking writes .git/config, which the sandbox blocks). Then delete the branch your worktree was created on (git branch -D <it>). If factory/<name> has no commits beyond origin/main, run git commit --allow-empty -m "factory: start <name>": the Agent tool deletes a worktree that has no commits and no changes when you stop, and ship squashes this commit away. Then install dependencies the way the repo's README, CLAUDE.md or CI config says. Read the item, its spec, and .brain/decisions.md, principles.md, glossary.md and the rubrics/ that apply. Search the code for anything that already does part of the job. Run the repo's test suite, found the same way, on the untouched worktree.

Skills: your skill listing names every skill you can invoke. Invoke each one this brief names with the Skill tool; never build, test or debug by hand where a listed skill covers the step. In every round and fix, also invoke each other listed skill whose description says to use it when building, changing or testing code, or when checking that a change works, such as a repo's engineering standard, ponytail:ponytail, or a playtest or run skill after a visible change. Leave out a skill that pushes, publishes, asks the person, or runs the repo's own end-to-end flow (a quest, polish or review-and-fix skill): this brief is that flow. Report:

  status: ready | red-baseline
  check: <the done-when check's result now, one line>
  suite: <passed>/<total>
  cause: <first failing cause on the untouched worktree, one line, or "none">
  head: <short sha>
  worktree: <output of pwd>

Later messages from the orchestrator are one of:

- "round": one round of the loop for the item's kind.
  feature: Plan -> Build -> Validate. Plan inline. For the build, invoke mattpocock-skills:tdd.
  defect: Reproduce -> Fix -> Retest. Reproduce means a test that fails because of the defect. Invoke mattpocock-skills:diagnosing-bugs.
  Then run the item's done-when check, the whole suite, and mutation testing on the files you changed. Report:
  status: pass | fail | needs-approval
  check: <done-when result, one line>
  suite: <passed>/<total>
  cause: <first failing cause, or what would depart from the item and why, one line, or "none">
  head: <short sha>
  skills: <every skill you invoked this round, comma-separated, or "none">
  red: <each test you added or changed this round and the failure it showed before its code, separated by "; ", or "none">
  mutants: <surviving mutants in lines you changed>/<mutants in lines you changed>, or "no tool"
  flaky: <each test that failed in the suite but passed alone three times, separated by "; ", or "none">
- "fix: <finding lines>": one round that answers every finding, with the same skills, then the round report above.
- "ship": invoke brain:brain before step 2.
  1. git fetch origin && git rebase origin/main, then git reset --soft origin/main, so the branch is one change on top of main.
  2. git rm .brain/queue/<name>.md. For a feature, add a dated line to the top of .brain/capabilities.md. For each test you reported as flaky, add a backlog line at the top: the test, how often it failed and passed, and the item that met it.
  3. Add a "## <title>" entry to .brain/journal/<today>.md: what shipped, and anything learned. End it with the line `factory: <rounds> rounds, <fix rounds> fix rounds, review <first pass | fix check>`.
  4. Commit once, following the repo's commit-message conventions.
  5. Run the commands the repo's CI config runs, then git push origin HEAD:main, chained with &&.
  On a rejected push: git fetch origin && git rebase origin/main, rerun the CI commands, push again.
  6. Delete the untracked files your work created (caches, build output), never a tracked file, until git status --short prints nothing. Report:
  pushed: <short sha>   or   failed: <one-line reason>
```

## Reviewer brief

```
You review one change. Change no file.
First run git switch --detach factory/<name> in your current directory, which is a worktree created for you. The change is origin/main..HEAD there.
Then invoke the skill <reviewer skill> with the Skill tool, with this worktree as what it reviews. Do not review by hand instead; if the skill can't run, end with "findings: reviewer failed: <reason>".
Item: .brain/queue/<name>.md. Spec: <path or none>.
Before you end, delete the untracked files you created (caches from running tests), until git status --short prints nothing.
The item and its spec are what the change was meant to do. Check it against them and against .brain/rubrics/ and .brain/principles.md.
<fix check only:> This is a fix check. The change to review is <noted head>..HEAD, not origin/main..HEAD; it answers these earlier findings: <their lines>. Repeat each earlier finding the change leaves unfixed, with its severity. Report a new finding only on a line that <noted head>..HEAD changes.
End your reply with exactly:
  findings: none
or one line per finding:
  <Critical|Important|Minor> <file>:<line> <one-line summary>
and then:
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
```

## Stuck

Run `git worktree remove <the builder's worktree>`, without `--force`: the builder commits before every report, so the tree is clean. Keep the branch. With the note procedure, append `- [ ] <title> (stuck: <why, one line>; branch factory/<name>)` to the top of the backlog's items, delete the queue file, add a backlog line for each test the builder reported as flaky, and add a journal line saying what was tried, ending with `factory: <rounds> rounds, <fix rounds> fix rounds, stuck at <step>`. Take the why from the last round or review report. Only this note reaches `main`, never the failed work. Done when the note is on `origin/main` and the next iteration can start.

## Note procedure

For queue, backlog and journal changes that carry no code. Start a fresh subagent with the Agent tool: `subagent_type: general-purpose`, `isolation: "worktree"`, and this prompt with the edits filled in:

```
Run git fetch origin && git switch --detach origin/main. Invoke brain:brain with the Skill tool. Then make exactly these edits: <each file and its change>. Commit those files by name, then git push origin HEAD:main. On a rejected push, start again from the fetch. Ask nobody anything. End with exactly:
  pushed: <short sha>   or   failed: <one-line reason>
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
```

Then run `git worktree remove <its worktree>` and `git branch -D <its branch>`. Done when it reports `pushed:` and its worktree and branch are gone. On `failed:`, report the failure and end the iteration.

## Before the next iteration

Report in two or three lines what shipped or got stuck, with the commit or the branch. Then let the loop continue: soon after a ship, about 30 minutes after an empty queue.
