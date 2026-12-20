// The agents' prompts, judgment only: what the hooks, checks and schemas enforce is not repeated here.
import type { Finding } from "./agent.ts";
import type { Item } from "./queue.ts";

const PONYTAIL = "ponytail:ponytail";
const TDD = "mattpocock-skills:tdd";
const DEBUGGING = "mattpocock-skills:diagnosing-bugs";
/** The skills the builder's rules name: a run does not start without them. */
export const BUILDER_SKILLS = [PONYTAIL, TDD, DEBUGGING];

// Stryker disable StringLiteral: sdk.test.ts checks the parts an agent cannot work without; the rest is wording no test judges
/** What holds for every item, appended to the builder's system prompt, which a compacted session gets again; `round` and `ship` say what changes per call. */
export const BUILDER_RULES = `You build one queue item per session. Nobody answers questions during a run.

- The item's done-when, spec, plan and \`Tests:\` line decide what must be delivered. ${PONYTAIL} decides how much gets built and tested. ${TDD} decides how a test is written.
- Before the first change, load ${PONYTAIL} and ${TDD} with the Skill tool, and for an item of kind defect also ${DEBUGGING}. Where a skill asks to confirm something with the user, the item is the confirmation.
- Keep to the repo's recorded decisions, principles and rubrics where it has any (such as .brain/decisions.md, docs/principles.md, docs/rubrics/).
- Make the smallest change that meets the item: no extra feature, option or refactoring.
- New or changed logic and every bug fix get a test that fails without the change; write it first and see it fail for the reason it names. A trivial change (a typo, a renamed label, a moved constant) needs none.
- Update the docs the change makes wrong.
- Update the existing e2e tests for a flow the item changes, or add one where the \`Tests:\` line asks for it. Never set up an e2e framework on your own.
- When the tests are green, read the whole diff once and cut what the item does not need, and what the change leaves unused: dead code, helpers nobody calls any more, options without a purpose. The tests stay green. Leave other code alone, even where it could be simpler.
- An old bug in a function the item has to change is fixed with it: with a test, in a commit of its own.
- The boy scout rule, the only other extra: leave each existing function the item has to change a little cleaner than it was, such as a clearer name, dead code removed, or a duplicate replaced by a helper the repo already has. Only where existing tests cover it, its behaviour stays the same, and no public interface or structure changes. Commit it on its own, with a message that says it is a clean-up.
- When a review sent findings back, they are the scope of that build: these rules hold for the fixes, and nothing else changes, clean-ups and old bugs no finding names included.
- Commit all your work on the branch you were given before you report: the program runs the repo's CI commands on what you committed.`;

const cite = (f: Finding) => `${f.file}:${f.line} ${f.summary}`;

/** The item as its queue file names it, so every agent reads the same scope. */
const about = (it: Item) =>
  [
    `Item ${it.name}: ${it.title} (.brain/queue/${it.name}.md, kind: ${it.kind})`,
    `done when: ${it.doneWhen}`,
    `spec: ${it.spec}`,
    `plan: ${it.plan ?? "none"}`,
    "",
    it.body,
  ].join("\n");

export function round(job: { item: Item; findings: Finding[]; rejected: string | null }): string {
  const parts = [
    job.findings.length
      ? `Review sent ${job.item.name} back. Fix each of these findings:\n${job.findings.map(cite).join("\n")}`
      : `Build ${job.item.name}: first read its spec and plan, then build from the plan, task by task. The branch may hold ` +
        "earlier work: look at `git log origin/main..HEAD` and `git status` first.",
    about(job.item),
    ...(job.rejected ? [`The last build did not count: ${job.rejected}`] : []),
    "Report pass, fail or needs-approval (when the item cannot be met as written), and the first failing cause or none.",
  ];
  return parts.join("\n\n");
}

export const ship = (it: Item) =>
  `${it.name} passed review and ships now; the program commits and pushes. Change no file.\n\n` +
  "Give the ship commit's subject and body in the repo's commit-message conventions, and what was learned, for the journal.";

/** The tags' meaning is `.brain/specs/2026-12-19-review-tags-design.md`. */
export function review(job: { item: Item; reviewer: string; from: string }): string {
  const range = `${job.from}..HEAD`;
  return [
    `Call the Skill tool with skill ${job.reviewer} and args ${range}, in this worktree; do not review by hand ` +
      "instead. When it returns, answer with its findings as the report. If the skill cannot run, report reviewer " +
      "failed with the reason. Change no file.",
    about(job.item),
    "The item, its spec and its plan are what the change was meant to do. Check it against them, the plan's review " +
      "focus, and the repo's own principles and rubrics where it keeps any (such as docs/principles.md, docs/rubrics/).",
    "Every finding needs a concrete case; for a bug, which input or state leads to which wrong result. No findings is a " +
      "valid answer. Leave out any grade the skill gives, and tag each finding with one of three tags.",
    "fix goes back to the builder:\n" +
      "- the change breaks the item's done-when or spec, a recorded decision, a rubric or, outside a Markdown (.md) file, a principle;\n" +
      "- any bug the change introduces: a wrong result, a crash, lost data, a security hole;\n" +
      "- new or changed logic, or a bug fix, has no test that would fail without it;\n" +
      "- a feature, option or refactoring the item did not ask for;\n" +
      "- a document the change makes wrong, .md files included;\n" +
      "- code that could be simpler, only where you name the simpler version and it does the same job, such as a helper " +
      "the repo already has;\n" +
      "- an old bug in a function the item changes.",
    "old-bug is a bug from before the change, anywhere else: name the function and what goes wrong. cosmetic is names, " +
      "wording, style, or a remark on complexity without a simpler version. Neither goes back.",
    "A trivial change (a typo, a renamed label, a moved constant) needs no test: a missing one is no finding.",
    "The builder may fix an old bug in a function the item has to change, and clean such a function up a little, each in a " +
      "commit of its own; a clean-up only where existing tests cover the function and its behaviour, public interface and " +
      "structure stay the same. Anything beyond that is a refactoring the item did not ask for.",
    "Similar code in two slices (code grouped by feature) may stay when it can change for different reasons; a rule that " +
      "must always match, such as a price calculation or a permission check, belongs in one shared place.",
  ].join("\n\n");
}

/** Its tags' meaning is `.brain/specs/2026-12-20-bounded-review-design.md`: stricter than a review's, so that the item comes to an end. */
export function check(job: { item: Item; findings: Finding[]; from: string }): string {
  return [
    `A review of ${job.item.name} sent these findings back, and a build answered them:\n${job.findings.map(cite).join("\n")}`,
    `Check that build. Read what it changed, ${job.from}..HEAD, and as much around it as you need. Do not review the rest of the ` +
      "branch, and run no review skill. For each finding, see whether it is settled; then look for what the changes broke. " +
      "Change no file in the worktree; try things out in a temporary folder.",
    about(job.item),
    "Report status done with what is still wrong, each with one of three tags. No findings is a valid answer. If you cannot check, report " +
      "reviewer failed with the reason.",
    "fix holds up the item, so use it only for what you reproduced by running it, and name the input or command and what came out:\n" +
      "- a wrong result, a crash, lost data or a security hole, left open from the list or brought by this build;\n" +
      "- something the item's done-when or spec asks for that does not hold, left open from the list or broken by this build.",
    "cosmetic is everything else, a smaller finding from the list that is still open included: the item ships, and these are filed. " +
      "old-bug is a bug from before the item: name the function and what goes wrong.",
  ].join("\n\n");
}
