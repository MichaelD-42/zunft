// The agents' prompts, judgment only: what the hooks, checks and schemas enforce is not repeated here.
// Stryker disable StringLiteral: sdk.test.ts checks the parts an agent cannot work without; the rest is wording no test judges
import type { Finding } from "./agent.ts";
import type { Item } from "./queue.ts";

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
      ? `Review sent ${job.item.name} back: answer each of these findings, and change nothing else:\n${job.findings.map(cite).join("\n")}`
      : `Build ${job.item.name}: first read its spec and plan, then build from the plan, task by task.\n\n${about(job.item)}`,
    "Work test-first: write a test, see it fail for the reason it names, then write the code. Commit all your work " +
      "before you report; the program runs the repo's CI commands on what you committed.",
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
    "Tag a finding fix when it breaks the item's done-when, its spec, a recorded decision, a rubric or, outside a " +
      "Markdown (.md) file, a principle; tag it follow-up otherwise. A Critical finding is always fix. On a .md file " +
      "only the done-when, the spec, a decision or a rubric makes a finding fix.",
  ].join("\n\n");
}
