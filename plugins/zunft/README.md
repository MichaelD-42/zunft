# zunft

See [the root README](../../README.md) for what zunft is, how to install it and how to run it.

## Old names

| Was | Now |
|-----|-----|
| `/brain:factory` | `/zunft:work` |
| `/brain:refine` | `/zunft:refine` |
| `/zunft:factory` | `/zunft:work` |

## Node factory

The factory's loop as a Node program (Node 22.18 or later). `/zunft:work` starts it.

From the root of the repo to build, run:

```sh
node <plugin>/src/cli.ts work <item>   # one queue item, e.g. 012-node-factory-agents
node <plugin>/src/cli.ts work --auto   # every ready item, lowest name first, until the queue is empty
node <plugin>/src/cli.ts serve         # a read-only status page on http://127.0.0.1:4141/; --port 0 picks a free port
node <plugin>/src/cli.ts doctor        # one ok, missing or changed line per prerequisite; changes nothing
```

The first run installs the plugin's `node_modules` with `npm ci --omit=dev`. `.zunft/config.json` sets the reviewers, caps, CI and mutation commands, usage threshold and tracker.

Auth is your own: an `ANTHROPIC_API_KEY` in the environment, or your local Claude Code login. The program never reads, logs or stores a credential.

| Exit | Means |
|------|-------|
| 0 | done: shipped, queue empty, or a stuck item noted |
| 1 | an unexpected error, or another run holds the lock |
| 2 | bad usage |
| 3 | paused: usage is past the threshold until its window resets |

## Depends on

- `brain:brain` from dotbrain's `brain` plugin: the factory invokes it before every ship and note, to write the journal, backlog and capabilities. This name is the whole contract with the brain (C1) until urbar exists.
- `mattpocock-skills` and `ponytail`, which `node <plugin>/src/cli.ts doctor` checks.
