<!-- brain:setup f2330de15923 -->
# Triage Labels

The skills speak in terms of five canonical triage roles. This repo has no issue labels: each role is a state of an item in `.brain/` (see `issue-tracker.md`).

| Role in mattpocock/skills | State in this repo                                            | Meaning                                  |
| ------------------------- | ------------------------------------------------------------- | ---------------------------------------- |
| `needs-triage`            | `- [ ] <title> (needs-triage)` in `.brain/backlog.md`         | Maintainer needs to evaluate this item   |
| `needs-info`              | `- [ ] <title> (needs-info: <what is missing>)` in the backlog | Waiting on more information              |
| `ready-for-agent`         | a file in `.brain/queue/`, written via `/brain:refine`        | Fully specified, ready for the factory   |
| `ready-for-human`         | `- [ ] <title> (ready-for-human)` in the backlog              | Requires human implementation            |
| `wontfix`                 | the backlog line deleted; record the reason in `.brain/decisions.md` if it matters later | Will not be actioned |

When a skill says to apply a role, put the item into the matching state.
