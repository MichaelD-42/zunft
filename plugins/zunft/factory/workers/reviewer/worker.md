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
Then invoke the skill <reviewer skill> with the Skill tool in this worktree, with the change's range as its argument: origin/main..HEAD, or in a fix check <noted head>..HEAD. Pass that range, never a single commit, which a review skill can read as everything up to that commit. Do not review by hand instead; if the skill can't run, end with "findings: reviewer failed: <reason>". The orchestrator then runs this review once more, this reviewer only.
Item: .brain/queue/<name>.md, with spec <path or none> and plan <path or none>.
Before you end, delete the untracked files you created (caches from running tests), until git status --short prints nothing but the sandbox's empty placeholder files (`.bashrc`, `.mcp.json`, `.claude/` and others), which you leave.
The item, its spec and its plan are what the change was meant to do. Check it against them, against the plan's review focus, and against .brain/rubrics/ and .brain/principles.md.
Report each finding at the severity its review skill gave it. Where the skill names its grades otherwise, write the one of Critical, Important or Minor that means the same, never raised or lowered. A grade with no such equivalent, such as pre-existing, is Minor, and its tag follows the same rule as any other finding. If you disagree with a severity, say so in prose before the findings, never in a findings line.
Tag each finding "fix: <what it breaks>" when it breaks the item's done-when, its spec, a recorded decision, a rubric or, outside a Markdown (.md) file, a principle, naming which; tag it "follow-up" otherwise. A Critical finding is always fix.
<fix check only:> This is a fix check. The change to review is <noted head>..HEAD, not origin/main..HEAD; it answers these earlier findings: <their lines>. Repeat each earlier finding the change leaves unfixed, with its severity and its tag. Report a new finding only on a line that <noted head>..HEAD changes.
End your reply with exactly:
  findings: none
or one line per finding:
  <Critical|Important|Minor> <fix: <what it breaks>|follow-up> <file>:<line> <one-line summary>
and then:
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
