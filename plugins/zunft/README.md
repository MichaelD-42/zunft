# zunft

The factory, moved from dotbrain's `brain` plugin at c07f272: `/zunft:setup` names the source tracker (the brain's backlog or GitHub Issues), `/zunft:refine` turns one of its tickets into a queue file, and `/loop /zunft:factory` builds queue files to `main`. `skills/factory/scripts/doctor.py` checks the factory's prerequisites. `factory/factory.yaml` describes the loop as an Open Factory Spec v0.1 blueprint, `factory/stages/` holds what the orchestrator does in each stage, and `factory/workers/` holds each worker's brief with its report lines under `x-brain.report`.

Until cutover (W14 in vogt's map), dotbrain's `brain:factory` stays the source of truth and this copy is not installed.

## Depends on

- `brain:brain` from dotbrain's `brain` plugin: the factory invokes it before every ship and note, to write the journal, backlog and capabilities. This name is the whole contract with the brain (C1) until urbar exists.
- `mattpocock-skills` and `ponytail`, which `doctor.py` checks.
