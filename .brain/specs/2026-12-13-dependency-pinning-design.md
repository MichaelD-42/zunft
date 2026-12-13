# The factory names the plugin versions it was tested with

The builder and reviewers invoke skills from `mattpocock-skills` and `ponytail`, so those skills' text is part of the factory's protocol. An upstream release changes the protocol without a spec or a loop on the new version, which the Factory-changes rule asks of zunft's own changes. On 2026-12-13 the user chose to keep these plugins as dependencies, since the loop improves as they do and external reviewers keep review independent, and to pin the versions instead of copying the skills in.

## Changes

1. **`doctor.py` holds the tested versions.** A `TESTED` table names the version of each dependency the factory last ran a loop on: `mattpocock-skills` 1.3.1 and `ponytail` 5.3.3, the versions urbar's 2026-12-13 pilot ran on. doctor reads `~/.claude/plugins/installed_plugins.json` and prints `ok <plugins and versions> as tested`. Where an installed version differs, it prints `changed <plugin> <installed> (tested <version>): …`, with the fix: read the release's changes, run a loop, then raise `TESTED`. A plugin that is not installed is left to the existing `missing … enabled` line.
2. **Sync runs doctor.** Nothing ran doctor until now. The sync stage runs it every iteration and puts each line that does not start with `ok ` in the iteration's report. A `changed` line does not stop the loop: an upstream update is to be seen and reviewed, not a reason to stop building.

## Not in scope

Claude Code's built-in `code-review` has no plugin version to pin. Installing a pinned version is left to the user: doctor only reports.
