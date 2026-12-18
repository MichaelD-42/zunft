// The agents' prompts, judgment only: what the hooks, checks and schemas enforce is not repeated here.
// Stryker disable StringLiteral: prose is checked by behavioural evals, never by substring tests
import type { Finding } from "./agent.ts";
import type { Item } from "./queue.ts";
import type { Rec } from "./state.ts";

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

export const baseline = (it: Item) =>
  `You are the builder for this queue item, in its worktree.\n\n${about(it)}\n\n` +
  "First read the item, its spec, its plan and .brain/. Install dependencies the way the repo says, then run the " +
  "suite on the untouched worktree and change nothing. Report ready, or red-baseline with the first failing cause.";

export function round(job: { item: Item; fixRound: number; findings: Finding[]; veto: string | null; rejected: string | null }): string {
  const parts = [
    job.fixRound
      ? `Fix round ${job.fixRound}: answer each of these review findings, and change nothing else:\n${job.findings.map(cite).join("\n")}`
      : `Build ${job.item.name} from its plan, task by task.`,
    "Work test-first: write a test, see it fail for the reason it names, then write the code. Commit the new or " +
      "changed tests alone first, then the code. Commit all your work before you report.",
    ...(job.veto ? [`The Schaumeister's Beschau sent the last round back as out of scope: ${job.veto}`] : []),
    ...(job.rejected ? [`The last round did not count: ${job.rejected}`] : []),
    "Report pass, fail or needs-approval (when the item cannot be met as written), the first failing cause or " +
      "none, and the suite's passed and total counts.",
  ];
  return parts.join("\n\n");
}

export const ship = (it: Item) =>
  `${it.name} passed review and ships now; the program commits and pushes. Change no file.\n\n` +
  "Give the ship commit's subject and body in the repo's commit-message conventions, the capability it adds as one " +
  "line (null for a defect or when it adds none), and what was learned, for the journal.";

/** Severity and tag rules carried over from the reviewer worker of the prose factory. */
export function review(job: { item: Item; reviewer: string; from: string; earlier: Finding[] }): string {
  const range = `${job.from}..HEAD`;
  return [
    `Call the Skill tool with skill ${job.reviewer} and args ${range}, in this worktree; do not review by hand ` +
      "instead. When it returns, answer with its findings as the report. If the skill cannot run, report reviewer " +
      "failed with the reason. Change no file.",
    about(job.item),
    "The item, its spec and its plan are what the change was meant to do. Check it against them, the plan's review " +
      "focus, docs/rubrics/ and docs/principles.md.",
    "Report each finding at the severity the skill gave it. Where the skill names its grades otherwise, use the one of " +
      "Critical, Important or Minor that means the same, never raised or lowered; a grade with no such equivalent, " +
      "such as pre-existing, is Minor.",
    "Tag a finding fix when it breaks the item's done-when, its spec, a recorded decision, a rubric or, outside a " +
      "Markdown (.md) file, a principle; tag it follow-up otherwise. A Critical finding is always fix. On a .md file " +
      "only the done-when, the spec, a decision or a rubric makes a finding fix.",
    ...(job.earlier.length
      ? [`This is a fix check. It answers these earlier findings: ${job.earlier.map(cite).join("; ")}. Repeat each one the change leaves unfixed; report a new finding only on a line ${range} changes.`]
      : []),
  ].join("\n\n");
}

export function beschau(it: Item, diff: string, records: Rec[]): string {
  return [
    "You are the Schaumeister's Beschau: judge whether this round's change stays within the item's scope. Judge scope, " +
      "not quality: review comes after you. Out of scope is work the item, its spec or its plan does not ask for or " +
      "rules out, such as a feature, a file or a behaviour change beyond it. Give the reason in one line.",
    about(it),
    `What the Schaumeister recorded this round:\n${records.map((r) => `${r.kind} ${r.path}`).join("\n") || "nothing"}`,
    `The round's diff:\n${diff}`,
  ].join("\n\n");
}

export function ruling(it: Item, why: string, findings: Finding[]): string {
  return [
    "You are the Schaumeister, giving the one ruling on a stuck item. Rule only when the open findings or the stalled " +
      "rounds can be settled by a reading of the item the builder can apply; otherwise decline, with why.",
    "A ruling never changes the item's done-when, its agreed tests, a Tunable range or the spec, and never weakens a " +
      "check. The findings it keeps open go back to the builder; the ones it moves out become follow-ups.",
    about(it),
    `Why it is stuck: ${why}`,
    `Open findings:\n${findings.map(cite).join("\n") || "none"}`,
  ].join("\n\n");
}
