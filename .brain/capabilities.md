# Capabilities

<!-- What the project can do now, like a changelog: `- YYYY-MM-DD: capability`, newest at the top. Add a line when work ships, typically the backlog item it closes. -->

- 2026-12-13: `plugins/zunft/skills/factory/scripts/factory_check.py <factory dir>` checks one factory tree against the seven safety invariants, read from each stage's `x-brain.kind` and the `round` stage's `noProgressLimit`, and prints one numbered line per violation or `ok`; the default blueprint passes, and seven fixture trees each break one invariant
- 2026-12-13: the factory's loop is written as an Open Factory Spec v0.1 blueprint in `plugins/zunft/factory/factory.yaml`, with orchestrator, builder, reviewer and note worker files that hold each brief and declare its report lines under `x-brain.report`; SKILL.md points to them, and a contract test fails when a report field or status goes missing from a worker file or SKILL.md
- 2026-12-13: `factory_runs.py` and `doctor.py` leave no surviving mutant under `.brain/scripts/mutate.sh all` (257 mutants, 0 survive), and `mutate.sh` skips a line marked `# pragma: no mutate`
- 2026-12-12: zunft holds the factory moved from dotbrain at c07f272 as the `zunft` plugin: `/zunft:refine`, `/zunft:factory`, `factory_runs.py` and `doctor.py`, with its tests and CI on Ubuntu and Windows; not installed until cutover
