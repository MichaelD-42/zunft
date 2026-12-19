# Review findings: fixed at once, or filed as old bug or cosmetic

Settled with the user on 2026-12-19, for plugin 0.6.0. It replaces the tag and severity rules under "Reviewers" in `2026-12-19-builder-rules-design.md` and the follow-up handling in `2026-12-18-simple-loop-design.md`.

## Why

A bug the change introduced could ship when it broke nothing the item or spec said: it became a follow-up. 16 such lines had piled up in this repo's backlog. The user's rule: fix close to detection, no backlog spam, only cosmetics in the backlog. With that rule the grades decide nothing any more. One default reviewer, `mattpocock-skills:code-review`, gives none anyway.

## Three tags, no severity

The report and the state file lose `severity`. Every finding has one tag:

- **`fix`** goes back to the builder:
  - the change breaks the item's done-when or spec, a recorded decision, a rubric or, outside a Markdown file, a principle;
  - any bug the change introduces: a wrong result, a crash, lost data, a security hole;
  - new or changed logic, or a bug fix, without a test that would fail without it;
  - a feature, option or refactoring the item did not ask for;
  - a document the change makes wrong, `.md` files included;
  - code that could be simpler, only where the reviewer names the simpler version and it does the same job;
  - an old bug in a function the item changes.
- **`old-bug`**: a bug from before the change, anywhere else. Never sent back.
- **`cosmetic`**: names, wording, style, a remark on complexity without a simpler version. Never sent back.

A trivial change needs no test, so a missing one is no finding. No findings is a valid answer, and a finding needs a concrete case: this input or state leads to this wrong result. An `old-bug` names the function and what goes wrong, since line numbers go stale. The sentences on slices and on the builder's small clean-ups stay.

## Builder

Two changes to its rules:

- Keep to the repo's recorded decisions, principles and rubrics where it has any (such as `.brain/decisions.md`, `docs/principles.md`, `docs/rubrics/`).
- An old bug in a function the item has to change is fixed with it: with a test, in a commit of its own. This holds in a build that answers findings too, when a finding names it.

## Filing at the ship

Findings add up over the item's reviews without exact repeats, as before. The ship files

- each `old-bug` as a ticket of its own, marked as a defect;
- all `cosmetic` findings of the item as one ticket: `Cosmetics from <item name>: <remark>; <remark>`.

With the backlog a ticket is one line; with GitHub Issues one `needs-triage` issue, its title cut to GitHub's 256 characters and the whole text in the body. A replayed ship files nothing twice.

## Not in scope

The existing backlog lines: the sweep planned for 0.7.0 sorts them. The cap of four builds stays; more findings go back now, so the first real items show whether it is enough.
