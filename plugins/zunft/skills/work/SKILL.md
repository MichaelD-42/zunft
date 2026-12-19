---
name: work
description: "Use to start the zunft factory on this repo's queue: runs the Node program until the queue is empty or it pauses"
---

# Work

The factory is a Node program in this plugin. It takes every ready `.brain/queue/` item to `main`, or sets it aside as stuck, one at a time, and loops itself until the queue is empty or it pauses: start it once. Ask the user nothing while it runs.

1. **Find the plugin root.** It is two directories above the base directory Claude Code names when it loads this skill, whether that is the installed plugin cache or a checkout. The repo it builds is the current directory's repo root (`git rev-parse --show-toplevel`), and that repo's own `plugins/` folder, if it has one, is not this plugin unless the base directory lies inside it. Done when `<plugin root>/src/cli.ts` exists.
2. **Launch.** From the repo root, run `node <plugin root>/src/cli.ts work --auto` in the background (Bash with `run_in_background: true`). When Claude Code's Bash sandbox is on, add `dangerouslyDisableSandbox: true`: inside it `git worktree add` fails, because `.git/worktrees` is read-only there, and `git push`, `gh` and the agents' login cannot see their credentials. It needs Node 22.18 or later and installs its own dependencies on the first run. Done when the command is running.
3. **Report.** When it exits, give the user each item's closing line (`<item> shipped at <sha>` or why it is stuck), the last output line and what the exit code means:
   - `0`: the run ended by itself, and the last line says why. `queue empty`: every ready item was shipped or set aside as stuck.
   - `1`: an error, a red baseline, or a run that could not start. `locked:` means another run holds `.zunft/state/lock`. `skills missing:` names each reviewer and builder skill that is not installed and enabled: run `/zunft:setup`, which installs the plugins zunft needs; for another reviewer, install its plugin or correct `reviewers` in the config. Then start again. An `error:` line that holds `chore: stuck <item>` means git or a hook of the repo refused the stuck note: show the user the message; the next run tries the note again. A line starting `config.json`: correct the key it names, push the config and start again. `run /zunft:setup` on a line of its own means there is no `.zunft/config.json`; with `no .zunft/config.json on origin/main` on the line before, the checkout has the file and only the push is missing.
   - `2`: bad usage.
   - `3`: paused for usage; start it again after the reset the line names.

   Done when the user has these lines and the code's meaning.

A plain terminal suits an overnight run better than this session: `node <plugin root>/src/cli.ts work --auto` from the repo root. Stop a run with Ctrl-C; the next run resumes the item from `.zunft/state/`.
