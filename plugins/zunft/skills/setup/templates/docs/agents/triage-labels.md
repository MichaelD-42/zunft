# Triage Labels

The skills speak in terms of five canonical triage roles. In this repo each role is a GitHub issue label of the same name (see `issue-tracker.md`).

| Role in mattpocock/skills | Label in this repo | Meaning                                                                  |
| ------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `needs-triage`            | `needs-triage`     | Maintainer needs to evaluate this issue                                  |
| `needs-info`              | `needs-info`       | Waiting on more information                                              |
| `ready-for-agent`         | `ready-for-agent`  | A queue file exists in `.brain/queue/` naming this issue in its `source:` line |
| `ready-for-human`         | `ready-for-human`  | Requires human implementation                                            |
| `wontfix`                 | `wontfix`          | Will not be actioned; close the issue with the reason as a comment       |

When a skill says to apply a role, add its label with `gh issue edit <number> --add-label <label>` and remove the previous role's label with `--remove-label`, only while the issue carries the previous one.
