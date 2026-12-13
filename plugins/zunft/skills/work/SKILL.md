---
name: work
description: Use only when started as `/loop /zunft:work` - orchestrates the next `.brain/queue/` item through builder and reviewer subagents and pushes it to main without asking the user
---

# Work

One iteration takes one queue item to `main`, or sets it aside as stuck. The user is on the loop, not in it: they refined every queue item with `/zunft:refine`, so the item is the approved design. Ask the user nothing. A block you can't get past goes to the stuck stage, and a question you would ask goes into its stuck note: never end a turn on a question.

This session is the **orchestrator**. It decides, dispatches and checks. It never edits code, never commits in a builder's worktree, never runs the test suite and never reads a diff. One **builder** subagent per item does that work, and fresh **reviewer** subagents check it. Each of them answers with a short report in a fixed format, and you decide from the report alone. One subagent works at a time, except the reviewers of one pass, which run in parallel; wait for every report a stage needs before the next stage. That keeps this session's context small over many iterations.

**Run this session in auto mode, started fresh:** run `/clear` first, since every turn reads this session's whole context again. The plugin grants no permissions, and subagents inherit the session's mode. A permission prompt halts the loop until the user answers it.

## Rules

These apply to the orchestrator and go verbatim into every builder brief.

- Work only in a worktree the Agent tool created for a subagent (`isolation: "worktree"`). Claude Code's sandbox lets a session write only to worktrees it created itself, so `git worktree add` worktrees are read-only there. Never edit, commit or switch branches in the main checkout: a refine session may be working there.
- Every change reaches `origin` as a single commit pushed to `main`. Never push a `factory/*` branch, never force-push, never skip hooks, never rewrite `main`.
- Chain checks and pushes with `&&`, so a failing check stops the push.
- Search `.brain/` before deciding anything. Write decisions to `.brain/decisions.md` and terms to `.brain/glossary.md` in the worktree, never to a second glossary or ADR folder.
- While a sandboxed command runs, the sandbox puts empty read-only placeholder files (`.bashrc`, `.mcp.json`, `.claude/` and others) into the working directory. Never stage, commit, move or delete them; a command that fails only on those paths has met the sandbox, not a defect.
- Paid or credentialed checks (evals that start model sessions) are not part of the test suite. If one covers the change, say so in the journal line.

## Iteration

A path "in this plugin" is relative to the plugin root, two directories above the base directory Claude Code names when it loads this skill. The repo you build is the current directory, and its own `plugins/` folder, if it has one, is never this plugin.

The loop is `factory/factory.yaml` in this plugin, an Open Factory Spec v0.1 blueprint. Read it at the start of each iteration and begin at the stage its `start` leads to. For each stage, read `factory/stages/<stage>.md` in this plugin and do what it says. Then follow the first edge in the stage's `to:` whose `when` holds, or its one target when `to:` names a stage alone, and run that stage next. Reaching `end` ends the iteration.

You run every stage file yourself, the stuck stage's ruling included. A stage's `worker:`, or the blueprint's own `worker:` when the stage names none, names the worker whose reports the stage acts on: `orchestrator` is this session, and the stage file says how to start or message a builder or reviewer. In `factory/workers/<worker>/worker.md`, the body of the builder's, reviewer's and note worker's file is that subagent's prompt, with its placeholders filled in, and the frontmatter's `x-brain.report` declares the lines of each report. The note procedure, which every stage that writes a queue, tracker or journal change runs, is the `x-brain.orchestrator` text in the note worker's frontmatter. Done when the iteration reaches `end`.
