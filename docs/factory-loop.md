# The factory loop

The factory lets Claude work through agreed tasks on its own while you stay on the loop, not in it. You decide what gets built and in what order. Claude builds, checks, reviews and ships to trunk, and asks you nothing. The brain (`.brain/`) feeds every step, so nothing already decided or built gets decided or built twice.

## The loops

```
            refine session                 factory session
Backlog ──► [Refine ⟲] ──► Queue ──► [Plan → Build → Validate ⟲] ──► Review ──► Ship
   ▲                          │ ▲     defects: [Reproduce → Fix → Retest ⟲]
   │                          │ └── stuck once: one Schaumeister ruling, requeued
   └──────────────────────────┘ stuck again: back to backlog with notes
```

A bracket is a loop, not a sequence. Its last step is the exit check. A failed check goes back to the loop's first step, and only a passing one leaves the loop.

The factory is a Node program, [`plugins/zunft/src/`](../plugins/zunft/src/). Its steps are `sync → ci → pick → baseline → round → beschau → review → fix → fixCheck → ship → close`, with `recovery` for an item an earlier run left half done and `stuck` for one it cannot finish. The program runs git, CI and the push itself and routes on each agent's report ([`route.ts`](../plugins/zunft/src/route.ts)); every builder, reviewer and ruling is a Claude Code session it starts. It writes each item's progress to `.zunft/state/`, so a stopped run resumes where it was.

## Running it

1. Run `/zunft:setup` to name the source tracker that refine and the factory read work from.
2. In one session, run `/zunft:refine` and work through backlog items with Claude until a few are queued.
3. Run `/zunft:work`, or `node <plugin>/src/cli.ts work --auto` from the repo root in a plain terminal, which suits an overnight run better. The program loops by itself until the queue is empty or usage pauses it; no `/loop`. `node <plugin>/src/cli.ts doctor` checks the prerequisites first.

## Staying on the loop

You never get asked, but you can always see and steer:

- **See:** `git log` on `main`, today's journal, `capabilities.md`, and stuck lines in the backlog. Each item's journal entry ends with a `factory:` line counting its rounds and fix rounds. `node <plugin>/src/cli.ts serve` shows the queue, the item in progress and the journal on a local page.
- **Steer:** reorder, edit or delete queue files in a refine session. The factory reads the queue fresh from `origin` each iteration.
- **Stop:** Ctrl-C. A second run while one holds `.zunft/state/lock` exits at once.

## Scope

- One factory session at a time. The file-per-item queue and the worktree per item are the shapes parallel sessions will need, but claiming items between sessions isn't built yet.
- An open session has to stay running. There is no cron runner.
- Paid checks, such as evals that start model sessions, are not part of the suite run.
