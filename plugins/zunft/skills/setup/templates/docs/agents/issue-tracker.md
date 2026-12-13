# Issue tracker: GitHub Issues

Work for this repo starts as GitHub issues. Use the `gh` CLI for every operation; it infers the repo from `git remote -v` when run inside a clone. An issue keeps its triage state as a label (see `triage-labels.md`). Each operation that writes checks the issue first, so running it twice changes nothing.

## Conventions

- An untriaged or unrefined item is an open issue. Its triage state is one of the labels in `triage-labels.md`.
- An item ready for an agent is one file `.brain/queue/<NNN>-<slug>.md` in the format `/zunft:refine` writes. Its `source:` line holds the issue URL, and the issue carries the `ready-for-agent` label. The factory (`/loop /zunft:factory`) builds the lowest name first.
- One issue is one queue file. Never put several issues in one file.

## When a skill says "publish to the issue tracker"

If `gh issue list --state open --search "<title> in:title" --json title` shows an open issue with exactly that title, it is already published. Otherwise create one: `gh issue create --title "<title>" --body "<body>"`, with a heredoc for a multi-line body. Add `--label <label>` for a triage state.

## When a skill says "fetch the relevant ticket"

Read the issue the user names: `gh issue view <number or URL> --json number,title,body,labels,comments,url`. To pick one, list those still to refine with `gh issue list --state open --search "-label:ready-for-agent -label:ready-for-human -label:wontfix" --json number,title,labels`.

## When a ticket is closed

Close the issue only while `gh issue view <number or URL> --json state,comments` shows it `OPEN`. If no comment on it names the commit that shipped it, run `gh issue close <number or URL> --comment "Shipped in <commit>"`; if one does, run `gh issue close <number or URL>`.
