# Capabilities

<!-- What the project can do now, like a changelog: `- YYYY-MM-DD: capability`, newest at the top. Add a line when work ships, typically the backlog item it closes. -->

- 2026-12-13: `factory_runs.py` and `doctor.py` leave no surviving mutant under `.brain/scripts/mutate.sh all` (257 mutants, 0 survive), and `mutate.sh` skips a line marked `# pragma: no mutate`
- 2026-12-12: zunft holds the factory moved from dotbrain at c07f272 as the `zunft` plugin: `/zunft:refine`, `/zunft:factory`, `factory_runs.py` and `doctor.py`, with its tests and CI on Ubuntu and Windows; not installed until cutover
