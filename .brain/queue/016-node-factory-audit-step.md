# Node factory audit step: ponytail-audit every N ships queues Must-fix findings as 000-audit- defects
kind: feature
done when: in plugins/zunft, `npm ci && npm run typecheck && npm test` passes on Node 22.18 or later with every test the plan's tasks list
spec: .brain/specs/2026-12-17-audit-step-design.md
plan: .brain/plans/2026-12-17-node-factory-audit-step.md
source: backlog

Built after the cutover (items 014 live run and 015 cutover), into the Node program. A step `audit` between `ci` and `pick` runs, every `auditEvery` ships (default 3), the `auditSkill` (default `ponytail:ponytail-audit`) read-only on a detached `origin/main`, and files up to 5 `must` findings as `000-audit-<sha7>-<n>` defect items through `tracker.fileDefect` in one push. Counter and pending audit live in `.zunft/state/audit.json`; audit-born ships never count. `should` and `nice` findings, and `must` findings over the cap, go only into the journal line. A missing skill skips the audit; an agent error or bad report resets the counter. An audit never blocks the queue. Raise the plugin's minor version. The spec and the plan's Constraints hold with exact values.

Not in scope: auditing per item or on an empty queue, auditing in `zunft work <item>`, filing `should` findings as tickets, a live paid audit in the tests, any change to the tracker port.

Tests: `test/config.test.ts` (auditEvery, auditSkill), `test/schemas.test.ts` (audit report), `test/state.test.ts` (audit.json), `test/route.test.ts` (ci→audit, audit→pick on skip, filed and failed), `test/main.test.ts` through the fake agent (counting, filing with exact text, cap, duplicates, missing skill, agent failure, `zunft work <item>`, crash replay after the report and after the push, ci's resume scan ignoring audit.json). No live agent run.
Tunable: the per-audit cap of filed `must` findings, 3 to 10, set at 5; tuned against how many items a night run ships, so audit items do not crowd out refined ones.
