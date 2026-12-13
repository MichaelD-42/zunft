# Loop review fixes before cutover

A read-only review of zunft's factory on 2026-12-13 found four defects in the loop as written and a review protocol that turns every protocol item into three to five new follow-ups. The user asked for these fixes before `/zunft:factory` replaces `brain:factory`. They stack on the unrun protocol changes 004 to 010, so the first loop on zunft is their joint test, as the 2026-12-12 journal already says of the Factory-changes rule.

## Changes

1. **A factory-owned defect item gets past its own red baseline.** `000-red-suite` has `done when: the suite passes on origin/main`, so its baseline is red by definition, and it went to `close` every iteration. A `000-ci-*` item whose CI run fails on the suite did the same. A `000-` item's `red-baseline` now leads to `round`: the red suite is the defect it fixes, and no new `000-red-suite.md` is written for it.
2. **No progress is a number.** `cause:` is free text that changes wording each round, so "nor `cause:` changing" kept the no-progress edge from ever holding. Progress is now `suite:`'s passed count rising, and three round reports in a row without that lead to stuck.
3. **A script tells whether a finding lies on the fix round's lines.** The orchestrator never reads a diff, yet the fix check routed on whether a finding's `<file>:<line>` lies in `<noted head>..HEAD`. `skills/factory/scripts/fix_lines.py <noted head> factory/<name>` reads finding lines on stdin and prints each with `in ` or `out ` in front, from `git diff -U0`. A finding with no `<file>:<line>` is `out`, which goes to stuck, where a ruling sees it. Telling a repeat stays the orchestrator's: it compares report lines, not a diff.
4. **No review skill, no build.** The review stage skips a reviewer whose skill is not installed, so with none installed the first pass found nothing and the item shipped unreviewed. `sync` now ends the iteration, like a missing tracker mapping, when none of the review stage's skills is in the session's skill listing, before any builder starts.
5. **A principle alone does not make a Markdown finding `fix`.** Protocol items 004 to 010 each drew several Important findings on prose against broad principles. A finding on a `.md` file is tagged `fix` only when it breaks the item's done-when, its spec, a recorded decision or a rubric; otherwise it is a `follow-up`. Code keeps the principle clause.

## Not in scope

The ship stage's rebase and squash after review stays unreviewed. Report parsing and the stuck note stay with the orchestrator and the note worker: a script there would only restate what the reports already carry. The backlog is triaged by hand in the same change.
