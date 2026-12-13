# The factory loop

The factory lets Claude work through agreed tasks on its own while you stay on the loop, not in it. You decide what gets built and in what order. Claude builds, checks, reviews and ships to trunk, and asks you nothing. The brain (`.brain/`) feeds every step, so nothing already decided or built gets decided or built twice.

## The loops

```
            refine session                 factory session
Backlog ──► [Refine ⟲] ──► Queue ──► [Plan → Build → Validate ⟲] ──► Review ──► Ship
   ▲                          │ ▲     defects: [Reproduce → Fix → Retest ⟲]
   │                          │ └── stuck once: one orchestrator ruling, requeued
   └──────────────────────────┘ stuck again: back to backlog with notes
```

A bracket is a loop, not a sequence. Its last step is the exit check. A failed check goes back to the loop's first step, and only a passing one leaves the loop.

[`factory.yaml`](../plugins/zunft/factory/factory.yaml) draws the loop as a blueprint and holds its routing; what the orchestrator does in each stage, the review protocol and the stuck rule included, is in [the stage files](../plugins/zunft/factory/stages/); the builder, reviewer and note briefs and their reports are in [the worker files](../plugins/zunft/factory/workers/); and [the factory skill](../plugins/zunft/skills/work/SKILL.md) holds the rules and drives the blueprint.

## Running it

1. Run `/zunft:setup` to name the source tracker that refine and the factory read work from.
2. In one session, run `/zunft:refine` and work through backlog items with Claude until a few are queued.
3. In another session, in **auto mode**, run `/clear`, then run `/loop /zunft:work`: every orchestrator turn reads the session's whole context again, so an earlier conversation costs tokens on every turn. The plugin grants no permissions, and a permission prompt pauses the loop until you answer it.

## Staying on the loop

You never get asked, but you can always see and steer:

- **See:** `git log` on `main`, today's journal, `capabilities.md`, and stuck lines in the backlog. Each item's journal entry ends with a `factory:` line counting its rounds and fix rounds. To compare loops, run `python3 <plugin>/skills/work/scripts/factory_runs.py ~/.claude/projects/<project dir> --since <date>`: it lists each subagent's skills, how many source edits followed a red test run, how many file writes a builder made through Bash where that count cannot see them, each reviewer's findings by severity, and tokens per role.
- **Steer:** reorder, edit or delete queue files in a refine session. The factory reads the queue fresh from `origin` each iteration.
- **Stop:** end the `/loop`.

## Scope

- One factory session at a time. The file-per-item queue and the worktree per item are the shapes parallel sessions will need, but claiming items between sessions isn't built yet.
- An open session has to stay running. There is no cron runner.
- Paid checks, such as evals that start model sessions, are not part of the suite run.
