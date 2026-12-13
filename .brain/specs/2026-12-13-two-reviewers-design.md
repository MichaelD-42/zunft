# Review runs Pocock and the built-in code-review, not ponytail-review

On 2026-12-13 the user asked whether the factory needs all three reviewers. Every reviewer run on this machine was read, 2026-12-06 to 2026-12-13, in agentic-game-factory, urbar, zunft and dotbrain. Each pass's Critical or Important `fix` findings were grouped by file, within 6 lines, and counted where only one reviewer reported that spot:

| Reviewer | Runs | Tokens | Blocking spots no other reviewer reported |
|---|---|---|---|
| Pocock `code-review` | 109 | 8.3M | 44 |
| built-in `code-review` | 111 | 6.3M | 46 |
| `ponytail-review` | 112 | 7.2M | 2 |

The grouping is rough, and the count is of reported findings, not confirmed defects. Pocock's axis subagents are counted apart, so its cost is higher than shown. ponytail-review's Minor simplification findings never block, and the builder already invokes `ponytail:ponytail` every round.

## Changes

1. The review stage's first pass runs Pocock's `code-review` and the built-in `code-review`, not `ponytail-review`.
2. A fix check runs only the reviewers whose reports had Critical or Important `fix` findings. A resumed item's first fix check still runs every first-pass reviewer.
3. `ponytail` stays a dependency, for the builder.

Lost: ponytail-review's two lone blocking finds in 112 runs, and its Minor simplification findings at review time.
