# One full review, then only the fix is checked

For plugin 0.8.0, approved by the user on 2026-12-20. It changes the review step of `2026-12-18-simple-loop-design.md` and what happens to leftovers in `2026-12-19-review-tags-design.md`.

## Why

In the benchmark of 2026-12-19 the factory built one item eight times and never shipped it. Every review read the whole branch afresh, and any `fix` finding blocked the ship.

- The first review and its fix corrected 37 values on a spreadsheet the program had not seen. Builds 4 and 8 changed none of build 2's figures. Display fixes were not measured.
- Build 1, its review and build 2 cost $17.87. All eight builds and reviews cost $56.61, of which reviews were $30.97.
- Of 72 `fix` findings after the first review, 46 sat on lines of the first build and 20 on lines of a later fix; 6 could not be placed.

It is one run of one item. Earlier loops had a fix check too, and items got stuck in it, so a smaller scope alone is not enough: the bar has to rise as well.

## The rule

1. **Full review**, once per run of an item, as today: every configured reviewer reads the whole branch, and every `fix` finding goes back to the builder in one build.
2. **Fix check**, after that build: one session reads only what changed since the commit the last review read, with the list of findings the build had to answer. It runs no review skill and cannot write files.
3. In a fix check a finding is `fix` only when the session reproduced it and it is
   - a wrong result, a crash, lost data or a security hole, left open from the list or brought by the fix; or
   - something the item's done-when or spec asks for that does not hold, left open from the list or broken by the fix.

   It names the input or command and what came out. Everything else it finds, an unanswered smaller finding included, is `cosmetic`. A bug from before the item is `old-bug`, as today.
4. With no `fix` finding the item ships. Otherwise the builder gets one last build, and a second fix check reads that. If it still has a `fix` finding, the item goes to stuck.

So an item has at most one full review and two fix checks per run. `maxRounds` stays and still counts every build, red ones too; whichever limit comes first ends the item.

| from | to | when |
|---|---|---|
| review | build | a `fix` finding in the full review or the first fix check, and a build is left |
| review | ship | no `fix` finding |
| review | stuck | a reviewer or the fix check failed twice, a `fix` finding in the second fix check, or no build is left |

The steps and their edges do not change.

## What changes in the program

- **State:** the history gets `reviewed`, the commits its reviews read, in order. Empty means the next review is the full one; otherwise it is a fix check from the last of them. A state file without it is from an older zunft, and the program says so as it does today.
- **Agent port:** one more call, `check`, with the open findings and the range. It answers with the review report, under the reviewer name `fix-check`, and logs to `review-fix-check-<n>.jsonl`. It gets one retry, like a reviewer.
- **Ship:** the single ticket for `cosmetic` findings is titled `Left over from <item>`, because it can now hold more than wording.
- **Status page:** the check gets a column of its own, `fix-check`, and on a build it reads the configured reviewers show `Not run`.
- **Docs:** `docs/factory-loop.md`, the plugin README, and the glossary's "Finding tag" and "Stuck".

## Approaches

- **A, no check of the fix:** cheapest, but 20 findings sat on lines a fix had written, and nobody would look at those.
- **B, this one:** costs one or two small sessions more than A.
- **C, full reviews with a higher bar:** finds more display bugs, but each pass costs about $4, and a reviewer can always call something serious.

## Settled here, not by the user

- A requeued item starts with a full review again, because a person's ruling may have changed what it has to do.
- The fix check has no config key.
- The full review's own rules for `fix` stay as they are: they now cost one build at most.

## Tests

Routing, one case per row and limit: full review with and without `fix`; first and second fix check with and without; a red build between review and fix check, which must keep the open findings and the range; `maxRounds` reached first; a failed check. In the loop, with the fake agent: the check gets the right range and findings, its leftovers end up in the one ticket, and a run killed during a check resumes at the check, not at a full review.

By the user's word of 2026-12-20, mutation runs are set aside, so this release goes out without `npm run mutate`. Typecheck, the test suite and the release run stay.

## Known gap

A display bug the full review misses now ships. Acceptance cases are meant to cover that. They are a change of their own, built after one factory loop has run on this version.
