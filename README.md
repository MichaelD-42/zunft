# zunft

## What it is

zunft is a software factory for Claude Code. You refine backlog items into queue files in one session, and in another the factory builds each queued item through builder and reviewer subagents, then ships it to main as one commit without asking you anything. It keeps its memory in the repo's `.brain/` folder, so nothing decided or built gets decided or built twice. [The factory loop](docs/factory-loop.md) explains how the loop works and how you watch and steer it.

## Status

Pre-release, version 0.1.0: dotbrain's `brain:factory` runs the loop today, and this copy takes over at cutover.

## Install

In Claude Code:

```
/plugin marketplace add MichaelD-42/zunft
/plugin install zunft@zunft
```

zunft needs three other plugins: `brain@dotbrain`, `mattpocock-skills@claude-plugins-official` and `ponytail@ponytail`.

```
/plugin marketplace add MichaelD-42/dotbrain
/plugin install brain@dotbrain
/plugin install mattpocock-skills@claude-plugins-official
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail
```

## Quickstart

1. Run `/zunft:setup` to name the tracker your work lives in: the brain's backlog or GitHub Issues.
2. Run `/zunft:refine` and work through backlog items with Claude until a few are queued.
3. In another session, in auto mode, run `/clear`, then run `/loop /zunft:work`.

## What it will never do

The factory pushes nothing but one commit per item to main. It never pushes a factory branch, never force-pushes, never skips hooks, and never asks you anything mid-loop. These are [the factory skill's rules](plugins/zunft/skills/work/SKILL.md), and [its check script](plugins/zunft/skills/work/scripts/factory_check.py) checks that the blueprint keeps its safety invariants.

## Repo layout

- [`plugins/zunft/`](plugins/zunft/): the plugin, with its skills, the factory blueprint and worker briefs, and its tests.
- [`docs/`](docs/): the factory loop guide and the tracker mapping agents read.
- [`.brain/`](.brain/): this repo's own backlog, queue, decisions and journal.

## Development

The two commands CI runs:

```
uv run --locked pytest -q
uvx ruff@0.17.7 format --check
```

## License

MIT, see [LICENSE](LICENSE).
