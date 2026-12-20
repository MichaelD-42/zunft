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

## Benchmark

How much does a way of working change what Claude Code builds? On 19 December 2026 it built the same dashboard five times, from one prompt, one spreadsheet and one model (Claude Opus 5.5). [The full report](https://michaeld-42.github.io/zunft/) shows every dashboard, the points, the bugs and where the time went.

![The five dashboards: superpowers, vanilla, pocock with questions only, pocock-flow, zunft](site/img/overview.webp)

| Method | Overall | Quality | Cost | Tokens | Claude worked | Your inputs | Blind rating | Outcome |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Claude Code without plugins | 85 | 79 | $6.96 | 5.9 M | 17 min | 2 | 8 of 10 | finished |
| [superpowers](https://github.com/obra/superpowers) with [ponytail](https://github.com/DietrichGebert/ponytail) | 80 | 82 | $17.46 | 19.5 M | 37 min | 9 | 9 of 10 | finished |
| Pocock's questions, then straight to code | 71 | 59 | $6.50 | 8.9 M | 15 min | 6 | 4 of 10 | finished |
| [Pocock's skills](https://github.com/mattpocock/skills), whole flow | 68 | 86 | $55.50 | 61.8 M | 1 h 40 | 25 | 2 of 10 | finished |
| zunft 0.6.0 | 60 | 75 | $63.12 | 99.7 M | 1 h 52 | 10 | 3 of 10 | stuck twice |

Overall is 70 % quality, 20 % cost and 10 % working time; cost and time are scored in fixed categories, such as up to $10 or up to 20 minutes for full marks. Weights and limits were set after the results were known, and they decide the order: on quality alone, the whole Pocock flow leads. There, a lead under 10 points counts as a draw, so it is level with superpowers and with Claude Code without plugins. The test plan had said that quality and cost would never be mixed into one number.

Pocock's questions alone lost 20 points at once: one empty cell in a spreadsheet the program had never seen stops its build. With that cell filled it would reach 84, almost level with the plain run.

Tokens are input, output and cache together; more than nine in ten are cache reads, which cost a fraction of the rest.

zunft came last overall: its two reviewers found something new after each of eight builds, and it never shipped by itself. For one small new project, the test gives no reason to use it. It did not test what zunft is made for, a queue of many small tickets worked off unattended.

The number of tests and their coverage say little about how good they are, so small mistakes were planted in each program, one at a time, and its own tests ran on each. Only zunft tests the page itself:

| Method | Tests | Coverage | Caught in the calculations | Caught in the page's code |
|---|---:|---:|---:|---:|
| Pocock, whole flow | 149 | 99.9 % | 86 % | 0 % |
| zunft | 174 | 99 % | 84 % | 38 % |
| superpowers | 57 | 98 % | 78 % | 0 % |
| Pocock, questions only | 51 | 96 % | 64 % | 0 % |
| No plugins | 36 | 99 % | 46 % | 0 % |

Working time in minutes. The first three columns are the model thinking and writing, tool calls are waiting for commands, files and tests:

| Method | Refine | Implement | Review | Tool calls |
|---|---:|---:|---:|---:|
| Pocock, whole flow | 6.4 | 58.6 | 12.2 | 22.8 |
| superpowers | 12.4 | 13.7 | 7.1 | 4.0 |
| No plugins | 3.1 | 11.8 | none | 2.2 |
| Pocock, questions only | 3.3 | 10.4 | none | 0.9 |
| zunft | 8.1 | 53.5 | 34.5 | 16.4 |

**How it was judged.** Right numbers 40 (half on the known spreadsheet, half on a hidden one), requirements 25, bugs 15, build and tests from a fresh clone 5, planted mistakes the tests catch 5, design 10 (half one person's blind rating, half a style review by three Claude sessions with the rules of [impeccable](https://github.com/pbakaus/impeccable)). Fresh Claude sessions judged pages that carried only a letter, and a second session tried to disprove every bug. The first version of the points was fixed before the first line of code; the hidden spreadsheet, the style review and the planted mistakes were added after its results were known. The report shows both scores, and which skills each run used in which order.

**What limits it.** Each method ran once, on one small new project, and zunft's author ran the test. The [report](https://michaeld-42.github.io/zunft/#limits) lists the rest.

The page is [`site/index.html`](site/index.html), one static file with its pictures and font beside it. A push to `main` that changes `site/` publishes it. The spreadsheet, session logs and judges' files hold a household's private data and are not in this repo; the pictures show an invented household.

## Repo layout

- [`plugins/zunft/`](plugins/zunft/): the plugin, with its skills, the factory program in `src/` and its tests.
- [`docs/`](docs/): the factory loop guide, the engineering principles and the tracker mapping agents read.
- [`site/`](site/): the benchmark report, published with GitHub Pages.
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
