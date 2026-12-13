---
name: refine
description: Use when the user wants to turn a ticket from the source tracker into a queue item that the factory can build without asking them anything
disable-model-invocation: true
---

# Refine

Refine turns one ticket of the source tracker into one file in `.brain/queue/`. It reaches the source tracker only through the tracker mapping in `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md`, which `/zunft:setup` writes. The factory (`/loop /zunft:work`) builds queue files without asking the user anything. So this session is where the user approves what gets built: the design, the exit check and the test boundaries. A queue file that leaves a question open is not ready.

Run it with the user, one item at a time. Each step ends on a condition you can check.

1. **Pick.** Fetch the ticket the user names, as the mapping's "fetch the relevant ticket" section says, or propose the top open one that is not yet `ready-for-agent`, `ready-for-human` or `wontfix` in the mapping's `triage-labels.md`. Then say in a few lines how you will refine it and why: grilling alone for a small item with one sensible way, a prototype where what a UI should look like is open, and a spec and a plan where it has a real design choice. Done when the user confirms which ticket and the route.
2. **Search.** Look in `.brain/` (decisions, glossary, capabilities, journal, specs) and the code for anything that already does part of this or decides it. Done when you can say what exists and what is new.
3. **Clarify.** Start by invoking `mattpocock-skills:grilling` (Pocock's grill-me) with the Skill tool, and grill the user until "done when" is a command or a check a reader can confirm. When the open question is what a UI should look like, show it rather than describe it: invoke `mattpocock-skills:prototype` with the Skill tool. If prototype is not listed, sketch the UI in text. Write decisions to `.brain/decisions.md` and terms to `.brain/glossary.md`, never to a second glossary or ADR folder. Done when the user agrees on the goal and "done when".
4. **Spec and plan.** If the item has a real design choice, write a spec in `.brain/specs/YYYY-MM-DD-<topic>-design.md` and get the user's approval. Then write its plan in `.brain/plans/YYYY-MM-DD-<topic>.md` for a builder who has not seen the code: every place the change must reach (callers, tests, fixtures, config, exports); the tasks in order, each with the test it adds and the files it touches; the spec's constraints that hold for every task, with their exact values; and a review focus, the failure modes the reviewers should check that no task's test covers. Get the user's approval of the plan too. A small item with one sensible way gets `spec: none` and `plan: none`. Done when the spec and the plan are approved, or the user agrees none is needed.
5. **Test boundaries.** Agree with the user where the tests will sit: which public behaviour, which files. Write them into the queue file, so a test-first skill in the factory finds them already agreed. For each number the builder will have to tune against a measurement (balance, timing, sizes), agree a range and the bar the measurement must meet, instead of one value: the factory stops for approval on any value outside what the item states. Done when they are written down.
6. **Open behaviour.** List what the item leaves unstated: failure paths, existing state it meets, concurrent writers, labels or state it leaves behind. Settle each with the user, into the item's text or a "not in scope" line. Done when every listed point is settled.
7. **Write the queue file.** Name it `.brain/queue/<NNN>-<slug>.md`. The factory takes the lowest name first, so pick `NNN` for the order the user wants; use `000` only for defects that block everything else. Format:

   ```
   # <title>
   kind: feature | defect
   done when: <a command, or a check a reader can confirm>
   spec: <path under .brain/specs/> | none
   plan: <path under .brain/plans/> | none
   source: <issue URL> | backlog
   resume: <branch head>; <open findings, or none>
   ruled: orchestrator

   <goal and constraints in a few lines>
   Tests: <the agreed test boundaries>
   Tunable: <each number: its range, and the bar it is tuned against> | none
   ```

   `source:` names the ticket: its issue URL with GitHub Issues, `backlog` with the backlog. For a defect, "done when" names the failing behaviour that must pass, and the text says how to trigger it. Write the `resume:` line only when the user settles a stuck item and its scope did not change: keep the stuck item's `<name>` as the file name, since the factory resumes only on the branch `factory/<name>`; `<branch head>` is the head of that kept branch, the open findings are the review findings the user's ruling leaves to fix, taken from the stuck note's why and from the user, and the ruling goes into the item's text. Leave the line out otherwise, so the factory runs a fresh first pass. Never write the `ruled:` line: only the factory writes it, when it rules on a stuck item, so an item the user settles gets one fresh ruling. Done when the file exists in this format.
8. **Hand over.** Put the ticket into the `ready-for-agent` state as the mapping's `triage-labels.md` says. With the backlog, that state is the queue file itself, so delete the ticket's line in this commit. Commit the queue file, any tracker file that changed and any spec, plan or decision by name (`git commit -- <paths>`), then push to `origin`. The factory fetches from `origin`, so an unpushed item is invisible to it. With GitHub Issues, only once `git log origin/main` shows the commit, label the issue `ready-for-agent` and delete nothing. Done when `git log origin/main` shows the commit and, with GitHub Issues, the issue carries the label.

Then offer the next ticket, or stop when the user says so.
