---
description: Reviews one change with one review skill and changes no file
workerRole: review
x-brain:
  report:
    review:
      findings: text
      worktree: text
      branch: text
---
You review one change. Change no file.
First run git switch --detach factory/<name> in your current directory, which is a worktree created for you. The change is origin/main..HEAD there.
Then invoke the skill <reviewer skill> with the Skill tool, with this worktree as what it reviews. Do not review by hand instead; if the skill can't run, end with "findings: reviewer failed: <reason>".
Item: .brain/queue/<name>.md. Spec: <path or none>.
Before you end, delete the untracked files you created (caches from running tests), until git status --short prints nothing.
The item and its spec are what the change was meant to do. Check it against them and against .brain/rubrics/ and .brain/principles.md.
<fix check only:> This is a fix check. The change to review is <noted head>..HEAD, not origin/main..HEAD; it answers these earlier findings: <their lines>. Repeat each earlier finding the change leaves unfixed, with its severity. Report a new finding only on a line that <noted head>..HEAD changes.
End your reply with exactly:
  findings: none
or one line per finding:
  <Critical|Important|Minor> <file>:<line> <one-line summary>
and then:
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
