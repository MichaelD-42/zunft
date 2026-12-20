# Decisions

<!-- Append `## YYYY-MM-DD: choice`, then one paragraph of at most ~80 words: why, then `Lost:`. A decision that replaces another deletes it and says `Replaces: <old heading>`; git history keeps the old one. -->
## 2026-11-28: Ship the strategy as a plugin, not a per-repo AGENTS.md
A template AGENTS.md copied into each repo drifts, and changing the strategy means editing every copy. The plugin holds the convention; each repo holds only `.brain/` data. Lost: zero-install portability to non-Claude tools, recoverable with a one-line AGENTS.md pointer.

## 2026-12-05: Queue items are one file each, built in a worktree each
A refined item needs room for its exit check and spec link, and one file per item lets parallel factory sessions later claim work without merge conflicts. A worktree per item keeps the main checkout free for a refine session, and lets a stuck item keep its branch for inspection. Lost: a one-line queue, and a little disk space and dependency install per item.

## 2026-12-05: The user's personal rule files stay out of the plugin
They encode one person's style and name other private projects, and Claude Code already loads `~/.claude/rules/`, so a plugin copy would cost context twice and drift. They live in a private settings repo. Lost: the user's full setup on other people's machines.

## 2026-12-12: Pocock's skills replace superpowers in refine and the factory
superpowers is disabled on the user's machine, so its references in refine, the factory builder and the session guide only reached their fallbacks. Refine sends UI questions to `prototype`, builders plan inline, and the guide still sends plans and specs to `.brain/plans/` and `.brain/specs/` by instruction, as before. Lost: superpowers' Visual Companion; re-enabling it brings it back.

## 2026-12-12: The run on the new factory version is the next factory loop, and Factory changes is its own CLAUDE.md section
The person ruled that "a loop run on the new version" means the next factory loop after the change ships, not a separate test run, and that the rule sits under its own `##` heading because it is a process rule, not a pointer to an agent skill. Lost: a dedicated trial run before the next loop picks up queued work.

## 2026-12-12: Markdown files are the source of truth; any graph is derived
A graph such as Neo4j is built from the markdown and can be rebuilt from it at any time. Lost: no fact may live only in the graph, and every graph query needs a current rebuild.

## 2026-12-12: dotbrain builds its successors, then is decommissioned
dotbrain (brain and factory) plans and builds vogt, urbar/kanzlei and zunft; its factory moves into zunft and its project brain into urbar. It is scaffolding, not a product: it gets no new features beyond what building the successors needs. Lost: improvements to dotbrain that the successors don't need.

## 2026-12-12: The factory creates and closes GitHub issues unattended when GitHub is the source tracker
With a GitHub source, each old bug and each item's cosmetic remarks become an issue through `gh issue create`, a stuck item is commented on its source issue and relabelled `needs-triage`, and a ship closes the source issue, all with no human in the loop, only on the repo being built. The factory already pushes to `main` unattended, so this is the same trust level. Lost: a human look before anything appears on the issue tracker.

## 2026-12-13: zunft's skills are `work`, `refine` and `setup`; roles and report fields keep their English names
The factory skill becomes `/zunft:work`, refine keeps its name, the planned setup skill is `/zunft:setup`; no alias stubs, since nothing outside zunft calls the old names, and a README table maps `/brain:*` and `/zunft:factory` to the new names. Theming stops at skill names because agents parse role names, report fields and OFS keys, where a second name costs clarity. Lost: German guild names (werkstatt, zuschnitt) and themed role names.

## 2026-12-13: Tracker operations are never retried; each checks the issue before it writes
001 stuck three times on retry logic that could repost comments and labels. A failed note ends the iteration, and close, comment and label swap each check the issue's state first, so a rerun is harmless. Lost: automatic recovery from a failed tracker write; a person reruns it.

## 2026-12-13: Refine writes the plan itself, from superpowers' and ponytail's sections, attended
A plan approved with the spec is part of the approved design, and superpowers is disabled while most of `writing-plans` covers execution modes zunft does not use, so refine holds the plan's sections in its own words. Pocock's planning skills cannot be invoked by a model. Lost: upstream improvements to `writing-plans`. Replaces: the written-plans part of "Pocock's skills replace superpowers in refine and the factory". See `.brain/specs/2026-12-13-refine-plans-design.md`.

## 2026-12-13: Pocock and ponytail stay plugins, pinned by the versions the factory last ran on
Their skills are part of the factory's protocol, so an upstream release is an unreviewed protocol change; copying them in would stop the loop improving as they do and make the reviewers zunft's own. `doctor.ts` names the tested versions, and `work --auto` reports a changed one at start without stopping. Lost: a guarantee; doctor only reports. See `.brain/specs/2026-12-13-dependency-pinning-design.md`.

## 2026-12-13: Factory review is Pocock and the built-in `code-review`
Across 112 runs in four repos, ponytail-review reported 2 blocking spots the other two missed, at 7.2M tokens; Pocock and the built-in reported 44 and 46 of their own. Lost: ponytail-review's rare lone catches and its Minor simplification findings. Replaces: "Factory review is Pocock, the built-in `code-review` and ponytail, and the second pass checks only the fixes". See `.brain/specs/2026-12-13-two-reviewers-design.md`.

## 2026-12-14: The factory's loop is a Node program on the Agent SDK; agents only build, review and judge
Published factories keep order, gates, caps and the push in code, and our prose loop kept getting stuck on rules the orchestrator dropped. The program owns routing, git, CI and push, tested with a fake agent; each agent step is a full Claude Code session. See `.brain/specs/2026-12-14-node-factory-design.md`. Lost: a loop the model can improvise in, watching it in the TUI, OFS compatibility and per-repo overlays. Replaces: "The factory is skills run by /loop inside the brain plugin, not a workflow script or headless runner"; "The factory session orchestrates; one resumed builder subagent per item does the work"; "The factory is defined as an Open Factory Spec v0.1 blueprint, with our fields under x-brain"; "A repo's factory is an overlay on the plugin's default, with build, review, ship and stuck protected"

## 2026-12-14: zunft is Node and TypeScript only, mutation-tested with Stryker
The Agent SDK exists for TypeScript and Python, and TypeScript's types carry the domain model; one toolchain beats two. Node ≥ 22.18 runs `.ts` directly, so there is no build step. Python scripts and tests go at cutover. Rust was ruled out: no SDK. Lost: the stdlib-only toolchain and cosmic-ray's mutation baseline. Replaces: "zunft stays Python, extracted from dotbrain"; "Mutation-test the scripts with cosmic-ray, not mutmut"

## 2026-12-14: Users bring their own API key or subscription, and no credential is ever committed
The SDK uses whatever auth the environment holds; the README documents the API key, since Anthropic's terms bar products from offering claude.ai login. `config.json` has no auth field, and every commit is scanned for tokens with no override. Lost: nothing.

## 2026-12-14: The Node factory ships each item as one commit, its tickets included, and reads its config at sync
Old bugs and cosmetic remarks become backlog lines inside the ship commit, so a shipped item is one commit on main. `main()` reads `.zunft/config.json` from origin/main at sync, not from a parameter, so a missing or invalid config closes the run instead of falling back to defaults. Item worktrees live under the excluded `.zunft/state/worktrees/`. Lost: a separate note commit for them, and `main({config})` from the plan.

## 2026-12-14: The Node factory's step carries what the next step reads, and every step replays after a crash
A build carries why the last one did not count; stuck carries why it is stuck. State has no `notedHead` and history no `stuck`, so no step reads a value that might be missing. Ship carries the commit the reviewers read and squashes that one, so nothing unreviewed reaches main. It works on a detached HEAD, so a crash or a failure never moves the builder's branch. A stuck item whose queue file is gone from main gets no second note. A run asked for one item finishes an item left in state first. Lost: `notedHead` in the plan's state.

## 2026-12-15: Each report schema holds the report under `report`, and the program checks it against the same schema
Claude Code sends `outputFormat` as a tool's input schema, whose top level may not be a union, and a report kind can be one. One schema per kind wraps the variants in `report`; `parseReport` validates `structured_output` against that schema, so the model and the program read one contract. Lost: a flat report object.

## 2026-12-15: The GitHub tracker keeps queue files, and an item without a source issue gets a new issue for its stuck note
Queue files stay the ready list, so both trackers share `listReady`. A stuck item with no `source:` issue gets one labelled `needs-triage`. Every write first checks the issue list or the issue. Lost: GitHub labels as the ready list.

## 2026-12-17: The Node factory audits the repo every N ships and queues Must-fix findings as `000-audit-` defects
A whole-repo ponytail-audit found seven real issues on 2026-12-13 where per-diff ponytail-review found 2 in 112 runs, so the audit runs on a cadence, not per item, and what must be fixed jumps the queue. Each audit item must first fail a reproducing test, so the defect loop replaces refine as its gate. Lost: the refine gate for those items, and a batch's flow every N ships. See `.brain/specs/2026-12-17-audit-step-design.md`. Not built yet, see the backlog.

## 2026-12-17: The Node factory's roles run as agents defined in code, not as seed prompts to a generic session
Each step's session runs as `builder` or `reviewer`, defined in `plugins/zunft/src/agents.ts` and passed with every `query()`. The role's fixed text, tools and model then belong to the role, not to each call. Defining them in code means they don't depend on which plugins the target repo enables, and a unit test can check them. Not built yet, see the backlog and `.brain/specs/2026-12-17-agent-definitions-design.md`. Lost: nothing known; Claude Code's default system prompt, named here at first, was never sent by the SDK, and 0.6.0 asks for it.

## 2026-12-17: The Node program is zunft's only factory; the blueprint and Python are gone
`/zunft:work` starts the Node program, which loops itself, and `zunft doctor` is ported to TypeScript, so a second factory and a second toolchain only cost upkeep and invite the two to drift. `factory_runs.py` is dropped: the program sees every SDK result itself. See `.brain/specs/2026-12-17-node-factory-cutover-design.md`. Replaces: "zunft builds the blueprint factory beside dotbrain's prose factory, which stays the source until cutover". Lost: `factory_runs.py`'s transcript summary until the program logs tokens per role; the pytest checks on setup and refine wording; Python as a second toolchain for `.brain/scripts`.

## 2026-12-18: The factory's loop is four steps, with one cap on builds
The loop had grown to 13 steps, 33 transitions and seven tunables, each added to fix a pilot failure. After 014 and 015 went stuck, the user chose a minimal one: build, review, ship, stuck. `maxRounds` (4) counts every build and replaces the no-progress rule and the fix-round limits; a person settles a stuck item. See `.brain/specs/2026-12-18-simple-loop-design.md`. Lost: the loop unsticking an item itself, and the fix check, which read only the fix because a fresh full pass found new issues every time. Replaces: "The Schaumeister resolves a stuck item itself and tells the user afterwards"; "The Schaumeister rules once per item, only on review findings or no progress, and a builder applies the ruling"; "A round makes progress only when `suite:` passes more tests"; "In the Node factory's routing, a round that does not count makes no progress, and a retry stays in its own step"; the fix-round and resume parts of "Review sends only in-scope findings to the fix round, allows a second fix round on the fix's own lines, and resumes a stuck item at the fix check"; the fix-check part of "Factory review is Pocock and the built-in `code-review`, and a fix check reruns only the reviewers with `fix` findings"; the Beschau, fix-check, close and requeue parts of "The Node factory's step carries what the next step reads, and every step replays after a crash"

## 2026-12-18: The repo's `ci` commands are the only gate on a build
The user wanted few moving parts, so the Beschau and the program's own skill, tests-first and mutation checks are gone. Test-first stays an instruction in the build prompt, which the reviewers judge, and a repo that wants mutation testing puts its command in `ci`. A build that leaves work uncommitted is rejected before `ci` runs, since the reviewers would not see it. A red baseline stops the run instead of filing a defect. Lost: a scope check on every green build, and a red suite or CI run that queues its own repair. Replaces: the Beschau part of "The Schaumeister supervises every agent run: checks on each tool call, one Beschau per round"; the red-CI part of "The factory ships to trunk after its own review, with no pull requests"; the defect part of "The GitHub tracker keeps queue files, and an item without a source issue gets a new issue for its stuck note"; the Beschau and Schaumeister roles of "The Node factory's roles run as agents defined in code, not as seed prompts to a generic session"

## 2026-12-18: Every agent session runs under a deny list that refuses a call and records nothing
Agents drift past their scope, and a reviewer prompt alone catches little. The program refuses file writes outside the worktree or on `protectedPaths`, and `git push`, `rebase` and `reset --hard` through Bash or another tool that takes a command; a refused call is not counted. Lost: the record of softer drift, such as test edits and unplanned paths. Replaces: the tool-call part of "The Schaumeister supervises every agent run: checks on each tool call, one Beschau per round"; "Agent calls carry the config and a watch; the Schaumeister's records, Skill log and denials are per round"; the factory-skill part of "The user's personal rule files stay out of the plugin"

## 2026-12-18: zunft owns the backlog, the queue and the tracker mapping; `brain:brain` covers only decisions, glossary and journal
brain 0.9.0 is one skill, with no setup, factory or hooks, so `/zunft:setup` writes the mapping for either tracker and creates the backlog and the queue. The queue stays in `.brain/queue/`, because the factory needs the item on `main` with its own fields; its `source:` line links the ticket, which keeps the triage state. Lost: Jira and Linear sources until W04 settles connectors. Replaces: "zunft's plugin calls dotbrain's `brain` skill by name until urbar exists"; "zunft owns the queue and reaches its source tracker only through the tracker mapping (W13)"; "urbar pilots `/zunft:work`, and `brain:factory` stops by hand one repo at a time"; "Factory progress shows in the brain plugin's own band, fed by a status file"; the flaky-report and mapping parts of "The factory creates and closes GitHub issues unattended when GitHub is the source tracker"

## 2026-12-18: `.brain/capabilities.md` is gone
The brain 0.9 format no longer has the file, and its setup offers to delete it. The ship commit and its journal entry record what shipped. Lost: one list of what the project can do.

## 2026-12-19: zunft runs mutation testing before each release, not in the factory's `ci`
A full `npm run mutate` took 47 minutes on the user's machine on 2026-12-18, at concurrency 8, and the loop runs `ci` at least three times per item: before the first build, after every passing build and at ship. That is about 2 hours 20 minutes per item. The threshold of 100 stays. Lost: a weak test can reach main and shows up only at the next release run.

## 2026-12-19: The builder's fixed rules are appended to its system prompt, and the reviewers hold it to the same bar
The build prompt never named the skills, so the builder loaded `tdd` in three of eight sessions, and a first message does not survive compaction. Reviewers and builder share one bar, or reviewers send back what the builder may leave out. No hook: it would reach every session of the user. See `.brain/specs/2026-12-19-builder-rules-design.md`. Lost: proof that a skill was loaded; only the release run shows it.

## 2026-12-19: On a Markdown file, a document the change makes wrong is a `fix`; a principle alone still is not
Items 004 to 010 went through fix rounds and into stuck on principle findings about prose, so principles count for code only, and wording and style are `cosmetic`. But a document the change makes wrong misleads the next reader, so the same item corrects it. Lost: a prose change held to the principles before it ships. Replaces: "A principle alone does not make a finding on a Markdown file `fix`"

## 2026-12-19: The builder cleans up only the functions an item has to change
A boy scout rule without a limit grows small items into clean-ups that are harder to review and can break something unrelated. So it covers only functions the item changes anyway, where existing tests cover them and neither behaviour, interface nor structure changes, in a commit of its own. See `.brain/specs/2026-12-19-builder-rules-design.md`. Lost: code nobody has to change stays as it is, unless a ticket names it.

## 2026-12-19: Refine prefers vertical slices for new code, and plans tasks as thin working pieces
Changes stay isolated, and an MVP and its feedback come sooner. One small benchmark (Milan Jovanović, 2026-12-12: Claude Code, two versions of a small app, 50 runs) had agents read 44% fewer files at 10% less cost; every run passed in both. Another clear structure or a recorded decision in the repo wins. The user approves the structure with the spec and plan, so the builder gets no architecture rule. See `.brain/specs/2026-12-19-vertical-slices-design.md` and <https://milanjovanovic.tech/blog/vertical-slices-vs-layered-architecture-ai-agents>. Lost: one shared place for similar code that may change for different reasons.

## 2026-12-19: The weekly usage window pauses the factory too, at the same `usageThreshold`
The user chose this over judging only the window a usage event names, which let a nearly used week go unseen. One threshold judges every window Claude reports, and the pause lasts until the latest reset of those past it. Lost: the factory can stand still for days at 80% of the week.

## 2026-12-19: Reviewers tag a finding `fix`, `old-bug` or `cosmetic`, without a severity
A bug the change brought could ship when it broke nothing the item said, and 16 such lines had piled up in the backlog. The user wants fixes close to detection and only cosmetics filed. So every bug of the change goes back, and an old one too when it is in a function the item changes. The grades then decide nothing. See `.brain/specs/2026-12-19-review-tags-design.md`. Lost: robustness findings no longer wait, so more builds count against the cap of four. Replaces: "Review sends only in-scope findings back to the builder"; the Minor part of "The builder's fixed rules are appended to its system prompt, and the reviewers hold it to the same bar"

## 2026-12-19: The factory pushes to main by default, and opens pull requests where a repo is set to
Reviews and CI already gate the push, so a pull request only adds a wait, but some repos require one. There GitHub Issues holds the queue, since main refuses the factory's notes too. The factory goes on to the next item and never merges. Changes requested by people with write access go back to build; a closed one is dropped. Planned after acceptance cases (0.9.0). Lost: one way to ship. Replaces: "The factory ships to trunk after its own review, with no pull requests"

## 2026-12-20: An item gets one full review, then only its fixes are checked
In the benchmark the first review corrected 37 values and six more rounds changed no figure, while reviews cost more than building. Now at most two fix checks follow, and in them only a reproduced serious finding blocks; the rest is filed. See `.brain/specs/2026-12-20-bounded-review-design.md`. Lost: display bugs a later full review would have found. Replaces: the repeated full review of "The factory's loop is four steps, with one cap on builds"; the "only cosmetics filed" part of "Reviewers tag a finding `fix`, `old-bug` or `cosmetic`, without a severity"

## 2026-12-20: Refine has a fresh agent roast the spec and plan and write acceptance cases, and the loop runs them
The plan of the benchmark item named the case it later got wrong, but only as a sentence for reviewers. So one fresh agent in refine attacks the spec and plan once and then writes cases, without asking the user; the builder sees them, and a session beside the reviewers runs them. Planned for 0.9.0, see `.brain/specs/2026-12-20-acceptance-cases-design.md`. Lost: a person's eye on the cases, and one more session per item.

## 2026-12-20: 0.8.0 goes out without a mutation run
The user set mutation runs aside for now. The rule to score 100 before each release stays written down. Lost: a weak test in the new stop rule can go unnoticed.

## 2026-12-20: The factory stops here, and the repo becomes the evaluation of ways of working
Two benchmarks with four tasks put zunft last each time: its extra steps cost several times more than plain Claude Code and bought no measurable quality. So the factory gets no more features, 0.9.0 and the open factory items are dropped, and the repo holds the benchmarks and their reports. What happens to the plugin's code and the repo's name is still open. Lost: work on an unattended queue of many small tickets, which neither benchmark tested. Replaces: the 0.9.0 plan of "Refine has a fresh agent roast the spec and plan".
