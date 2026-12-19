# Research for 0.7.0: backlog and refine

Input for refining 0.7.0, not a design. Gathered on 2026-12-19. Decided so far, by the user on the same day: 0.7.0 is about the backlog and refine, and dependencies between queue items are part of it (candidate 4). Building several items at once is not. Pocock's main flow stays the frame for zunft as a whole: grill-with-docs, to-spec, to-tickets, implement, code-review, pr where a repo uses pull requests, retro. Refine covers the first three and the factory the next two; nothing covers retro yet. `/zunft:refine` stays one command that goes through those three stages and can end in several queue items that name what they need. When an item got stuck or took more than one build, the run's end recommends a retro on its logs, which the user starts: it changes the rules the factory works by. The status page is part of 0.7.0 too (`2026-12-19-status-page-design.md`).

## What our own history shows

Window: 2026-12-12 to 2026-12-19, this repo only, 17 queue files, almost all built by loops 0.6.0 replaces.

- **The backlog fills faster than it empties.** Open lines at the end of each day: 5, 12, 15, 37, 40, 41, 43. The 0.6.0 clean-up brought it to 28. Of those, 16 come from reviews, 12 of them from items 012 and 013 alone.
- **Lines go stale.** All 16 lines from reviews name a `file:line`. After the 0.6.0 rewrite, 1 of the 16 still points at the code it means. Some describe code that has changed since, and nothing rechecks them.
- **Nothing ranks or groups.** Newest is on top, and refine proposes "the top open one". A line averages 46 words, so 28 of them are hard to scan.
- **Two of twelve stops were the item's own fault.** 015 could not be met as written: it deletes pytest, while the gate on main still ran pytest. 005 asked for something its own constraints ruled out. The other ten were review findings (9) and a lost reviewer report (1), mostly a matter of the old loop. The sorting into causes is a judgement from the journal.
- **Size.** 011 shipped as 6,391 added lines and 012 as 3,478. A backlog line from 2026-12-16 already asks refine to size and split.

## What outside evidence shows

Solid enough to build on:

- **Missing information costs much, and asking recovers it.** On 500 SWE-bench Verified tasks, Claude Sonnet 4.5 solved 70.8% with the full issue, 54.8% with a shortened one, and 69.4% when a separate agent looked for gaps and could ask ([Ask or Assume?](https://arxiv.org/html/2603.26233v3)). One agent doing both reached 61.2%. Limits: gaps made artificially, and a simulated user who knows every answer. The factory's builder cannot ask, so for zunft the gaps have to be found in refine.
- **Agents do not notice gaps by themselves.** Without a prompt to ask, "the models almost never interact" ([Ambig-SWE](https://arxiv.org/html/2502.13069v1), models of 2024).

Weak or absent:

- **Larger specs.** 88,052 pull requests showed no fewer defects where a spec artifact existed, but those were mostly issue links, and spec-driven tools were not tested ([Hill, ESEM 2026](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84)). Practitioners report "more reliable agent behavior alongside greater planning and review costs" ([Agarwal et al.](https://arxiv.org/abs/2608.25202)). Common criticism of Spec Kit and Kiro is too many files for small work; that is opinion, not measurement.
- **Task size.** In 33,596 agent pull requests, the unmerged ones were larger, but the effect is small (Cliff's delta 0.17 for lines, 0.10 for files). Failed CI counted for more (0.24) ([Where Do AI Coding Agents Fail?](https://arxiv.org/html/2601.15195)). Splitting is justified by our own review trouble, not by this.

## What Pocock's skills already have

All of these are started by the user, not by a model. zunft could borrow their rules, as it did for plans.

- **`triage`:** check that the request is not already built, check the claim by reproducing it, then recommend a state. Briefs name behaviour and interfaces, never file paths or line numbers, because those go stale.
- **`to-tickets`:** split into vertical slices that fit one context window, each with `Blocked by`. A wide mechanical change goes as expand, migrate, contract.
- **`wayfinder`:** for work too large or unclear for one session, a map of open decisions. `docs/agents/issue-tracker.md` already says where it would live.

## Candidates, in order of expected worth

1. **Cold read before hand-over.** A fresh agent gets only the queue file, spec, plan and repo, not the conversation. It lists what it would have to guess and what cannot be met as written, the `ci` gate included. Refine settles the list with the user. Best supported, by the 69.4% against 61.2% above, and aimed at what stopped 005 and 015.
2. **Sweep the backlog before picking.** Refine checks each line against today's code, proposes which to delete as built or moot, groups small ones that belong together into one item, and proposes the next three with a reason. The user decides.
3. **Follow-ups that last.** A reviewer's follow-up names the function and the wrong behaviour instead of a line number, with a short title first.
4. **Size and split.** An item fits one builder session, else refine splits it into slices. `after: <item>` in the queue file keeps a slice from being built when the one it needs is stuck. Today the loop would take it next.

Not proposed: a new tracker, scores or estimates, user stories, longer specs, another agent role in the loop.

## Open questions for refining

- Is the sweep a part of refine or a skill of its own?
- May the sweep delete lines that are already built without asking, or only propose?
- Should every Important follow-up reach the backlog, or only those someone would really build? Minor ones are dropped already.
- `after:`, which is in: what happens to an item whose predecessor is stuck, withdrawn or not in the queue at all, how the run's last line names the items that wait, and whether a circle is caught in refine, in the program or in both. Pocock's `to-tickets` is the model for splitting work and naming what blocks what.
