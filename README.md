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

zunft needs Node 22.18 or later, npm, and a repo whose `origin` remote has a `main` branch. It also needs two other plugins, `mattpocock-skills@claude-plugins-official` and `ponytail@ponytail`. `/zunft:setup` offers to install what is missing; by hand it is:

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

1. Run `/zunft:setup` to name the tracker your work lives in, the `.brain/` backlog or GitHub Issues, and the commands that test your repo. It also installs the plugins zunft needs, if you say yes.
2. Run `/zunft:refine` and work through backlog items with Claude until a few are queued.
3. Run `/zunft:work`. It starts the factory program, which loops by itself until the queue is empty or it pauses. For an overnight run, a plain terminal suits better: `node <plugin>/src/cli.ts work --auto` from the repo root. `<plugin>` is the `installPath` that `claude plugin list --json` shows for `zunft@zunft`.

## What it will never do

The factory pushes nothing but one commit per shipped item and one note per stuck item, both to main. It never pushes a factory branch, never force-pushes, never skips hooks, and never asks you anything mid-loop. Your repo's git hooks apply to the program's commits and pushes too: an item whose ship commit a hook refuses goes to stuck, and a refused stuck note, `chore: stuck <name>`, ends the run with the hook's message and exit code 1. The builder commits its work on the item's own branch; the program makes the ship commit and pushes, and refuses an agent's `git push`.

## Repo layout

- [`plugins/zunft/`](plugins/zunft/): the plugin, with its skills, the factory program in `src/` and its tests.
- [`docs/`](docs/): the factory loop guide, the engineering principles and the tracker mapping agents read.
- [`.brain/`](.brain/): this repo's own backlog, queue, decisions and journal.

## Development

The command CI runs:

```
cd plugins/zunft && npm ci && npm run typecheck && npm test
```

Before a release, which is a version bump that gets pushed, do both of these outside the Claude Code sandbox:

1. **Mutation run.** Run `npm run mutate` in `plugins/zunft`. It must score 100. It takes about 45 minutes.
2. **Release run.** Let this checkout's program build one tiny item with real agents. It uses your Claude login or API key, so it costs usage.

For the release run, make a scratch repo with a local bare origin, outside this checkout. Set `zunft` to this checkout's path first:

```sh
zunft=<path to this checkout>
scratch=$(mktemp -d) && cd "$scratch"
git init -q --bare -b main origin.git
git clone -q origin.git repo && cd repo
mkdir -p .zunft .brain/queue
echo '{ "ci": ["npm test"] }' > .zunft/config.json
echo '{ "name": "scratch", "type": "module", "scripts": { "test": "node --test" } }' > package.json
printf '# Backlog\n' > .brain/backlog.md
cat > .brain/queue/001-slugify.md <<'EOF'
# Add slugify
kind: feature
done when: `npm test` passes, and `slugify("Hello, World!")`, exported from `slugify.js`, returns "hello-world"
spec: none

Lower-case the text, turn each run of other characters than a-z and 0-9 into one hyphen, and leave none at either end.

Tests: `slugify`, called as its user does.
EOF
git add .zunft .brain package.json && git commit -qm "Seed" && git push -q origin HEAD:main
node "$zunft/plugins/zunft/src/cli.ts" work --auto
```

Then check it, still in `repo`:

```sh
git fetch -q && git show --stat origin/main
grep -c '"structured_output":{"report":{"status":"done"' .zunft/state/log/001-slugify/review-*.jsonl
grep -oh '"skill":"[^"]*"' .zunft/state/log/001-slugify/build-*.jsonl | sort -u
```

It passes when all of these hold:

- The run printed `001-slugify shipped at <sha>` before its last line, `queue empty`, and that commit on `origin/main` holds `slugify.js` and a test for it.
- Both reviewers, `code-review` and `mattpocock-skills_code-review`, have a log file that counts 1. A 0 beside a 1 is a retry.
- The skills listed include `ponytail:ponytail` and `mattpocock-skills:tdd`.

Afterwards, set `TESTED` in `plugins/zunft/src/doctor.ts` to the plugin versions it ran on, which `claude plugin list` shows.

## License

MIT, see [LICENSE](LICENSE).
