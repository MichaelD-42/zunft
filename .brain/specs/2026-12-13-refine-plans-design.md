# Refine writes the plan, attended

The user wants each item with a spec to carry an implementation plan in the style of superpowers' `writing-plans`, with ponytail's scope list, and chose on 2026-12-13 to write it in refine, with the user, not in the builder. Matt Pocock's planning skills (`to-spec`, `to-tickets`, `implement`) set `disable-model-invocation`, so only the user can start them, and none writes a plan of this kind. The user also asked that refine always say how it will refine a ticket.

## Changes

1. **Refine says how it will refine.** At pick, refine names the steps the ticket needs and why, in a few lines: grilling only, a prototype for an open UI question, a spec for a real design choice, and a plan whenever a spec is written. The user can change the route before refine starts.
2. **Refine writes a plan after the spec.** For an item with a spec, refine writes `.brain/plans/YYYY-MM-DD-<topic>.md` and gets the user's approval. If `superpowers:writing-plans` is in the session's skill listing, refine invokes it with that path; otherwise refine writes the plan itself. Either way the plan holds: every place the change must reach (callers, tests, fixtures, config, exports), the tasks in order with the test each one adds, the spec's global constraints, and a review focus: the failure modes the reviewers should check that no task's tests cover. An item with `spec: none` gets `plan: none`.
3. **The queue item names the plan.** A `plan: <path under .brain/plans/> | none` line follows `spec:`. An item without the line counts as `plan: none`, so queued items stay valid.
4. **The builder follows the plan.** The builder reads the plan with the item and spec. In a feature round it follows the plan's tasks in place of planning inline. It ignores a plan's own execution instructions, such as `writing-plans`' header naming `subagent-driven-development`, because its brief is the execution.
5. **The reviewers read the plan.** The reviewer checks the change against the item, its spec and its plan, and checks the plan's review focus.

## Not in scope

superpowers stays an optional dependency: refine works without it. Turning it on is the user's choice, and its session-start hook then runs in every session. A plan the builder finds wrong is a departure, like a wrong spec: `status: needs-approval`.
