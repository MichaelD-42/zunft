---
name: setup
description: Use when the user wants to name the source tracker that refine and the factory read work from and report back to, or to install the plugins the factory needs
disable-model-invocation: true
---

# Setup

Refine reaches the source tracker through the tracker mapping, `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md`, which say how to publish, fetch and close a ticket. The factory never reads the mapping: it takes its tracker and the CI commands from `.zunft/config.json` alone. Setup writes both and keeps them on the same tracker, so that refine and the factory do not use different ones. It also installs the plugins whose skills the factory's agents load. Run it from the repo root. Each step ends on a condition you can check.

1. **Ask.** Ask the user which source tracker holds this repo's work: the backlog (`.brain/backlog.md`) or GitHub Issues. Done when the user has named one.
2. **Mapping.** Copy `issue-tracker.md` and `triage-labels.md` into `docs/agents/`, for the backlog from `${CLAUDE_SKILL_DIR}/templates/backlog/docs/agents/`, for GitHub Issues from `${CLAUDE_SKILL_DIR}/templates/docs/agents/`. Where a file already exists, keep it: show the user `diff <existing> <template>` and leave the choice to edit it to them. Refine follows whatever the files say, so a kept file that describes another tracker leaves refine on that tracker: say so. Done when both files are in `docs/agents/` and you can say which tracker they describe. The next steps set up that tracker.
3. **Tracker.** Create what is missing and change nothing that exists.
   - Both trackers: `.brain/queue/`, with an empty `.gitkeep` so git keeps it. The queue is always local.
   - Backlog: `.brain/backlog.md`, with this content:

     ```
     # Backlog

     <!-- `- [ ] item`, newest at the top. Delete an item once it's done or dropped; git history keeps it. -->
     ```

   - GitHub Issues: run `gh` outside the sandbox (`dangerouslyDisableSandbox: true`). Check that `gh auth status` succeeds and that `gh label list --limit 1000 --json name` shows the five labels from `triage-labels.md`; create a missing one with `gh label create <name>`.

   Done when `.brain/queue/` exists and so does the backlog file, or with GitHub Issues the five labels.
4. **Config.** Without `.zunft/config.json`, `/zunft:work` stops with `run /zunft:setup`. If the file is missing, write one with `tracker` set to the tracker the mapping describes (`"backlog"` or `"github"`, the only two the factory knows) and `ci` set to the shell commands the repo's `.github/workflows/*.yml` run as its test suite, one string each, run from the repo root. Without a workflow, ask the user for the test command; with none, set `[]` and say that only the reviews will check a build. Show the user the file and change it as they say. If it exists, keep it, but compare its `tracker` (`"backlog"` when the key is missing) with the mapping: where they disagree, show the user both and offer to change the config. Done when `.zunft/config.json` exists, the user has confirmed its `tracker` and `ci`, and its `tracker` matches the mapping or the user has chosen to leave the difference.
5. **Publish.** The factory reads the config and the queue from `origin/main`. Run `git add` on each file you wrote or changed, by name, since a pathspec commit skips an untracked file; then `git commit -- <those paths>` and `git push origin HEAD:main`. With nothing written, skip this step. Done when `git log origin/main` shows the commit.
6. **Plugins.** The factory stops with `skills missing:` without the first two of these:

   | Plugin | Marketplace source | Needed |
   |---|---|---|
   | `mattpocock-skills@claude-plugins-official` | `anthropics/claude-plugins-official` | yes |
   | `ponytail@ponytail` | `DietrichGebert/ponytail` | yes |
   | `brain@dotbrain` | `MichaelD-42/dotbrain` | no, the factory runs without it |

   Run the `claude plugin` commands outside the sandbox (`dangerouslyDisableSandbox: true`), because it makes `~/.claude/plugins` read-only. `claude plugin list --json` shows what is installed (`id`) and `enabled`. With all three there and enabled, skip this step. Otherwise show the user each one that is missing or disabled, with its marketplace source, and say that a plugin in their profile is active in all their projects. Ask once which to install, with `brain@dotbrain` as optional, and change nothing without a yes. For each one they agreed to:
   - Not installed: if `claude plugin marketplace list` does not show its marketplace, run `claude plugin marketplace add <source>`; then `claude plugin install --scope user <plugin>`.
   - Installed but disabled: `claude plugin enable --scope user <plugin>`.

   Then tell the user to restart Claude Code or run `/reload-plugins`. Done when `claude plugin list --json` shows every agreed plugin enabled, or the user has said no and knows that `/zunft:work` will not start without the first two.
