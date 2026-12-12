---
name: refine
description: Use when the user wants to turn a backlog idea into a queue item that the factory can build without asking them anything
disable-model-invocation: true
---

# Refine

Refine turns one line of `.brain/backlog.md` into one file in `.brain/queue/`. The factory (`/loop /zunft:factory`) builds queue files without asking the user anything. So this session is where the user approves what gets built: the design, the exit check and the test boundaries. A queue file that leaves a question open is not ready.

Run it with the user, one item at a time. Each step ends on a condition you can check.

1. **Pick.** Take the backlog line the user names, or propose the top open `- [ ] ` line. Done when the user confirms which line.
2. **Search.** Look in `.brain/` (decisions, glossary, capabilities, journal, specs) and the code for anything that already does part of this or decides it. Done when you can say what exists and what is new.
3. **Clarify.** Start by invoking `mattpocock-skills:grilling` (Pocock's grill-me) with the Skill tool, and grill the user until "done when" is a command or a check a reader can confirm. When the open question is what a UI should look like, show it rather than describe it: invoke `mattpocock-skills:prototype` with the Skill tool. If prototype is not listed, sketch the UI in text. Write decisions to `.brain/decisions.md` and terms to `.brain/glossary.md`, never to a second glossary or ADR folder. Done when the user agrees on the goal and "done when".
4. **Spec.** If the item has a real design choice, write a spec in `.brain/specs/YYYY-MM-DD-<topic>-design.md` and get the user's approval. A small item with one sensible way gets `spec: none`. Done when the spec is approved, or the user agrees none is needed.
5. **Test boundaries.** Agree with the user where the tests will sit: which public behaviour, which files. Write them into the queue file, so a test-first skill in the factory finds them already agreed. For each number the builder will have to tune against a measurement (balance, timing, sizes), agree a range and the bar the measurement must meet, instead of one value: the factory stops for approval on any value outside what the item states. Done when they are written down.
6. **Write the queue file.** Name it `.brain/queue/<NNN>-<slug>.md`. The factory takes the lowest name first, so pick `NNN` for the order the user wants; use `000` only for defects that block everything else. Format:

   ```
   # <title>
   kind: feature | defect
   done when: <a command, or a check a reader can confirm>
   spec: <path under .brain/specs/> | none

   <goal and constraints in a few lines>
   Tests: <the agreed test boundaries>
   Tunable: <each number: its range, and the bar it is tuned against> | none
   ```

   For a defect, "done when" names the failing behaviour that must pass, and the text says how to trigger it. Done when the file exists in this format.
7. **Hand over.** Delete the backlog line. Commit the queue file, the backlog and any spec or decision by name (`git commit -- <paths>`), then push to `origin`. The factory fetches from `origin`, so an unpushed item is invisible to it. Done when `git log origin/main` shows the commit.

Then offer the next backlog line, or stop when the user says so.
