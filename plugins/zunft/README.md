# zunft

See [the root README](../../README.md) for what zunft is and how to install it, and [the factory loop](../../docs/factory-loop.md) for how it works and how you watch and steer it.

## Commands

`/zunft:work` starts the factory in a Claude Code session. To run it yourself, from the root of the repo to build, with Node 22.18 or later (`<plugin>` is the `installPath` that `claude plugin list --json` shows for `zunft@zunft`):

```sh
node <plugin>/src/cli.ts work          # every ready item, lowest name first, until the queue is empty (or work --auto)
node <plugin>/src/cli.ts work <item>   # one queue item, e.g. 014-untrusted-ci-output
node <plugin>/src/cli.ts serve         # the status page alone on http://127.0.0.1:4141/; --port 0 picks a free port
node <plugin>/src/cli.ts doctor        # one ok, missing or changed line per prerequisite; changes nothing
```

`work` starts the status page on a free port and prints its URL first; the page stops when the run ends. The first run installs the plugin's `node_modules` with `npm ci --omit=dev`, so npm must be installed (Arch's `nodejs` package ships without it: `sudo pacman -S npm`).

Auth is your own: an `ANTHROPIC_API_KEY` in the environment, or your local Claude Code login. The program never logs or stores a credential.

| Exit | Means |
|------|-------|
| 0 | the run ended by itself: shipped, queue empty or a stuck item noted |
| 1 | an unexpected error, a red baseline, a stuck note that a hook of the repo refuses, or a run that could not start: no or an invalid `.zunft/config.json`, a reviewer or builder skill that is not installed and enabled, or another run holds the lock |
| 2 | bad usage |
| 3 | paused for usage until the window it names resets |

## Config

`.zunft/config.json` is committed, and the loop reads it from `origin/main`. `/zunft:setup` writes it. Every key is optional; an unknown one is an error.

| Key | Default | Means |
|-----|---------|-------|
| `ci` | `[]` | shell commands, run from the repo root after every passing build, before a new item's first build and before its push; files they leave that git does not ignore are discarded; without any, nothing but the reviews checks a build |
| `maxRounds` | `4` | builds per item, the first included; after the last one the item goes to stuck |
| `reviewers` | `["mattpocock-skills:code-review", "code-review"]` | the review skills, all run on an item's one full review; the fix checks after it need none |
| `usageThreshold` | `0.8` | the used share of any Claude usage window, the five-hour or the weekly one, from which the factory pauses until that window resets; it also pauses when Claude refuses a session, or warns without giving a number |
| `tracker` | `"backlog"` | where stuck notes and the tickets for old bugs and smaller findings go: `"backlog"` or `"github"` |
| `protectedPaths` | `[".github/**"]` | paths, as globs, that an agent's file tools may not write |
| `labels` | `{"readyForAgent": "ready-for-agent", "needsTriage": "needs-triage"}` | the GitHub tracker's labels |

## Upgrading to 0.8.0

An item in progress under an older version stops the run with `state is from an older zunft`. Delete the state file it names to start the item over; its branch keeps the work.

## Upgrading to 0.6.0

- Remove these keys from `.zunft/config.json`: `parallel`, `beschauModel`, `noProgressRounds`, `maxFixRounds`, `reviewerFailures`, `denialsPerRound`, `beschauVetoes`, `mutation`, `testFirstSkills`, `debugSkills`. `maxRounds` is the only cap on builds, and a mutation run is one more `ci` command.

## Old names

| Was | Now |
|-----|-----|
| `/brain:factory` | `/zunft:work` |
| `/brain:refine` | `/zunft:refine` |
| `/zunft:factory` | `/zunft:work` |

## Depends on

- `mattpocock-skills`, for refine's grilling and prototypes, the builder's test-first and debugging skills and one of the two default reviewers, and `ponytail`, for how much the builder builds. `/zunft:setup` offers to install them. `work` stops before the first item when a skill it needs is missing, and `doctor` checks that both are enabled and names a version the factory has not been tested on.
- `brain:brain` from dotbrain's `brain` plugin is optional. No zunft code or skill calls it. It holds the format of `.brain/`'s decisions, glossary and journal; the backlog and the queue are zunft's own.
