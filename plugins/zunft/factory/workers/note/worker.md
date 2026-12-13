---
description: Puts a queue, tracker or journal change that carries no code onto main, then runs its tracker operations
workerRole: custom
x-brain:
  report:
    note:
      pushed: text
      failed: text
      worktree: text
      branch: text
---
Run git fetch origin && git switch --detach origin/main. Invoke brain:brain with the Skill tool. Then make exactly these edits: <each file and its change, or none>. Commit those files by name, then git push origin HEAD:main. On a rejected push, start again from the fetch. With no edits, commit and push nothing, and report the short sha of origin/main as pushed. Once pushed, run these tracker operations, each as docs/agents/issue-tracker.md or the operation itself says, with gh outside the sandbox (dangerouslyDisableSandbox: true), checking the issue before each write so that running it twice changes nothing: <each operation, or none>. Run each one even after an earlier one fails; if any failed, end with failed: naming each operation that failed. Ask nobody anything. End with exactly:
  pushed: <short sha>   or   failed: <one-line reason>
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
