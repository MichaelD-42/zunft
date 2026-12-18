# `work` loops over the queue and serves its status page

The user's first live start of the Node program on 2026-12-18 failed with `spawn npm ENOENT`: Arch's `nodejs` package ships without npm. The user also asked that `work` start the status page by itself on a free port, and that `work` loop over the queue instead of needing an item.

## Changes

1. **`node src/cli.ts work` loops.** With no argument it runs every ready item, lowest name first, until the queue is empty, as `work --auto` does. `--auto` stays, since the cutover item launches it. `work <item>` still runs one item, for attended runs. Usage: `node src/cli.ts work [<item> | --auto] | serve [--port <n>]`.
2. **`work` serves its status page.** When the repo has `.zunft/`, `work` starts the page on a free port on 127.0.0.1 before anything else, prints `serving http://127.0.0.1:<port>/`, and stops it when the run ends, whatever the exit code. `serve` alone stays for watching without a run.
3. **A missing npm says so.** When `npm` is not on the PATH, the install fails with `npm is not on PATH: install npm, Node's package manager` instead of `spawn npm ENOENT`.

## Not in scope

Installing without npm, for example with bun. The page stops when `work` ends: watching afterwards is `serve`'s job.
