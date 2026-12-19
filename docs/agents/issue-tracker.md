# Issue tracker: .brain backlog and queue

Work for this repo lives in `.brain/`, not in GitHub Issues or `.scratch/`.

## Conventions

- An untriaged or unrefined item is one `- [ ] <title>` line at the top of `.brain/backlog.md`, newest first. Its triage state is a trailing tag, for example `- [ ] <title> (needs-info: <what is missing>)` (see `triage-labels.md`).
- An item ready for an agent is one file `.brain/queue/<NNN>-<slug>.md` in the format `/zunft:refine` writes: `# title`, then `kind:`, `done when:`, `spec:`, `plan:` and `source:` lines, then goal, constraints and `Tests:`. The factory (`/zunft:work`) builds the lowest name first.
- A spec goes to `.brain/specs/YYYY-MM-DD-<topic>-design.md`. A single queue file names it in its `spec:` line.
- One ticket is one queue file. Never put several tickets in one file.
- Use the `brain:brain` skill, where it is installed, before writing a decision, a glossary term or a journal entry; otherwise follow the file's own format: `## YYYY-MM-DD: choice` and one paragraph, or `## Term` and one to three sentences. The skill does not cover the backlog or the queue; this file does.

## When a skill says "publish to the issue tracker"

Add a `- [ ]` line to the top of `.brain/backlog.md`. Write a queue file only when the item meets refine's bar: the user has agreed the goal, a checkable "done when" and the test boundaries. A queue file reaches the factory only once it is committed and pushed to `origin/main`.

## When a skill says "fetch the relevant ticket"

Read the queue file at the path the user gives, or the backlog line they name.

## When a ticket is closed

Delete the backlog line or the queue file. Git history keeps it.

## Wayfinding operations

Used by `/wayfinder`. Wayfinding tickets are questions, not build items, so they stay out of the queue.

- **Map**: `.brain/plans/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.brain/plans/<effort>/issues/NN-<slug>.md`, numbered from `01`. A `Type:` line holds `research`, `prototype`, `grilling` or `task`; a `Status:` line holds `claimed` or `resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every ticket it lists is `resolved`.
- **Frontier**: the open, unblocked, unclaimed files in `issues/`. The lowest number goes first.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under `## Answer`, set `Status: resolved`, then add a gist and a link to the map's Decisions-so-far. A decision that outlives the effort also goes to `.brain/decisions.md`.
