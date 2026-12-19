# Vertical slices as refine's default for new code

Settled with the user on 2026-12-19, for plugin 0.6.0. Vertical slice architecture (VSA) here means code grouped by feature, with everything one feature needs in one place, instead of by technical layer.

## Refine

Step 4, spec and plan, gets two rules:

1. **Structure.** For a new project or a new feature, the spec and plan prefer vertical slices, unless the repo has another clear structure or a recorded decision. That one wins. A small tool or a library with a single job needs no slices. Moving existing code to slices is an item of its own, only when the user asks for it.
2. **Tasks.** Each task of a plan delivers one thin, working piece of behaviour through every layer it needs, with its test. Not one task per layer.

The user approves the structure with the spec and plan. The builder gets no architecture rule: it follows the plan, and without a plan the structure the repo has.

## Reviewers

One sentence in the review prompt: similar code in two slices may stay when it can change for different reasons; a rule that must always match, such as a price calculation or a permission check, belongs in one shared place.

## Not in scope

zunft's own `src/` stays as it is. No check, no config key, no change to the builder's rules.
