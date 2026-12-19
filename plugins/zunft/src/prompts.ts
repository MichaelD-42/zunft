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
- Make the smallest change that meets the item: no extra feature, option or refactoring.
- New or changed logic and every bug fix get a test that fails without the change; write it first and see it fail for the reason it names. A trivial change (a typo, a renamed label, a moved constant) needs none.
- Update the docs the change makes wrong.
- Update the existing e2e tests for a flow the item changes, or add one where the \`Tests:\` line asks for it. Never set up an e2e framework on your own.
- When the tests are green, read the whole diff once and cut what the item does not need, and what the change leaves unused: dead code, helpers nobody calls any more, options without a purpose. The tests stay green. Leave other code alone, even where it could be simpler.
- One exception, the boy scout rule: leave each existing function the item has to change a little cleaner than it was, such as a clearer name, dead code removed, or a duplicate replaced by a helper the repo already has. Only where existing tests cover it, its behaviour stays the same, and no public interface or structure changes. Commit it on its own, with a message that says it is a clean-up.
- When a review sent findings back, they are the scope of that build: these rules hold for the fixes, and nothing else changes, clean-ups included.
- Commit all your work before you report: the program runs the repo's CI commands on what you committed.`;

const cite = (f: Finding) => `${f.severity} ${f.tag} ${f.file}:${f.line} ${f.summary}`;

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
      ? `Review sent ${job.item.name} back. Answer each of these findings:\n${job.findings.map(cite).join("\n")}`
      : `Build ${job.item.name}: first read its spec and plan, then build from the plan, task by task.\n\n${about(job.item)}`,
    ...(job.rejected ? [`The last build did not count: ${job.rejected}`] : []),
    "Report pass, fail or needs-approval (when the item cannot be met as written), and the first failing cause or none.",
  ];
  return parts.join("\n\n");
}

export const ship = (it: Item) =>
  `${it.name} passed review and ships now; the program commits and pushes. Change no file.\n\n` +
  "Give the ship commit's subject and body in the repo's commit-message conventions, and what was learned, for the journal.";

/** Severity and tag rules carried over from the reviewer worker of the prose factory. */
export function review(job: { item: Item; reviewer: string; from: string }): string {
  const range = `${job.from}..HEAD`;
  return [
    `Call the Skill tool with skill ${job.reviewer} and args ${range}, in this worktree; do not review by hand ` +
      "instead. When it returns, answer with its findings as the report. If the skill cannot run, report reviewer " +
      "failed with the reason. Change no file.",
    about(job.item),
    "The item, its spec and its plan are what the change was meant to do. Check it against them, the plan's review " +
      "focus, and the repo's own principles and rubrics where it keeps any (such as docs/principles.md, docs/rubrics/).",
    "Report each finding at the severity the skill gave it. Where the skill names its grades otherwise, use the one of " +
      "Critical, Important or Minor that means the same, never raised or lowered; a grade with no such equivalent, " +
      "such as pre-existing, is Minor.",
    "Tag a finding fix when it is one of these, and follow-up otherwise:\n" +
      "- it breaks the item's done-when or its spec;\n" +
      "- new or changed logic, or a bug fix, has no test that would fail without it;\n" +
      "- a feature, option or refactoring the item did not ask for;\n" +
      "- a document the change makes wrong, .md files included;\n" +
      "- code that could be simpler, only where you name the simpler version and it does the same job, such as a helper " +
      "the repo already has;\n" +
      "- it is Critical or Important and breaks a recorded decision, a rubric or, outside a Markdown (.md) file, a principle;\n" +
      "- any other Critical finding.",
    "These are always follow-up, a Critical one too: a problem from before the change that the item was not meant to " +
      "solve, a vaguer remark on complexity, and the wording or style of a document. A trivial change (a " +
      "typo, a renamed label, a moved constant) needs no test: a missing one is follow-up, if you report it at all.",
    "A small clean-up of a function the item had to change is allowed, in a commit of its own, where existing tests cover " +
      "the function and its behaviour, public interface and structure stay the same. Anything beyond that is a refactoring " +
      "the item did not ask for. A larger problem in the code the change touches is follow-up.",
    "Similar code in two slices (code grouped by feature) may stay when it can change for different reasons; a rule that " +
      "must always match, such as a price calculation or a permission check, belongs in one shared place.",
  ].join("\n\n");
}
