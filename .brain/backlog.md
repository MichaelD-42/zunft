# Backlog

<!-- `- [ ] item`, newest at the top. Delete an item once it's done or dropped; git history keeps it, and shipped work goes to capabilities.md. -->

- [ ] Scaffold zunft from dotbrain by hand: refine, factory, factory_runs.py, doctor, docs, plugin manifest, pyproject and CI, one green commit (spec: .brain/specs/2026-12-12-zunft-extraction-design.md, step 1) (ready-for-human)
- [ ] Setup names the source tracker; refine and the factory use the tracker mapping instead of backlog.md, and queue files get a `source:` line (spec: .brain/specs/2026-12-12-zunft-extraction-design.md, step 2)
- [ ] A band above the prompt shows the factory's queue progress (stuck: the fix check kept "current item" Important — with git only, a kept stuck branch that is queued again is named as current while another item is built or while the factory is idle; decide whether the item names only a branch a worktree has checked out, or states this as a phase-1 limit until the status file; branch factory/007-factory-band) (from dotbrain at 3654f08; zunft spec input)
- [ ] Split blueprint steps 1 to 3 of .brain/specs/2026-12-12-factory-blueprint-design.md into queue items once the scaffold is in and dotbrain's 000 and reviewer-severity items have shipped; the first item carries the report-contract test against `x-brain.report` and the step-5 clause that `ready` goes to step 6, both from dotbrain's dropped item 001
- [ ] Blueprint steps 4 to 7 of .brain/specs/2026-12-12-factory-blueprint-design.md: overlays and `/brain:adapt`, status file and band phase 2, `.brain/evals/factory/`, the agentic-game-factory overlay
- [ ] Kill or delete the mutants that survive the 2026-12-12 cosmic-ray baseline in factory_runs.py (70/209), and doctor's share of brain.py's 42/658
