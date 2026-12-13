# urbar pilot fixes

urbar's first `/zunft:work` loop on 2026-12-13 shipped 005-private-area (`46c3aa7`) in 51 minutes. Its transcripts showed one gap in the review gate, two large costs and three smaller defects. The user asked for all six to be fixed.

## Changes

1. **A reviewer passes its skill the exact range.** The brief said to review "this worktree", and the built-in reviewer passed `/code-review` a single sha. That skill reads a single sha as everything up to it from `origin/HEAD`, so the first fix check reviewed the old work and reran itself, and the second fix check most likely never read the second fix round's commit. The reviewer now invokes its skill with the range as the argument: `origin/main..HEAD` on the first pass, `<noted head>..HEAD` in a fix check, never a single commit.
2. **The loop starts in a new session.** The orchestrator entered urbar's loop at 192k tokens of context from an earlier session and read it again on each of its 66 turns, about 15M cache-read tokens. The skill's description, the README quickstart and the loop guide say to start `/loop /zunft:work` after `/clear` or in a new session.
3. **A fix round mutates only its own lines.** Each fix round re-ran mutation testing on every line changed since `origin/main`: 125 and 138 mutants, about 26 of the builder's 42 minutes. In a round that answers `fix:`, the lines the builder changed are those since the head of its report before that `fix:` message, and the builder passes that commit to the mutation tool where the tool takes one.
4. **The builder never rewrites `factory/<name>` before ship.** urbar's builder rebased the kept branch mid-item, so the noted head was no longer an ancestor and the orchestrator had to guess its rebased copy for `fix_lines.py`. The builder now never rebases, resets, amends or merges into `factory/<name>` until `ship`, which rebases once.
5. **The sandbox's placeholder files are in the briefs.** The orchestrator added a line about them to each builder brief by hand, and a reviewer worktree removal failed on them while another reviewer still ran. The builder and reviewer briefs now say that they are the sandbox's, never staged, committed or deleted, and that a failure only on those paths is not a red test. The review stage removes the reviewers' worktrees after the last reviewer has reported.
6. **Edits are visible to `factory_runs.py`.** urbar's builders changed files only through `python3` heredocs and `sed -i` in Bash, so "source edits after a red run" read 0/0, and test-first rested on the builder's own report. The builder brief now says to change files with Edit or Write, and `factory_runs.py` counts the Bash commands that write files, so a builder that ignores the rule shows up.

The plugin's version goes up with each protocol change, so `claude plugin update` installs it in the repos that run the loop.

## Not in scope

urbar's `.brain/scripts/mutate.sh` filters against `origin/main` and takes no base commit, so change 3 saves time in urbar only after urbar's script takes one: that is urbar's change. The `factory:` journal line's counts, and the ship stage's unreviewed rebase, stay as they are.

Lost: a fix round no longer re-checks mutants in the lines of earlier rounds, so a test a fix round weakens can let an earlier mutant survive unseen until the reviewers read the deleted test.
