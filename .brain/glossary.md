# Glossary

<!-- One `## Term` heading per entry, one to three sentences below it. Alphabetical. -->
## Builder
The Claude Code session that builds one queue item, in the item's own worktree on the branch `factory/<name>`. The same session is resumed for every build and for the ship commit's message, and answers each with a report the program checks against a schema.

## dotbrain
The repo (`~/workspace/dotbrain`) of the `brain` plugin, whose `brain:brain` skill covers `.brain/`'s decisions, glossary and journal. Its factory has moved to zunft.

## Factory
The autonomous build mode: the Node program, started with `/zunft:work` or `node <plugin>/src/cli.ts work --auto`. It takes each queue item through build, review and ship, or to stuck. The human is on the loop, not in it.

## Finding tag
What a reviewer says should happen with a finding: `fix` goes back to the builder; `old-bug`, a bug from before the change outside the functions it changes, and `cosmetic` are filed on the source tracker by the ship. The prompts (`plugins/zunft/src/prompts.ts`) say what falls under each; a fix check's `fix` has a higher bar than the full review's. There is no severity.

## Fix check
The review after a build that answered findings: one session reads only what changed since the last review, and only a reproduced wrong result, crash, data loss, security hole or unmet requirement goes back. An item gets at most two.

## kanzlei
Domain- or department-level second brain. It harvests and combines knowledge from many urbar instances. A second package in the urbar repo.

## Orchestrator
The Node program's loop (`main()` in `plugins/zunft/src/main.ts`): it picks items, runs agents, counts rounds and routes on their reports; it never edits code.

## Queue
The `.brain/queue/` directory: refined items, one file each, that the factory builds without asking. Ideas start in `backlog.md`, and only the refine loop moves an item into the queue.

## Round
One build of an item: a builder session, then the repo's `ci` commands if the builder reports `pass`. `maxRounds` caps them, and a build that answers review findings counts like any other.

## Source tracker
Where a repo's work items live before refinement: `.brain/backlog.md` or GitHub Issues. Refine reaches it through the tracker mapping in `docs/agents/issue-tracker.md`, the program through `tracker` in `.zunft/config.json`; the queue is never the source tracker.

## Stuck
The factory's exit for an item it cannot finish: no build left under `maxRounds`, a `fix` finding in the second fix check, a builder that reports `needs-approval`, a reviewer that fails twice, or a ship that fails. The queue file is deleted, and a note on the source tracker names the reason and the branch `factory/<name>`. A person decides what happens next.

## Tunable
A line in a queue item naming a number the builder may set inside an agreed range, against a stated bar. A builder that needs a value outside the range cannot meet the item as written and reports `needs-approval`.

## urbar
Project-level second brain: the documentation and knowledge of one project. Successor to dotbrain's brain.

## vogt
The team-lead tool (repo `vogt`): an agentic framework for running a team as team lead (email, calendar, tickets, projects) with an HTML dashboard, built on the Claude Agent SDK. It orchestrates urbar and zunft and ships no connectors.

## zunft
Software factory: refinement, queue, implement, test, deploy. Successor to dotbrain's factory.
