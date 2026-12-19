# Glossary

<!-- One `## Term` heading per entry, one to three sentences below it. Alphabetical. -->
## Beschau
The Schaumeister's inspection of one green round, before review: a model call reads the round's diff, the item and the Schaumeister's records, and answers in scope or not, with the reason. A first veto gives the builder one more round; a second sends the item to stuck.

## Builder
The subagent the orchestrator starts for one queue item, in its own worktree on the branch `factory/<name>`. It runs the baseline, every round, the fixes for review findings and the ship, and answers each request with a fixed-line report.

## dotbrain
The current tool (repo `~/workspace/dotbrain`): a project brain in `.brain/` plus a software factory. It builds vogt, urbar and zunft, then is decommissioned.

## Factory
The autonomous build mode: the Node program, started with `/zunft:work` or `node <plugin>/src/cli.ts work --auto`. Inner loop: Queue > (Plan > Build > Validate) > Review > Ship. Outer loop for defects: Queue > (Reproduce > Fix > Retest) > Review > Ship. Each bracket is a loop that exits on its last step or returns to its first. The human is on the loop, not in it.

## Fix check
The review pass after a fix round. The reviewers that raised Critical or Important `fix` findings review only that round's commits. New findings only on the round's own lines earn one more fix round; a repeated finding, or a second fix check that still finds one, sends the item to stuck.

## Follow-up
A review finding outside the item's scope: it breaks none of the item's done-when, spec, decisions, rubrics or principles. It never goes to the fix round and is filed as a ticket after the ship.

## kanzlei
Domain- or department-level second brain. It harvests and combines knowledge from many urbar instances. A second package in the urbar repo.

## Orchestrator
The Node program's loop (`main()` in `plugins/zunft/src/main.ts`): it picks items, runs agents, counts rounds and routes on their reports; it never edits code.

## Queue
The `.brain/queue/` directory: refined items, one file each, that the factory builds without asking. Ideas start in `backlog.md`, and only the refine loop moves an item into the queue.

## Round
One pass of an item's loop by the builder, ending in a round report: Plan > Build > Validate for a feature, Reproduce > Fix > Retest for a defect. A round makes progress when its `suite:` line passes more tests than the report before it.

## Schaumeister
The task master of the Node factory, named for the guild's inspector: it watches every agent run from outside, denies forbidden tool calls and records soft drift, holds the Beschau on each green round, and gives the one ruling on a stuck item. The program orchestrates; the Schaumeister is its only judgment about the work. Reviewers are not Schaumeister.

## Source tracker
Where a repo's work items live before refinement: urbar's backlog or GitHub Issues. zunft reaches it only through the tracker mapping in `docs/agents/issue-tracker.md`; the queue is never the source tracker.

## Stuck
The factory's exit for an item it cannot finish: three rounds without progress, a fix check whose Critical or Important `fix` findings repeat or fall outside the fix round's lines, or a second fix check that finds one, a reviewer that fails twice, or `needs-approval`. The queue file is deleted, and a stuck note on the source tracker names the why and the kept branch: a backlog line, or a comment on the source issue with its label set to `needs-triage`. On a review finding or no progress the orchestrator rules once instead: it requeues the item under the same name with a `ruled: orchestrator` line, and the next builder applies the ruling; a second stuck gets the note.

## Tunable
A line in a queue item naming a number the builder may set inside an agreed range, against a stated bar. A value outside the range, or any other change to what the item states, needs the user's approval.

## urbar
Project-level second brain: the documentation and knowledge of one project. Successor to dotbrain's brain.

## vogt
The team-lead tool (repo `vogt`): an agentic framework for running a team as team lead (email, calendar, tickets, projects) with an HTML dashboard, built on the Claude Agent SDK. It orchestrates urbar and zunft and ships no connectors.

## zunft
Software factory: refinement, queue, implement, test, deploy. Successor to dotbrain's factory.
