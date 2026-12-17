# The Node factory audits the repo every N ships and queues what must be fixed

On 2026-12-17 the user asked for an audit step like ponytail's. Two data points from 2026-12-13 set the shape. ponytail-review, run on every item's diff, reported 2 blocking spots no other reviewer did in 112 runs at 7.2M tokens, and left the review (decision of 2026-12-13). A single hand-run `ponytail-audit` of the whole factory the same day found seven real issues, all fixed as 0.4.1. The audit's value is the whole-repo view a per-item diff review cannot have, so it runs on a cadence, not per item.

The user chose: audit every N ships, and put what must be fixed straight into the queue. Refine settled the rest on 2026-12-17.

## Design

1. **Place.** A new step `audit` sits between `ci` and `pick`: `ci → audit → pick`. It runs only in auto mode and only when `ci` is not resuming an item. `zunft work <item>` never audits. Below the threshold, `audit` goes straight to `pick` with no agent run.
2. **Counter.** `.zunft/state/audit.json` holds `{shipsSinceAudit, pending: {sha, report | null} | null}`. It is the only state that outlives an item, and `ci`'s resume scan skips it as it skips `usage.json`. `close` adds one when its `after` is `ship` and the item's name does not start with `000-audit-`, so audits cannot feed themselves.
3. **Config.** Flat keys, because `parseConfig` merges shallowly: `auditEvery` (integer ≥ 1, default 3) and `auditSkill` (default `ponytail:ponytail-audit`). There is no off switch; a repo that wants none sets a high `auditEvery`.
4. **Run.** At the threshold, `pending.sha` is set to `origin/main` and saved, then one agent session runs in a detached checkout of `origin/main` (`withMain`), with `builder: false` so it writes nothing. The prompt names the skill as `/${auditSkill}`, as the review prompt names a reviewer. The report is a schema in `schemas.ts`: `findings: [{group: "must" | "should" | "nice", file, line, title, problem, fix}]` and `notChecked`. It is saved in `pending.report` as soon as it returns.
5. **Filing.** Up to 5 `must` findings become queue items through the tracker's existing `fileDefect`, in one `onMain` push. Each is `000-audit-<sha7>-<n>`, `kind: defect`, its title the finding's title, `done when: a test that reproduces <problem> fails before the fix and the suite passes after`, and its text the `<file>:<line>`, the problem and the proposed fix. The name prefix is the only marker of an audit item; there is no `source:` line. `should`, `nice` and `must` findings over the cap go only into the audit's journal line.
6. **Duplicates.** A `must` finding is skipped when its name already exists, when an open queue item has the same title, or when an open backlog line contains the title, so an audit item that went to stuck is not refiled every N ships.
7. **Safety valve.** An audit item skips refine, so the defect loop is its gate: the builder must first reproduce the problem with a failing test. A finding it cannot reproduce answers `needs-approval`, which goes to the stuck note and the user, not to a ruling.
8. **Failure.** The skill not installed (checked at init, as `reviewersInstalled` checks reviewers): log it, change nothing, go to `pick`; the next run tries again. The agent failing or its report failing the schema: log it, reset the counter, clear `pending`, go to `pick`. An audit never blocks the queue.
9. **Replay.** A crash before the report audits the same sha again. A crash after it files from the saved report without a second agent run. The counter and `pending` are cleared only after the filing push has landed; the fixed names and the duplicate check make a refiling a no-op.
10. **Order.** `000-` items sort first, so audit items run before the next refined item. This is wanted: what must be fixed comes before new features.

## Cost

One whole-repo agent pass per `auditEvery` ships, plus one builder per filed `must` finding, at most 5 per audit.

## Sequence

After cutover (item 4), as its own queue item, so it is built into the Node program and not into the blueprint. It changes the factory's steps, so it raises the plugin's minor version from whatever the cutover left.

## Not in scope

- An audit per item, or of the diff only: the review covers diffs.
- Auditing on an empty queue, or in `zunft work <item>`.
- Filing `should` findings as tickets: `fileFollowUp` needs an item.
- Letting audit findings through without a reproducing test.
- A live, paid audit run in the tests.

Lost: the refine gate for `must` findings, traded for the defect loop's reproduce-first gate; `should` findings as tickets; and a batch's flow, which an audit interrupts every `auditEvery` ships.
