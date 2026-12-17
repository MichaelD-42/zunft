# Plan: Node factory audit step

- **Spec:** `.brain/specs/2026-12-17-audit-step-design.md`.
- **Builds on:** the Node program after cutover (011 core, 012 agents, the live run and the cutover). Line numbers below are from 2026-12-17 and may have moved; find the identifiers.
- **What it adds:** a step `audit` between `ci` and `pick` that, every `auditEvery` ships, runs `/${auditSkill}` read-only on `origin/main` and queues up to 5 Must-fix findings as `000-audit-<sha7>-<n>` defect items.

## Every place the change reaches

All under `plugins/zunft/`.
- **`src/route.ts`:** add `audit` to `STEPS` and to `Plain`; `Outcomes.audit` is `{kind: "skip"} | {kind: "filed"; names: string[]} | {kind: "failed"; error: string}`; `routes.ci` goes to `audit` instead of `pick`; `routes.audit` always goes to `pick`, with a `log` on `failed`.
- **`src/state.ts`:** a new `Audit` type and its checker for `audit.json` (`{shipsSinceAudit: nat, pending: {sha: str, report: AuditReport | null} | null}`), `readAudit` and `writeAudit` beside `readState`/`writeState`, with the same tmp-and-rename write. The `obj` checker needs every key listed.
- **`src/config.ts`:** `auditEvery` (`count`, default 3) and `auditSkill` (`text`, default `ponytail:ponytail-audit`) in `Config`, `DEFAULTS` and `VALID`.
- **`src/schemas.ts` and `src/agent.ts`:** an `audit` kind in `Reports` and `VARIANTS`; `AuditReport = {findings: AuditFinding[]; notChecked: string}`, `AuditFinding = {group: "must" | "should" | "nice"; file: string; line: number; title: string; problem: string; fix: string}`; `Agent.audit({repo, worktree, config}): Promise<AuditReport>`.
- **`src/prompts.ts`:** `audit(skill)`: run `/${skill}` on the whole repo, do not audit by hand, change nothing, and answer in the report schema.
- **`src/sdk.ts`:** `audit` calls the model like `rule` does, without an `Item`, with `builder: false`, `cwd` the detached checkout, and a throwaway `Watch`. The init-time skill check that `reviewersInstalled` does also answers whether `auditSkill` is installed.
- **`src/main.ts`:**
  - `ci`'s resume scan skips `audit.json` as it skips `usage.json`.
  - a new `audit` `StepFn` in `steps`: the threshold check, `pending`, the agent run in `withMain`, filing through `onMain` and `tracker.fileDefect`, duplicates, the cap, and the journal line.
  - `close` adds one to `shipsSinceAudit` when `after` is `ship` and the name does not start with `000-audit-`.
  - `zunft work <item>` (the `{item}` target) never reaches `audit`.
- **Tests:** `test/route.test.ts`, `test/state.test.ts`, `test/config.test.ts`, `test/schemas.test.ts`, `test/main.test.ts`; the fake agent in `main.test.ts` gains `audit`.
- **`.claude-plugin/plugin.json`:** raise the minor version.
- **`README.md`:** one line on `auditEvery` and `auditSkill` under the Node factory's config.
- **Untouched:** the tracker port and both trackers, `fileFollowUp`, `.zunft/config.json` (defaults apply). No new dependency.

## Constraints

- **Cadence.** `auditEvery` default 3, integer ≥ 1, no off switch. An audit-born ship (`000-audit-` prefix) never counts.
- **Place.** `ci → audit → pick`, auto mode only, never while `ci` resumes an item.
- **Read-only.** The audit agent runs with `builder: false` in a detached checkout of `origin/main` that the program creates and removes.
- **Cap.** At most 5 `must` findings filed per audit (Tunable 3–10); the rest, and every `should` and `nice` finding, go only into the journal line.
- **Item text.** Name `000-audit-<sha7>-<n>`, `n` from 1 in report order among filed findings; `kind: defect`; title the finding's title; `done when: a test that reproduces <problem> fails before the fix and the suite passes after`; text `<file>:<line>`, the problem and the fix; no `source:` line. Filed through `tracker.fileDefect`, all in one `onMain` push.
- **Duplicates.** Skip a `must` finding when its name exists, an open queue item has the same title, or an open backlog line contains the title.
- **Failure.** Skill not installed: log, change nothing, go to `pick`. Agent error or a report off the schema: log, reset the counter, clear `pending`, go to `pick`.
- **Replay.** Set and save `pending.sha` before the agent runs; save `pending.report` when it returns; clear the counter and `pending` only after the filing push lands.
- **Version.** Raise the plugin's minor version.

## Tasks, in order

1. **Config.** `auditEvery` and `auditSkill`. Test (`config.test.ts`): defaults, a valid value parses, `auditEvery: 0` and a non-string `auditSkill` are rejected, and this repo's `.zunft/config.json` still parses.
2. **Schema.** The `audit` report kind. Test (`schemas.test.ts`): a sample audit report with one finding of each group passes and round-trips.
3. **Audit state.** `Audit`, `readAudit`, `writeAudit`. Test (`state.test.ts`): every value the checker allows parses, a missing key fails, a missing file reads as `{shipsSinceAudit: 0, pending: null}`.
4. **Routing.** `audit` in `STEPS`, `Outcomes` and `routes`. Test (`route.test.ts`): `ci → audit`; `audit` on `skip`, `filed` and `failed` each go to `pick`; `failed` sets the log.
5. **Counting.** `close` after `ship` adds one; an audit-born item adds none. Test (`main.test.ts`): ship one ordinary item and one `000-audit-` item through the fake agent; `audit.json` shows 1.
6. **The audit step.** Test (`main.test.ts`, fake agent):
   - three ships, then a run with a fake report of two `must`, one `should`, one `nice` files exactly `000-audit-<sha7>-1` and `-2` with the exact text, in one commit, resets the counter, and the journal line names the rest;
   - below the threshold, no agent call;
   - seven `must` findings file five;
   - a finding whose title is an open queue item's title, or appears in a backlog line, is skipped;
   - the skill not installed: no agent call, counter unchanged;
   - the agent throws: counter reset, `pending` cleared, the run goes on to `pick`;
   - `zunft work <item>` at the threshold does not audit.
7. **Replay.** Test (`main.test.ts`): a crash after `pending.report` is saved files from it with no second `audit` call; a crash after the filing push files nothing twice; `ci`'s resume scan ignores `audit.json`.
8. **Version and README.**

## Review focus

- Can any path leave `pending` set forever, so every later run re-files or re-audits? Look at a push that keeps failing in `onMain`.
- Does the audit agent really get no write path? `builder: false` blocks Write and Edit, but Bash writes are a known gap (`schaumeister.ts` `shortcut:`); a stray file in the detached checkout must not reach `main`.
- Is the counter only touched on a landed ship, never on a stuck item, a requeue or a replayed `close`?
- Does the title-in-backlog duplicate check misfire on a short or common title, and skip a real finding?
