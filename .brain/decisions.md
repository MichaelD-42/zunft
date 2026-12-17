# Decisions

<!-- Append `## YYYY-MM-DD: choice`, then one paragraph of at most ~80 words: why, then `Lost:`. A decision that replaces another deletes it and says `Replaces: <old heading>`; git history keeps the old one. -->
## 2026-11-28: Ship the strategy as a plugin, not a per-repo AGENTS.md
A template AGENTS.md copied into each repo drifts, and changing the strategy means editing every copy. The plugin holds the convention; each repo holds only `.brain/` data. Lost: zero-install portability to non-Claude tools, recoverable with a one-line AGENTS.md pointer.

## 2026-12-05: The factory ships to trunk after its own review, with no pull requests
Reviews already run inside the loop (Pocock and the built-in `code-review`, ponytail last), the suite and the CI commands gate the push, and a red CI run becomes a defect item. A pull request would only add a wait for a human or a second agent. Lost: a merge button per change; the user steers through the queue instead.

## 2026-12-05: Queue items are one file each, built in a worktree each
A refined item needs room for its exit check and spec link, and one file per item lets parallel factory sessions later claim work without merge conflicts. A worktree per item keeps the main checkout free for a refine session, and lets a stuck item keep its branch for inspection. Lost: a one-line queue, and a little disk space and dependency install per item.

## 2026-12-05: The user's personal rule files stay out of the plugin
They encode one person's style and name other private projects, and Claude Code already loads `~/.claude/rules/`, so a plugin copy would cost context twice and drift. They live in a private settings repo. Only generic safe-shipping rules, such as committing by path and never skipping hooks, go into the factory skill. Lost: the user's full setup on other people's machines.

## 2026-12-12: Pocock's skills replace superpowers in refine and the factory
superpowers is disabled on the user's machine, so its references in refine, the factory builder and the session guide only reached their fallbacks. Refine sends UI questions to `prototype`, builders plan inline, and the guide still sends plans and specs to `.brain/plans/` and `.brain/specs/` by instruction, as before. Lost: superpowers' Visual Companion; re-enabling it brings it back.

## 2026-12-12: Factory progress shows in the brain plugin's own band, fed by a status file
The orchestrator writes a machine-local status file at each stage change and the band polls it, so any session in the repo sees the item, stage and round; git refs are the fallback. Ponytail's band belongs to another project and measures a task's cost, not a queue. Lost: a band without a protocol change; phase 1 reads git only.

## 2026-12-12: The run on the new factory version is the next factory loop, and Factory changes is its own CLAUDE.md section
The person ruled that "a loop run on the new version" means the next factory loop after the change ships, not a separate test run, and that the rule sits under its own `##` heading because it is a process rule, not a pointer to an agent skill. Lost: a dedicated trial run before the next loop picks up queued work.

## 2026-12-12: The report-contract test waits for the blueprint's worker frontmatter instead of marking today's SKILL.md
Item 001 stuck because SKILL.md's briefs mix indented prose with report lines, so a test cannot find them without a marker. The blueprint spec already moves report fields to `x-brain.report` frontmatter, so a marker added now would be thrown away; the test and the `ready` clause join the blueprint's first item, and the 001 branch is deleted. Lost: a contract guard on the factory until that item ships.

## 2026-12-12: Markdown files are the source of truth; any graph is derived
A graph such as Neo4j is built from the markdown and can be rebuilt from it at any time. Lost: no fact may live only in the graph, and every graph query needs a current rebuild.

## 2026-12-12: dotbrain builds its successors, then is decommissioned
dotbrain (brain and factory) plans and builds vogt, urbar/kanzlei and zunft; its factory moves into zunft and its project brain into urbar. It is scaffolding, not a product: it gets no new features beyond what building the successors needs. Lost: improvements to dotbrain that the successors don't need.

## 2026-12-12: zunft builds the blueprint factory beside dotbrain's prose factory, which stays the source until cutover
The person chose a parallel build over a cutover now, so a working factory exists throughout. zunft takes refine, the factory skill, `factory_runs.py`, `doctor` and `docs/factory-loop.md`, and builds blueprint steps 1 to 3 (default blueprint transcribing dotbrain's protocol at a pinned commit, `factory_check.py`, orchestrator driving it); steps 4 to 7 stay backlog. Lost: protocol changes made in dotbrain before cutover are ported by hand.

## 2026-12-12: zunft's plugin calls dotbrain's `brain` skill by name until urbar exists
The factory writes the journal, backlog and capabilities through `brain:brain` before every ship and note. Naming that skill is the whole C1 contract for now, recorded in zunft's plugin README; no adapter is built. Lost: zunft cannot run where dotbrain's plugin is not installed.

## 2026-12-12: Review sends only in-scope findings to the fix round, allows a second fix round on the fix's own lines, and resumes a stuck item at the fix check
First passes returned six to eight Important robustness findings beyond the item, and one new finding on a fix round's lines sent each item to stuck (zunft 001, vogt 002 and 003). Reviewers tag `fix` or `follow-up`, keep the skill's severity, and follow-ups become tickets after the ship. The design is written once in the blueprint spec and ported to dotbrain first; zunft's transcription waits for that port. Lost: review findings outside the item get fixed later, not now. Replaces: "zunft's blueprint transcribes dotbrain's protocol only after the second fix check and reviewer severity ship there"

## 2026-12-12: zunft owns the queue and reaches its source tracker only through the tracker mapping (W13)
zunft's setup names the source tracker (urbar's backlog or GitHub Issues) in `docs/agents/issue-tracker.md`; refine fetches, a stuck exit publishes and a ship closes only through that mapping, so zunft never names `backlog.md`. The queue stays local in `.brain/queue/`, because the factory needs the item on `main` with its own fields; each file links its source ticket in a `source:` line, and the ticket keeps the triage state. Lost: Jira and Linear sources until W04 settles connectors.

## 2026-12-12: The factory creates and closes GitHub issues unattended when GitHub is the source tracker
With a GitHub source, flaky reports publish through `gh issue create`, a stuck item is commented on its source issue and relabelled `needs-triage`, and a ship closes the source issue, all after the push and with no human in the loop, only on the repo being built. The factory already pushes to `main` unattended, so this is the same trust level. zunft ships only the GitHub mapping and reuses the brain's for the backlog. Lost: a human look before anything appears on the issue tracker.

## 2026-12-13: zunft's skills are `work`, `refine` and `setup`; roles, worker files and report fields keep their English names
The factory skill becomes `/zunft:work`, refine keeps its name, the planned setup skill is `/zunft:setup`; no alias stubs, since nothing outside zunft calls the old names, and a README table maps `/brain:*` and `/zunft:factory` to the new names. Theming stops at skill names because agents parse role names, report fields and OFS keys, where a second name costs clarity. Lost: German guild names (werkstatt, zuschnitt) and themed role names.

## 2026-12-13: The default blueprint's close stage is "Before the next iteration", and a `when` names a report field as `` `<field>:` ``
Item 004 describes SKILL.md as origin/main holds it, where 001's tracker close is not built, so `close` runs the closing report and ends the iteration; 001's close operations join it when 001 ships. Writing each field a transition reads as `` `<field>: ...` `` in backticks lets a test, and invariant 7 of `factory_check.py`, find field names in prose conditions. Lost: free wording of field names in transitions.

## 2026-12-13: In the default blueprint only `round` leads back to itself; fix-round and reviewer retries live in stage prompts
The user ruled on 004's fix check: `fix` sends `fix:`, then `round` until a report passes, and a reviewer reporting `findings: reviewer failed` once re-runs inside `review` or `fix-check`, that reviewer only. A self-edge on those stages re-entered the whole pass and made cycles with no `noProgressLimit` stage, which `factory_check.py`'s invariant 1 would flag. Lost: the blueprint graph showing those retries; the prompt carries them.

## 2026-12-13: `factory_check.py` takes the stuck stage to be a `note` stage, and a stage to push when its prompt says push
The invariants may read only `x-brain` keys, and in the default only stuck has `kind: note`, so "reaches stuck" and "leads to stuck" mean a `note` stage. No `x-brain` key says that a stage pushes, so the check reads the stage's own prompt. Lost: a stuck stage recognised by anything but its kind.

## 2026-12-13: Fix-check finding lines carry no repeat/new/outside marker; the orchestrator decides
002 stuck because marked lines escaped `factory_runs.py`'s severity count, and dotbrain 0.8.14 runs the same review without markers: the orchestrator already holds the earlier findings and the fix round's range, so it can tell a repeat or an out-of-range finding itself. Lost: a reviewer's own judgement of whether a finding repeats.

## 2026-12-13: Tracker operations are never retried; each checks the issue before it writes
001 stuck three times on retry logic that could repost comments and labels. A failed note ends the iteration, and close, comment and label swap each check the issue's state first, so a rerun is harmless. Lost: automatic recovery from a failed tracker write; a person reruns it.

## 2026-12-13: The blueprint's sync stage leads to close when origin/main has no tracker mapping
Item 006 has sync end the iteration without `docs/agents/issue-tracker.md`, so the default blueprint gives `sync` a second edge to `close` beside `ci`, as `pick` has for an empty queue; the blueprint then still describes SKILL.md. Lost: sync as a single-edge stage.

## 2026-12-13: A resumed item takes its baseline on origin/main; the second fix round has its own stages
A resumed builder takes its baseline on origin/main, reinstalling dependencies there, so `red-baseline` always means main is red and a red kept branch still reaches its fix round with the ruling; a baseline on the kept branch made resume unreachable for items stuck on `needs-approval` or no progress. Replaces the first ruling, a resumed red baseline to stuck. The second fix round has its own `fix-2` and `fix-check-2` stages, so `factory_check.py` sees its build loop. Lost: a baseline of the kept branch itself.

## 2026-12-13: The orchestrator resolves a stuck item itself and tells the user afterwards
The user ruled that the loop must keep running: when an item goes to stuck, the orchestrator decides how to resolve it (a ruling on the findings and a requeue; see the next entry for its limits) instead of waiting for the user, records the decision here or in the item and the journal, and reports it in its next message. The safety limits stay: no weakened check, no force push, no destructive git. Lost: the user's ruling before each unstick.

## 2026-12-13: The orchestrator rules once per item, only on review findings or no progress, and a builder applies the ruling
A ruling made from the reports, applied through the resume path, keeps the orchestrator out of diffs. A cap of one stops 007-style repeat stucks. No progress is requeued without `resume:`, so the whole change still gets a first-pass review. `needs-approval`, environment failures and a second stuck stay with the user, and a ruling never changes `done when`, tests, Tunable ranges or the spec. Replaces: the hand-fix option of the entry above. Lost: the hand fix that finished 007.

## 2026-12-13: A round makes progress only when `suite:` passes more tests
`cause:` is one line of free text whose wording changes every round, so "the cause changed" held almost always and the no-progress limit never stopped a round loop. A rising passed count is a number the orchestrator compares without judgement. Lost: a round that moves a failure to a new cause without passing another test now counts as no progress.

## 2026-12-13: A principle alone does not make a finding on a Markdown file `fix`
Items 004 to 010 changed the factory's own prose, and each first pass drew Important findings against broad principles, which sent them through fix rounds and into stuck. On a `.md` file only the item's done-when, its spec, a recorded decision or a rubric makes a finding `fix`; the rest are follow-ups. Code keeps the principle clause. Lost: a prose change held to the principles before it ships.

## 2026-12-13: urbar pilots `/zunft:work`, and `brain:factory` stops by hand one repo at a time
zunft's protocol has never run, so one watched repo takes the first loop, and the others keep dotbrain's loop until an item ships there. dotbrain stays installed, because zunft calls `brain:brain`. Two loops on one queue would take the same item, so the user ends `/loop /brain:factory` in a repo before starting `/loop /zunft:work` there; dotbrain itself is not changed. Lost: one cutover date for every repo.

## 2026-12-13: Refine writes the plan itself, from superpowers' and ponytail's sections, attended
A plan approved with the spec is part of the approved design, and superpowers is disabled while most of `writing-plans` covers execution modes zunft does not use, so refine holds the plan's sections in its own words. Pocock's planning skills cannot be invoked by a model. Lost: upstream improvements to `writing-plans`. Replaces: the written-plans part of "Pocock's skills replace superpowers in refine and the factory". See `.brain/specs/2026-12-13-refine-plans-design.md`.

## 2026-12-13: Pocock and ponytail stay plugins, pinned by the versions the factory last ran on
Their skills are part of the factory's protocol, so an upstream release is an unreviewed protocol change; copying them in would stop the loop improving as they do and make the reviewers zunft's own. `doctor.py` names the tested versions, and sync reports a changed one each iteration without stopping. Lost: a guarantee; doctor only reports. See `.brain/specs/2026-12-13-dependency-pinning-design.md`.

## 2026-12-13: Factory review is Pocock and the built-in `code-review`, and a fix check reruns only the reviewers with `fix` findings
Across 112 runs in four repos, ponytail-review reported 2 blocking spots the other two missed, at 7.2M tokens; Pocock and the built-in reported 44 and 46 of their own. The builder still invokes `ponytail:ponytail`. A fix check still reviews only the fix, because a fresh full pass found new issues every time. Lost: ponytail-review's rare lone catches and its Minor simplification findings. Replaces: "Factory review is Pocock, the built-in `code-review` and ponytail, and the second pass checks only the fixes". See `.brain/specs/2026-12-13-two-reviewers-design.md`.

## 2026-12-14: The factory's loop is a Node program on the Agent SDK; agents only build, review and judge
Published factories keep order, gates, caps and the push in code, and our prose loop kept getting stuck on rules the orchestrator dropped. The program owns routing, git, CI and push, tested with a fake agent; each agent step is a full Claude Code session. See `.brain/specs/2026-12-14-node-factory-design.md`. Lost: a loop the model can improvise in, watching it in the TUI, OFS compatibility and per-repo overlays. Replaces: "The factory is skills run by /loop inside the brain plugin, not a workflow script or headless runner"; "The factory session orchestrates; one resumed builder subagent per item does the work"; "The factory is defined as an Open Factory Spec v0.1 blueprint, with our fields under x-brain"; "A repo's factory is an overlay on the plugin's default, with build, review, ship and stuck protected"

## 2026-12-14: zunft is Node and TypeScript only, mutation-tested with Stryker
The Agent SDK exists for TypeScript and Python, and TypeScript's types carry the domain model; one toolchain beats two. Node ≥ 22.18 runs `.ts` directly, so there is no build step. Python scripts and tests go at cutover. Rust was ruled out: no SDK. Lost: the stdlib-only toolchain and cosmic-ray's mutation baseline. Replaces: "zunft stays Python, extracted from dotbrain"; "Mutation-test the scripts with cosmic-ray, not mutmut"

## 2026-12-14: The Schaumeister supervises every agent run: checks on each tool call, one Beschau per round
Agents game visible checks and drift past their scope, and a reviewer prompt alone catches little. Deterministic checks deny forbidden actions and record soft drift; the Beschau reads each green round before review; the Schaumeister also gives the one ruling on a stuck item. Lost: the cost of a Beschau call per round.

## 2026-12-14: Users bring their own API key or subscription, and no credential is ever committed
The SDK uses whatever auth the environment holds; the README documents the API key, since Anthropic's terms bar products from offering claude.ai login. `config.json` has no auth field, and every commit is scanned for tokens with no override. Lost: nothing.

## 2026-12-14: In the Node factory's routing, a round that does not count makes no progress, and a retry stays in its own step
A pass that does not count (red CI now, the program's own checks in item 2) still adds to the no-progress count. Otherwise a builder that never counts loops forever. A Beschau veto after a fix round sends that same fix round back, not a plain round, so its fix check keeps the round's lines. A reviewer that fails once reruns its review or fix check; the second failure goes to stuck. Lost: a counted-rounds-only reading of the decision on progress.

## 2026-12-14: The Node factory ships each item as one commit, follow-ups included, and reads its config at sync
Follow-up findings become backlog lines inside the ship commit, so a shipped item is one commit on main. `main()` reads `.zunft/config.json` from origin/main at sync, not from a parameter, so a missing or invalid config closes the run instead of falling back to defaults. Item worktrees live under the excluded `.zunft/state/worktrees/`. Lost: a separate note commit for follow-ups, and `main({config})` from the plan.

## 2026-12-14: The Node factory's step carries what the next step reads, and every step replays after a crash
A fix round, its Beschau and its fix check carry `from`, the head the round started at; stuck carries why; close carries the step it came from. State has no `notedHead` and history no `stuck`, so no step reads a value that might be missing. The ship squashes on a detached HEAD, so a crash or a failure never moves the builder's branch. A ruling's requeue is saved in state before its push and replayed after a crash; a stuck item whose queue file is gone from main gets no second note. A run asked for one item finishes an item left in state first. Lost: `notedHead` in the plan's state.

## 2026-12-15: Each report schema holds the report under `report`, and the program checks it against the same schema
Claude Code sends `outputFormat` as a tool's input schema, whose top level may not be a union, and four report kinds are unions. One schema per kind wraps the variants in `report`; `parseReport` validates `structured_output` against that schema, so the model and the program read one contract. Lost: a flat report object.

## 2026-12-15: Agent calls carry the config and a watch; the Schaumeister's records, Skill log and denials are per round
The SDK's hooks write into a watch that main saves to state at once, so a crash keeps the builder's session id and the round's denials. A new round starts them empty, the Beschau reads that round's records, and a round the program does not count tells the next round why. Lost: records across a whole item.

## 2026-12-15: The GitHub tracker keeps queue files, and an item without a source issue gets a new issue for its stuck note
Queue files stay the ready list, so both trackers share `listReady`. A defect becomes an issue and a queue file whose `source:` names it; a stuck item with no `source:` issue gets one labelled `needs-triage`. Every write first checks the issue list or the issue. Lost: GitHub labels as the ready list.

## 2026-12-17: The Node factory audits the repo every N ships and queues Must-fix findings as `000-audit-` defects
A whole-repo ponytail-audit found seven real issues on 2026-12-13 where per-diff ponytail-review found 2 in 112 runs, so the audit runs on a cadence, not per item, and what must be fixed jumps the queue. Each audit item must first fail a reproducing test, so the defect loop replaces refine as its gate. Lost: the refine gate for those items, and a batch's flow every N ships. See `.brain/specs/2026-12-17-audit-step-design.md`.

## 2026-12-17: The Node factory's roles run as agents defined in code, not as seed prompts to a generic session
Each step's session runs as `builder`, `reviewer`, `beschau` or `schaumeister`, defined in `plugins/zunft/src/agents.ts` and passed with every `query()`. The role's fixed text, tools and model then belong to the role, not to each call. Defining them in code means they don't depend on which plugins the target repo enables, and a unit test can check them. Lost: Claude Code's default system prompt in factory sessions; the role prompts carry its guidance. See `.brain/specs/2026-12-17-agent-definitions-design.md`.
