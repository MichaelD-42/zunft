# No surviving mutant in factory_runs.py and doctor.py
kind: feature
done when: `.brain/scripts/mutate.sh all` reports `surviving mutants: 0`, and `uv run --locked pytest -q` passes
spec: none

The 2026-12-12 baseline of `.brain/scripts/mutate.sh all` ran 317 mutants and 76 survived: 70 of 209 in `plugins/zunft/skills/factory/scripts/factory_runs.py`, 6 of 108 in `doctor.py`. Kill each survivor with a test that fails for the behaviour the mutant breaks, or delete the code the mutant shows has no observable effect. A mutant shown to be equivalent gets `# pragma: no mutate` on its line with a reason in the same comment; add cosmic-ray's pragma filter (`cr-filter-pragma`) to `mutate.sh` so pragma'd lines are skipped. List every pragma line in the ship's journal entry. Change no behaviour a user of either script sees, except removing code that has none.
Tests: in `plugins/zunft/tests/test_factory_runs.py` and `test_doctor.py`, running the scripts through subprocess with fixture transcripts or a temp repo, as the existing tests do; no test imports a private function. In `.brain/scripts/test_mutate.py`: a pragma'd line produces no mutant.
Tunable: pragma'd mutants: 0 to 15 (5% of 317), each with a reason showing the mutant cannot change behaviour
