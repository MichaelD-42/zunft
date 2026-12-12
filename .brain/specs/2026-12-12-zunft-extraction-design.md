# Moving the factory from dotbrain into zunft

Agreed with the user in a grilling session on 2026-12-12. Decisions: `.brain/decisions.md`, 2026-12-12 entries on the parallel build, the `brain` skill dependency, the transcription pin and W13. The blueprint itself is `.brain/specs/2026-12-12-factory-blueprint-design.md`.

## Order

1. **Scaffold, by hand, attended.** Move from dotbrain unchanged: `skills/refine/SKILL.md`, `skills/factory/SKILL.md`, `skills/factory/scripts/factory_runs.py` with `test_factory_runs.py`, `brain.py doctor` with `DoctorTest`, `docs/factory-loop.md`, a `zunft` plugin manifest and marketplace, `pyproject.toml`, and a CI workflow on Ubuntu and Windows. One commit, green in CI, and `doctor` prints no `missing`. The plugin README names `brain:brain` as the only dependency on dotbrain (C1).
2. **Tracker mapping.** A user-only `/zunft:setup` asks for the source tracker. For urbar's backlog it reuses the mapping `brain.py init` writes, whose publish, fetch and closed operations already are the backlog behaviour, and points to `/brain:setup` when none exists. For GitHub Issues it writes zunft's one template pair, `issue-tracker.md` and `triage-labels.md` (the five roles as labels, `gh` as the tool), keeping an existing file and showing its diff. Refine and the factory replace their five direct backlog references (refine's intro, Pick and Hand over; ship's flaky lines; stuck's note) with the mapping's operations. Refine writes `source: <issue URL> | backlog`; with GitHub it labels the issue `ready-for-agent` instead of deleting anything, and only after the queue file is on `origin/main`. Tracker operations happen once and after the push: the builder's ship neither publishes flaky tests nor closes the source; the orchestrator does both in step 8 through the note procedure, once it has checked the push, closing a GitHub source with a comment naming the commit. A stuck GitHub item gets the stuck note as a comment on its source issue, whose `ready-for-agent` label becomes `needs-triage`; a backlog item still gets a stuck line. Approved by the user on 2026-12-12 after item 001 went to stuck on these two departures. Sync ends the iteration, reporting `no tracker mapping: run /zunft:setup`, when `origin/main` has no `docs/agents/issue-tracker.md`, so no stuck note or flaky ticket is lost; approved the same day after 001's fix check flagged it. Built by the factory from a refined queue item.
3. **Blueprint steps 1 to 3**, once dotbrain's second fix check and reviewer-severity items have shipped: transcribe dotbrain's protocol at that commit into the default blueprint and worker files, then `factory_check.py`, then the orchestrator driving the blueprint.

Steps 4 to 7 of the blueprint spec stay in the backlog. Cutover from dotbrain is W14 in vogt's map, not part of this spec.

## Bar

zunft's factory must beat the 2026-12-12 baseline in the journal: 8 stuck exits in 15 builder runs, mostly at a fix check.
