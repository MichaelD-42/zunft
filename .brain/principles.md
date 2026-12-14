# Principles

<!-- This repo's engineering standard. Edit it to fit the repo, but keep the ub-mode notice below; keep each heading to its name and a one-line rule, because the SessionStart digest lists the headings.

Adapted from ub-mode (https://github.com/unclebob/ub-mode):

MIT License

Copyright (c) 2026 Robert C. Martin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
-->

## Foundational Thinking: get the data shape right before the logic
- Get the data shape right before you write the logic.
- Do first whatever helps every later phase.
- If a concurrent writer would matter, do not share state.

## Attack the Premise: when two fixes on one premise fail the same gate, question the premise
- Write that premise in one sentence and count which actors hold the imbalance.
- Remove the assignment.
- Do not start another fix until you have done that.

## Make Operations Idempotent: running twice, or after a crash halfway, ends in the same state

## Test Behavior (Not Implementation): call the code as its user does and check what they would see
- If the test would still pass when every function returned nothing, throw it out.
- If an honest test is impractical, do not write a bad one.

## Keep Functions Simple: CRAP < 10 for every function
- Where [crapper](https://github.com/unclebob/crapper) is installed, run it.
- Reduce each function under CRAP 10 by splitting it, by testing it, or both.
- Consider whether case statements are worth reducing.

## Remove Duplication: eliminate duplicates at similarity 0.8 or above
- Where [dryer](https://github.com/unclebob/dryer) is installed, run it and remove what it ranks 0.8 or above.

## Mutator: cover the uncovered, kill the survivors, delete dead code
- Run [cosmic-ray](https://github.com/sixty-north/cosmic-ray) on what you changed: `.brain/scripts/mutate.sh` (`all` for every line). It works in a throwaway copy, because cosmic-ray rewrites the files it mutates.

## Guard the Context Window: keep the main thread small
- Send the bulk elsewhere, and keep the summary.

## Boundary Discipline: check data where it enters, trust it inside
- Parse outside data once, where it comes in.
- Keep the business logic in a pure function.

## Build the Lever: if the work is not obvious at a glance, build the tool that does it
- Do one unit by hand, then make the tool match that unit.

## Refactoring: pin what the code does, change the structure, prove the behavior did not change

## Model the Domain: make illegal states impossible to represent
- Put the domain in a structure, and types, that make the illegal value impossible to write.
- Do not silence the compiler.
- Keep domain terms in `.brain/glossary.md`.
- If the code is already clear and local, leave it.

## Composable Tools: prefer small tools that combine over a heavyweight platform
- Compliance comes from construction (a boundary the code cannot cross, a record every action leaves), not from documents that describe it.

## Enforce, Don't Instruct: a behaviour we want is a schema, a tool restriction, a hook, a lint or a test
- Prose is only for judgment. A prose rule with no exceptions is a defect: turn it into a check, or delete it.
- Check prose that remains with behavioural evals in `.brain/evals/`, not with substring tests.
