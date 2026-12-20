# Refine roasts the spec and plan, then writes acceptance cases the loop runs

Draft for plugin 0.9.0, after one factory loop has run on 0.8.0 (`2026-12-20-bounded-review-design.md`). On 2026-12-20 the user asked for acceptance tests that need no human input and are part of refinement, and pointed to the roasting reviewer of earlier projects as a good one for design and plan.

## Why

In the benchmark of 2026-12-19 the plan's review focus named "planned values replaced by real ones". After eight builds and reviews the program still got that case wrong, because it was a sentence for reviewers and nothing ran it. Four of five programs never opened their page in their tests.

## The roast

After the spec and plan are written, and before the user approves them, one fresh agent attacks them. It gets the queue item's text, spec, plan and the repo, not the conversation. An item without a spec is roasted on its text alone.

It takes its manner from `game-roaster` in `agentic-game-factory` and its scores and kill rule from `roast-rubric.md` in `claude_workspace/agentic-engineering`:

- Blunt about the work, never about the person. No praise to soften it. Where a part has nothing to roast, it says so in one line.
- Every jab quotes the line it attacks or names the code that contradicts it, says what goes wrong, and gives a fix in one line. At most 30 lines, costliest first.
- It scores five things from 0 (missing) over 1 (vague or assumed) to 2 (specific and checkable): the need behind the item, "done when", the failure paths, the plan against the real code, and the size for one builder session.
- It may say `kill` (not worth building, or no checkable result), `split` (too large, with the cut it would make) or `pass`.

The refine session accepts or rejects each jab with a reason and corrects the spec and plan. There is one round, no second roast: the benchmark showed that a fresh full pass always finds more. The user sees the corrected spec and plan for the approval refine already asks for, with the verdict and the rejected jabs. A `kill` or `split`, or a jab that only a decision of the user can settle, goes into that same message.

## The cases

Refine writes three to seven into the queue file, after the spec and plan and before it settles open behaviour:

    Acceptance:
    1. Given January 2027 is filled in and the rest of 2027 is forecast. When 2027 is opened. Then its total is marked as incomplete.

- Each has a starting state, an action a user can take, and a result a user can see. No file names, functions or selectors.
- The agent that roasted writes them, from the corrected spec and plan: it has just looked for what breaks, and it does not know the conversation, so it meets the item as the builder will.
- It goes through a fixed list and writes a case wherever the item is exposed: empty or missing data, the next period's data, contradictory input, a second run, and phone, touch and keyboard where there is a page.
- The user is not asked to write or approve them. They stand in the queue file, where the user can read and change them.
- The expected result must follow from the item, spec or plan. Where it does not, the item leaves something open, and that goes to refine's existing step for open behaviour instead of being guessed.
- An item without behaviour a user can see, such as a text change, gets `Acceptance: none` and the reason.

## In the loop

- **Build:** the builder sees the cases and turns each into an automated test where the repo can run one.
- **Review step:** one more session runs beside the reviewers in the full review. It gets the cases and the worktree, not the builder's report, sets up each starting state in a temporary folder and acts through the real page or command. It reports each case as met, or as a `fix` finding with what it did and saw. It cannot write files in the worktree.
- A case it cannot run, for lack of a browser for example, is not a pass and not a `fix`: it is listed in the ship's leftover ticket, so a gap stays visible without stopping an unattended run.
- **Fix check:** it runs the failed cases again. A case that still fails blocks, as an unmet requirement.

No new step and no new edge. An older queue file without the section runs as before.

## Approaches

- **Hidden from the builder:** guards against building to the test, but withholds a known requirement and pays for another build. Hidden cases belong in the benchmark.
- **Only as tests the builder writes:** no extra session, but the builder then checks its own reading of the case.
- **This one:** one more session per item, whose cost the first loop has to show.

## Not in scope

Splitting an item by itself (the roast only proposes the cut), an end-to-end framework set up by zunft, and cases for a whole batch of items.
