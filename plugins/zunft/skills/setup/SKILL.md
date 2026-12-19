---
name: setup
description: Use when the user wants to name the source tracker that refine and the factory read work from and report back to
disable-model-invocation: true
---

# Setup

Refine and the factory reach the source tracker only through the tracker mapping, `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md`: refine fetches a ticket, a stuck exit publishes one and a ship closes one by the operations those files define. Setup writes that mapping. Run it from the repo root. Each step ends on a condition you can check.

1. **Ask.** Ask the user which source tracker holds this repo's work: the backlog (`.brain/` from the brain plugin) or GitHub Issues. Done when the user has named one.
2. **Backlog.** The brain's own mapping already defines the backlog's publish, fetch and closed operations, so write nothing. If `docs/agents/issue-tracker.md` exists and describes the `.brain` backlog, the mapping is in place. If it is missing, tell the user to run `/brain:setup`, which writes it. If it describes another tracker, refine and the factory keep using that tracker: say so, show the file's title line, and point the user to `/brain:setup`. Done when the file describes the `.brain` backlog, or the user has been pointed to `/brain:setup`.
3. **GitHub Issues.** Copy `${CLAUDE_SKILL_DIR}/templates/docs/agents/issue-tracker.md` and `triage-labels.md` into `docs/agents/`. Where a file already exists, keep it: show the user `diff <existing> <template>` and leave the choice to edit it to them. Refine and the factory follow whatever the files say, so a kept file that still describes another tracker leaves that tracker in use: say so. Run `gh` outside the sandbox (`dangerouslyDisableSandbox: true`). Check that `gh auth status` succeeds and that `gh label list --limit 1000 --json name` shows the five labels from `triage-labels.md`; create a missing one with `gh label create <name>`. Done when both files are in `docs/agents/` and the five labels exist, or the user has chosen to keep a file that does not describe GitHub Issues.
4. **Config.** The factory reads `.zunft/config.json`; without it, `/zunft:work` stops with `run /zunft:setup`. If the file is missing, write one with `tracker` set to the tracker step 1 named (`"backlog"` or `"github"`) and `ci` set to the shell commands the repo's `.github/workflows/*.yml` run as its test suite, one string each, run from the repo root. Show the user the file and change it as they say. If it exists, leave it. Done when `.zunft/config.json` exists and the user has confirmed its `tracker` and `ci`.
5. **Publish.** The factory reads the mapping from `origin/main`. Run `git add` on each file you wrote or changed, by name, since a pathspec commit skips an untracked file; then `git commit -- <those paths>` and `git push origin HEAD:main`. With nothing written, skip this step. Done when `git log origin/main` shows the commit.
