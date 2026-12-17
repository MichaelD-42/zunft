# The Node factory audits the repo every N ships and queues what must be fixed

On 2026-12-17 the user asked for an audit step like ponytail's. Two data points from 2026-12-13 set the shape. ponytail-review, run on every item's diff, reported 2 blocking spots no other reviewer did in 112 runs at 7.2M tokens, and left the review (decision of 2026-12-13). A single hand-run `ponytail-audit` of the whole factory the same day found seven real issues, all fixed as 0.4.1. The audit's value is the whole-repo view a per-item diff review cannot have, so it runs on a cadence, not per item.

The user chose: audit every N ships, and put what must be fixed straight into the queue.

## Design

1. **Cadence.** State keeps `shipsSinceAudit`. Each ship of an item that is not itself from an audit adds one. When it reaches `audit.every` (config, default 3), the next step after `close` is `audit`, before the next pick. An audit-born item's ship does not count, so audits cannot feed themselves.
2. **Run.** One fresh agent session in a detached worktree at the current `origin/main`, invoking `ponytail:ponytail-audit` on the whole repo. The Schaumeister denies every write: the audit changes nothing. Its report is a schema in `schemas.ts`: `findings: [{group: "must" | "should" | "nice", file, line, title, problem, fix}]`, plus `notChecked`.
3. **Filing.** Each `must` finding becomes a queue item through the tracker: `000-audit-<sha7>-<n>.md`, `kind: defect`, `source: audit <sha>`, `done when: a test that reproduces <problem> fails before the fix and the suite passes after`, with the finding's problem and fix as its text. `should` findings become Important follow-ups, as the review's are. `nice` findings go only into the journal line. A finding whose `file` and `title` match an open queue item or backlog line is skipped.
4. **Safety valve.** An audit item skips refine, so the defect loop is its gate: the builder must first reproduce the problem with a failing test. A finding it cannot reproduce answers `needs-approval`, which goes to the stuck note and the user, not to a ruling.
5. **Replay.** The audit step is keyed on the `origin/main` sha in state. A crash replays the same audit; filing is idempotent through the name `000-audit-<sha7>-<n>` and the duplicate check. `shipsSinceAudit` resets only after filing has pushed.
6. **Order.** `000-` items sort first, so audit items run before the next refined item. This is wanted: what must be fixed comes before new features.

## Cost

One whole-repo agent pass per `audit.every` ships, plus one builder per `must` finding. ponytail-audit caps itself at 20 findings.

## Sequence

After cutover (item 4), as its own queue item, so it is built into the Node program and not into the blueprint. It changes the factory's steps, so it bumps the plugin version. The pinned `ponytail` version in doctor already covers `ponytail-audit`.

## Not in scope

- An audit per item, or of the diff only: the review covers diffs.
- Auditing on an empty queue.
- Letting audit findings through without a reproducing test.

Lost: the refine gate for `must` findings, traded for the defect loop's reproduce-first gate; and a batch's flow, which an audit interrupts every `audit.every` ships.
