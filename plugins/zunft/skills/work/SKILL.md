---
name: work
description: "Use to start the zunft factory on this repo's queue: runs the Node program until the queue is empty or it pauses"
---

# Work

The factory is a Node program in this plugin. It takes every ready `.brain/queue/` item to `main`, or sets it aside as stuck, one at a time, and loops itself until the queue is empty or it pauses: start it once, with no `/loop`. Ask the user nothing while it runs.

1. **Find the plugin root.** It is two directories above the base directory Claude Code names when it loads this skill, whether that is the installed plugin cache or a checkout. The repo it builds is the current directory's repo root (`git rev-parse --show-toplevel`), and that repo's own `plugins/` folder, if it has one, is not this plugin unless the base directory lies inside it. Done when `<plugin root>/src/cli.ts` exists.
2. **Launch.** From the repo root, run `node <plugin root>/src/cli.ts work --auto` in the background (Bash with `run_in_background: true`). It needs Node 22.18 or later and installs its own dependencies on the first run. Done when the command is running.
3. **Report.** When it exits, give the user its last output line and what the exit code means:
   - `0`: the run ended by itself. `queue empty` means done; `no reviewer installed` or a line starting `config.json` means it built nothing and names what to fix.
   - `1`: an error, a red baseline, or another run holds `.zunft/state/lock`. `run /zunft:setup` means the repo has no `.zunft/config.json` yet.
   - `2`: bad usage.
   - `3`: paused for usage; start it again after the reset the line names.

   Done when the user has the line and its meaning.

A plain terminal suits an overnight run better than this session: `node <plugin root>/src/cli.ts work --auto` from the repo root. Stop a run with Ctrl-C; the next run resumes the item from `.zunft/state/`.
