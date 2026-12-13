The first pass starts these reviewers in parallel, each as a fresh subagent (`general-purpose`, `isolation: "worktree"`) with the body of `factory/workers/reviewer/worker.md` in this plugin as its prompt, its placeholders filled in and its fix-check line left out, and waits for all their reports:

- `mattpocock-skills:code-review`.
- Claude Code's built-in `code-review` at its default level, never max or ultra.
- `ponytail:ponytail-review`.

Skip a reviewer whose skill is not installed. Once every reviewer has reported, remove the worktree each `worktree:` line names with `git worktree remove`, then delete its `branch:` with `git branch -D`. A reviewer whose report says `findings: reviewer failed` runs again as `workers/reviewer/worker.md` says.

Minor findings are optional: they never send the change back. Only Critical or Important findings tagged `fix` go to the builder. A `follow-up` finding never sends the item back or to the stuck stage; keep each Important `follow-up` finding, with the reviewer that reported it, for the ship stage. An item that goes to the stuck stage files no `follow-up` finding. Done when every reviewer has reported.
