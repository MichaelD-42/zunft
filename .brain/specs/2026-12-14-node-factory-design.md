# The factory becomes a Node program; the Schaumeister supervises its agents

On 2026-12-14 the user asked for two things: keep instructions to a minimum, so that every mistake or behaviour we want is a lint or a test, and take the loop out of prose. Today the loop is `factory/factory.yaml` (an OFS v0.1 blueprint), 14 `factory/stages/*.md` files and the Iteration section of `skills/work/SKILL.md`, all read and carried out by an orchestrator session under `/loop`. The research behind this spec is `.brain/specs/2026-12-14-factory-loop-research.md`.

What the research found:

- Every published factory (Stripe, Spotify, OpenAI, Anthropic's long-running harness) puts sequencing, gates, round caps and the push in code, and gives the model only bounded steps.
- Rule-following drops as rules pile up, mostly by silent omission.
- Rules with no exceptions belong in hooks, schemas and tests.

Our journal shows the same failure modes MAST counts most: stuck fix checks, departures from the protocol, and not knowing when to stop.

## Design

**Orchestrator.**
- A Node program in TypeScript, using `@anthropic-ai/claude-agent-sdk`.
- Requirements: Node ≥ 22.18, so `.ts` runs directly with types stripped; there is no build step, and `tsc --noEmit` runs in the tests.
- It owns pick, sync, CI check, recovery, routing, counters, worktrees, the CI commands, commit and push.
- Its entry is `main(agent, …)`, so the tests run the whole loop with a fake agent.
- It replaces `factory.yaml`, the stage files, the worker files, `factory_check.py` and the Iteration section of `SKILL.md`.

**Agents.**
- Each agent step is a full Claude Code session through the SDK: settings, CLAUDE.md, skills and plugins all load.
- Tools are cut per call with `disallowedTools`; a reviewer gets no write tools.
- Each call starts with `cwd` set to the item's worktree.
- Each report is validated against a JSON Schema (`outputFormat`).
- The builder keeps its context across baseline, rounds and fix rounds through `resume: <sessionId>`.
- The builder's report shrinks to `status` (`pass | fail | needs-approval`) and `cause`.
- Reviewers report findings: severity, `fix` or `follow-up`, file, line, summary. Their prompts keep the severity mapping and the fix/follow-up rule, because both are judgment.

**The Schaumeister** is the task master. It watches every agent run from outside, and is the only role that makes a judgment about the work's scope.

- *Deterministic checks*: a PreToolUse callback on every tool call.
  - Denied with a reason:
    - a write outside the item's worktree;
    - `git push`, `git reset --hard` or `git rebase`;
    - an edit to the CI or lint config.
  - Recorded but allowed:
    - an edit to an existing test file;
    - a write to a file the plan does not list in "every place the change must reach".
  - Three denials in one round end the round as `fail`.
- *Beschau*: once per round, after the suite is green and before review, a model call reads the round's diff, the item and the records, and answers within scope or not, with a reason.
  - The first veto sends the builder one more round with the reason.
  - A second veto sends the item to stuck.
  - The Beschau's model is set in the config.
- *Ruling*: the one ruling on a stuck item, under today's limits (decision 2026-12-13: it rules once per item, only on review findings or no progress).
- *Journal prose*: where a journal line needs a reason (stuck, veto, ruling), the Schaumeister's own verdict text fills it.

**The program's own checks** replace the report lines a builder now writes about itself.

- A PostToolUse callback logs every Skill call. A round counts only if the log shows a test-first skill (feature) or a debugging skill (defect).
- Tests come first, in a commit that touches only test files. The program runs the new tests on that commit and requires them to fail.
- The program runs the mutation command from the config, and a surviving mutant fails the round.
- Before every commit it scans the staged diff for `sk-ant-`, `CLAUDE_CODE_OAUTH_TOKEN=` and `ANTHROPIC_API_KEY=`. A match refuses the commit, with no override, and sends the item to stuck.

**Routing.**
- A pure function decides the next step from the current step, the report and the item's history.
- Each `to:` edge of today's `factory.yaml` becomes a test case, as do the dead ends listed in the backlog.
- Caps (config defaults):
  - 3 rounds in a row that pass no more tests → stuck;
  - at most 2 fix rounds;
  - a reviewer that fails twice → stuck;
  - 3 denials in a round → `fail`;
  - 2 Beschau vetoes → stuck.
- Fix checks keep today's rules: they review only the fix round's lines, and a repeated finding, or a finding outside those lines, sends the item to stuck. `fix_lines` is ported to the program.

**Tracker interface.**
- Five operations: `listReady`, `markShipped`, `markStuck`, `fileFollowUp`, `fileDefect`.
- Two implementations: the backlog and GitHub Issues through `gh`. They pass one shared test suite, and the config names which one is used.
- Queue files stay in `.brain/queue/`. The program parses each one when it reads it; a malformed file goes to stuck, with the parse error as the reason.
- Journal lines come from code templates, for example `<name> shipped at <sha>: <title>` and `<name> stuck at <step>: <reason>`.
- `docs/agents/issue-tracker.md` remains only for `/zunft:refine`.

**`.zunft/`.**
- `config.json` is committed and checked against a schema. It holds:
  - the parallel limit (1 in the MVP);
  - the reviewers;
  - the Beschau's model;
  - the caps;
  - the CI and mutation commands;
  - the usage threshold (default 0.8).

  The schema rejects any auth field.
- `state/` is ignored through `.git/info/exclude`, the line `doctor` writes. It holds:
  - `<name>.json` per item: step, counters, the builder's session id, the noted head, findings, the Schaumeister's records;
  - `log/<name>/<step>-<n>.jsonl`, each agent's message stream;
  - the lock file;
  - the last `rate_limit_event`.
- The program writes state after every step and resumes from it after a crash. The state's shape is a schema with a test, so the status page can read it.

**Entry points.**
- `zunft work <item>` builds one queue item.
- `zunft work --auto` works the queue from the lowest name up, and exits with `queue empty` when it is empty. Running it again is left to cron, `/loop` or a shell loop.
- `/zunft:work` becomes a five-line skill that runs one of the two and relays the summary.
- A second run refuses while the lock is held.
- The `resume:` line of a queue file still works.

**Usage and auth.**
- After each agent call the program stores the latest `rate_limit_event`.
- Before a new item or round it reads that record. If utilization in the window is at or above the threshold and the window has not reset, it exits with `paused: usage <window> at <n>%, resets <time>`.
- A rate-limit error saves state and exits the same way, with a distinct exit code. It never counts as a failed round.
- Auth is whatever the environment holds: `ANTHROPIC_API_KEY`, or the local Claude Code login. Users bring their own key or subscription; the README documents the key, and `doctor` prints which source is in use.

**Principle.** "Enforce, don't instruct" joins `.brain/principles.md` and applies to every skill this repo ships. A behaviour we want is a schema, a tool restriction, a hook, a lint or a test, and prose is only for judgment. Prose that remains (refine, the reviewer's severity and tag rules, the Schaumeister's Beschau and ruling prompts) is checked by behavioural evals in `.brain/evals/`, not by substring tests.

## Sequence

The current `/zunft:work` builds items 1 and 2 and the status page, which were refined together on 2026-12-14 so the loop could run them overnight, and stays installed until item 4. None of the three changes the running factory's steps, so none bumps the plugin version; the cutover does.

1. **Core:**
   - Node and TypeScript scaffolding;
   - the queue parser;
   - the config and state schemas;
   - routing and counters;
   - the tracker interface with the backlog implementation;
   - `fix_lines` ported;
   - `main(agent)` driven by a fake agent through every edge;
   - Stryker set up.

   No SDK yet.
2. **Agents:**
   - the SDK adapter;
   - the Schaumeister's checks, Beschau and ruling;
   - the program's own checks;
   - the GitHub Issues tracker;
   - the usage check;
   - the CLI. There is no launcher skill until cutover.
3. **Live run:** `zunft work <item>` ships one real queue item in this repo end to end, attended. This item also confirms subscription login and plugin loading.
4. **Cutover:**
   - delete `factory.yaml`, `stages/`, `workers/`, `factory_check.py`, `doctor.py` and the Python tests (after porting `doctor` and `factory_runs`);
   - `/zunft:work` becomes the launcher;
   - delete the decisions and backlog lines that only concern the blueprint;
   - update the glossary (Orchestrator, Blueprint, Note procedure, Worker);
   - bump the plugin version.

Status page, after item 2 and before item 3: `zunft serve`, read-only, built from `.zunft/state/`, the backlog, the queue and the journal.

After cutover, as a separate item:

- **Parallel runs.**
  - Up to N items at once, each in its own worktree.
  - `after: <item>` in a queue file holds that item until the named item has shipped.
  - At ship time the program rebases and reruns CI. A conflict or red CI gives the builder one round, then stuck.
  - An open `000-` item stops new picks.

## Not in scope

- Rust.
- OFS and per-repo overlays: a repo customizes through `config.json`.
- Publishing to npm.
- The SDK's experimental usage API.
- Claude Code's Workflow tool.
- Guild names for anything but the Schaumeister and its Beschau.

Lost:

- running inside one Claude Code session that the user can watch in the TUI;
- an orchestrator that can improvise when an item does not fit the loop;
- OFS compatibility;
- the stdlib-only Python toolchain.
