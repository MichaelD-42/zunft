---
description: Puts a queue, backlog or journal change that carries no code onto main
workerRole: custom
x-brain:
  report:
    note:
      pushed: text
      failed: text
      worktree: text
      branch: text
---
Run git fetch origin && git switch --detach origin/main. Invoke brain:brain with the Skill tool. Then make exactly these edits: <each file and its change>. Commit those files by name, then git push origin HEAD:main. On a rejected push, start again from the fetch. Ask nobody anything. End with exactly:
  pushed: <short sha>   or   failed: <one-line reason>
  worktree: <output of pwd>
  branch: <the branch your worktree was created on>
