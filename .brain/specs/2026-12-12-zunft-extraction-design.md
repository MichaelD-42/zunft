# Moving the factory from dotbrain into zunft

Agreed with the user in a grilling session on 2026-12-12. Decisions: `.brain/decisions.md`, 2026-12-12 entries on the parallel build, the `brain` skill dependency, the transcription pin and W13. The blueprint itself is `.brain/specs/2026-12-12-factory-blueprint-design.md`.

## Order

1. **Scaffold, by hand, attended.** Move from dotbrain unchanged: `skills/refine/SKILL.md`, `skills/factory/SKILL.md`, `skills/factory/scripts/factory_runs.py` with `test_factory_runs.py`, `brain.py doctor` with `DoctorTest`, `docs/factory-loop.md`, a `zunft` plugin manifest and marketplace, `pyproject.toml`, and a CI workflow on Ubuntu and Windows. One commit, green in CI, and `doctor` prints no `missing`. The plugin README names `brain:brain` as the only dependency on dotbrain (C1).
2. **Tracker mapping.** zunft's setup asks for the source tracker (urbar's backlog or GitHub Issues) and writes `docs/agents/issue-tracker.md` and `triage-labels.md`. Refine and the factory replace every direct `backlog.md` reference with the mapping's fetch, publish and close operations; queue files gain a `source:` line. Built by zunft's factory from a refined queue item.
3. **Blueprint steps 1 to 3**, once dotbrain's second fix check and reviewer-severity items have shipped: transcribe dotbrain's protocol at that commit into the default blueprint and worker files, then `factory_check.py`, then the orchestrator driving the blueprint.

Steps 4 to 7 of the blueprint spec stay in the backlog. Cutover from dotbrain is W14 in vogt's map, not part of this spec.

## Bar

zunft's factory must beat the 2026-12-12 baseline in the journal: 8 stuck exits in 15 builder runs, mostly at a fix check.
