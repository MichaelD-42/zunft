# Backlog

<!-- `- [ ] item`, newest at the top. Delete an item once it's done or dropped; git history keeps it, and shipped work goes to capabilities.md. -->

- [ ] Run the review pass's reviewers in parallel, not one at a time: they never see each other's reports, so the order changes no finding and only adds wall time (001's first passes on 2026-12-12 took about 75, 155 and 45 seconds in sequence). No decision records why ponytail runs last; check that before dropping it, and keep the fix check's reviewer set unchanged
- [ ] Run `/zunft:setup` with GitHub Issues chosen on a scratch repo, attended, before cutover: the template pair is written, an existing file is kept with its diff shown (ready-for-human)
- [ ] A band above the prompt shows the factory's queue progress (stuck: the fix check kept "current item" Important — with git only, a kept stuck branch that is queued again is named as current while another item is built or while the factory is idle; decide whether the item names only a branch a worktree has checked out, or states this as a phase-1 limit until the status file; branch factory/007-factory-band) (from dotbrain at 3654f08; zunft spec input)
- [ ] Refine blueprint step 3 of .brain/specs/2026-12-12-factory-blueprint-design.md (the orchestrator drives the blueprint; SKILL.md shrinks to the interpreter) once 004 has shipped; steps 1 and 2 are queued as 004 and 005
- [ ] Blueprint steps 4 to 7 of .brain/specs/2026-12-12-factory-blueprint-design.md: overlays and `/brain:adapt`, status file and band phase 2, `.brain/evals/factory/`, the agentic-game-factory overlay
