# A root README for outside Claude Code users
kind: feature
done when: `uv run --locked pytest -q` passes, including the README test, which fails on origin/main (no README.md there); `uvx ruff@0.17.7 format --check` passes; README.md has the eight sections below, in that order
spec: none
source: user request in a refine session, 2026-12-13

The repo is public and has no root README. Its reader is a Claude Code user who found the repo and is deciding whether to install it, not an agent working in it (agents have CLAUDE.md and .brain/).

Write README.md at the repo root with these sections, in this order, and no badges, marketing copy or feature table:
1. What zunft is, in one paragraph.
2. Status, in one sentence near the top: pre-release, version 0.1.0 (from plugins/zunft/.claude-plugin/plugin.json); dotbrain's `brain:factory` runs the loop today and this copy takes over at cutover.
3. Install: `/plugin marketplace add MichaelD-42/zunft` and `/plugin install zunft@zunft`, plus the three dependencies: `brain@dotbrain` (marketplace `MichaelD-42/dotbrain`), `mattpocock-skills@claude-plugins-official`, and `ponytail@ponytail` (marketplace `DietrichGebert/ponytail`).
4. Quickstart: `/zunft:setup`, then `/zunft:refine`, then `/loop /zunft:factory` in a session in auto mode.
5. What it will never do: push anything but one commit to main, push a factory branch, force-push, skip hooks, or ask you anything mid-loop. Take these from the factory skill's Rules and factory_check.py's invariants, without restating them at length.
6. Repo layout: plugins/zunft/ (skills, factory blueprint and workers, tests), docs/, .brain/.
7. Development: the two commands .github/workflows/test.yml runs.
8. License: MIT, linking LICENSE.

The README links to docs/factory-loop.md for how the loop works and restates none of it. Use today's skill names (`/zunft:factory`, `/zunft:refine`, `/zunft:setup`); the queued rename to `/zunft:work` updates them later.

plugins/zunft/README.md shrinks to a pointer to the root README plus its "Depends on" section (the C1 contract, which a decision places in that file). The rename's old → new table still goes there later.

docs/factory-loop.md gets two fixes and nothing else: the diagram's stuck arrow says a stuck item gets one orchestrator ruling and a requeue, and a second stuck goes back to the backlog with notes; "Running it" step 1 becomes running `/zunft:setup`.

Tests: one test module or function in plugins/zunft/tests/test_skills.py, run over README.md, docs/factory-loop.md and plugins/zunft/README.md. It fails when (a) a relative Markdown link does not resolve to a file or directory, (b) a `/zunft:<skill>` names no plugins/zunft/skills/<skill>/SKILL.md, or (c), in README.md only (the guide rightly shows `git log` and `factory_runs.py`), a shell command in a code block or inline code is not one of the CI commands in .github/workflows/test.yml (slash commands such as `/plugin …` are not shell commands). It also checks that the README's `zunft@zunft` matches the `name` in .claude-plugin/marketplace.json and plugins/zunft/.claude-plugin/plugin.json. The dependency install lines point at other repos and are not checked.
Tunable: none

Not in scope: rewriting docs/factory-loop.md beyond the two fixes; the skill rename; checking that the external marketplaces exist.
