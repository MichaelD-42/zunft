# zunft

## What it is

zunft is a software factory for Claude Code. You refine backlog items into queue files in one session, and in another the factory, a Node program, builds each queued item through Claude Code sessions for its builder and reviewers, then ships it to main as one commit without asking you anything. It keeps its memory in the repo's `.brain/` folder, so nothing decided or built gets decided or built twice. [The factory loop](docs/factory-loop.md) explains how the loop works and how you watch and steer it.

## Status

Pre-release.

## Install

In Claude Code:

```
/plugin marketplace add MichaelD-42/zunft
/plugin install zunft@zunft
```

zunft needs two other plugins, `mattpocock-skills@claude-plugins-official` and `ponytail@ponytail`:

```
/plugin install mattpocock-skills@claude-plugins-official
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail
```

`brain@dotbrain` is optional. Its `brain:brain` skill holds the format of the decisions, glossary and journal in `.brain/`:

```
/plugin marketplace add MichaelD-42/dotbrain
/plugin install brain@dotbrain
```

## Quickstart

1. Run `/zunft:setup` to name the tracker your work lives in, the `.brain/` backlog or GitHub Issues, and the commands that test your repo.
2. Run `/zunft:refine` and work through backlog items with Claude until a few are queued.
3. Run `/zunft:work`. It starts the factory program, which loops by itself until the queue is empty or it pauses. For an overnight run, a plain terminal suits better: `node <plugin>/src/cli.ts work --auto` from the repo root.

## What it will never do

The factory pushes nothing but one commit per shipped item and one note per stuck item, both to main. It never pushes a factory branch, never force-pushes, never skips hooks, and never asks you anything mid-loop. The builder commits its work on the item's own branch; the program makes the ship commit and pushes, and refuses an agent's `git push`.

## Repo layout

- [`plugins/zunft/`](plugins/zunft/): the plugin, with its skills, the factory program in `src/` and its tests.
- [`docs/`](docs/): the factory loop guide, the engineering principles and the tracker mapping agents read.
- [`.brain/`](.brain/): this repo's own backlog, queue, decisions and journal.

## Development

The command CI runs:

```
cd plugins/zunft && npm ci && npm run typecheck && npm test
```

Before a release, which is a version bump that gets pushed, run `npm run mutate` in `plugins/zunft`. It must score 100. It takes about 45 minutes and has to run outside the Claude Code sandbox.

## License

MIT, see [LICENSE](LICENSE).
