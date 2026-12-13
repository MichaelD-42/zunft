# The orchestrator resolves a stuck item once

Decision 2026-12-13 ruled that the orchestrator resolves a stuck item itself so the loop keeps going, records the ruling and tells the user afterwards. Until now the dotbrain loop has run that rule from a memory note only. This spec writes it into zunft's factory skill. Nothing runs zunft's copy before cutover, so the first loop on `/zunft:factory` (or `/zunft:work`) is the first loop to use it.

## What a ruling is

A ruling decides how the stuck item's open findings get fixed. It is made from the reports alone: the orchestrator still never edits code and never reads a diff. A builder applies the ruling through the existing resume path, and the orchestrator makes no hand fix.

A ruling may:
- decide which finding gets fixed and how, from among the reviewers' own proposals;
- move a finding out of the item's scope into a backlog follow-up.

A ruling may never change `done when`, the agreed tests, the Tunable ranges or the spec, and never weakens a check. A finding that can only be met by changing one of those stays stuck for the user.

## When the orchestrator rules

Stuck reads `git show origin/main:.brain/queue/<name>.md` before anything else. It rules when both of these hold:

1. The why is a review finding (a repeated `fix` finding, a `fix` finding outside the last fix round's lines, or a Critical or Important `fix` finding in the second fix check) or no progress after 3 rounds.
2. The item has no `ruled: orchestrator` line.

Anything else gets the stuck note as today: `needs-approval` (only the user approves a departure from the item or its spec), a stale worktree, a reviewer that failed twice, a failed ship, a ruling the boundary above forbids, and an item that was already ruled on once. An item that was ruled on once gets the stuck note `stuck: <why>; ruled once by orchestrator; branch factory/<name>`.

## The requeue

The ruling goes out in one note push, which holds:
- the queue file, rewritten under the same `<name>` so that `factory/<name>` is kept, with a header line `ruled: orchestrator` and a paragraph `Orchestrator ruling (<date>): <ruling>` in its text;
  - for review findings: a `resume: <the builder's last head>; <the open findings the ruling leaves to fix>` line, so the next run applies the ruling as its first fix round and its fix check;
  - for no progress: no `resume:` line, so the next builder carries on with the kept branch and the whole change gets a first-pass review;
- a journal line ending `factory: <rounds> rounds, <fix rounds> fix rounds, stuck at <step>; ruled by orchestrator: <ruling>`;
- a ticket for each flaky test, as today;
- a decisions entry, only when the ruling settles a question beyond the item, such as a protocol rule.

No stuck note goes to the source tracker. A GitHub issue keeps `ready-for-agent`, and `source: backlog` gets no backlog line.

The iteration report adds one line: `ruled <name>: <ruling, one line>; branch factory/<name>`.

## Where it lives

The rule is written once, in the Stuck section of `plugins/zunft/skills/factory/SKILL.md`. The `stuck` stage in `factory.yaml` already points at that section, and the blueprint gains no stage and no edge, so `factory_check.py`'s invariants are unchanged. The skill's opening paragraph, which today sends every block into the stuck note, names the ruling. Refine's queue format lists `ruled: orchestrator` as a line only the factory writes. Refine never writes it, so an item the user settles gets one fresh ruling.

The user widened the scope in 008's fix round (2026-12-13), because a no-progress requeue has no `resume:` line and its kept branch may be red. The builder worker `plugins/zunft/factory/workers/builder/worker.md` reads the item from origin/main's copy, and takes status and cause from origin/main's suite as the resume baseline does, whenever the kept branch exists and that copy has a `resume:` or a `ruled: orchestrator` line; without a `resume:` line it then runs rounds and a full first-pass review on the kept branch. Step 5's Resume bullet and the builder's `fix:` message send "the ruling (the user's or the orchestrator's)" instead of "the user's ruling".

## Not in scope

The orchestrator does not approve a departure from an item or its spec (`needs-approval`), and does not resolve environment failures. dotbrain's `brain:factory` is not changed: it keeps running on the memory rule until cutover. The same rule stated in several files stays the concern of the "one home per protocol rule" backlog line.
