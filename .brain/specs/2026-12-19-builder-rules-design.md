# Builder and reviewer rules, plugin set-up and the release run

Settled with the user on 2026-12-19, in four rounds of questions, for plugin 0.6.0. The loop's steps, cap, report formats and config keys stay as `2026-12-18-simple-loop-design.md` has them.

## Why

The prompt told the builder to work test-first and nothing about the size of a change, docs or e2e tests. The loop's spec says reviewers judge test-first, but their prompt never mentioned it. In the eight build sessions logged on 2026-12-18 the builder loaded `mattpocock-skills:tdd` in three, because the prompt did not name it. The 0.6.0 loop review found two tests that asserted the bug they covered.

## Roles

Builder and reviewers, no test agent: refine settles what is tested (the queue file's `Tests:` line, approved by the user), the builder writes the tests, the `ci` commands run them, the reviewers judge them. The two reviewers stay; `ponytail-review` does not come back (decision of 2026-12-13).

## Builder

Rules that are the same for every item go into the system prompt of the builder's sessions: `systemPrompt: { type: "preset", preset: "claude_code", append: <rules> }`. Per the SDK's documentation the text is applied again after a long session is compacted, which a rule in the first message is not. What changes per call stays in the user prompt, and no rule is in both. No hook: one shipped in the plugin would reach every Claude session of the user. The rules, in as few sentences as they need:

1. The item's done-when, spec, plan and `Tests:` line decide what must be delivered. `ponytail:ponytail` decides how much gets built and tested. `mattpocock-skills:tdd` decides how a test is written.
2. Load `ponytail:ponytail` and `mattpocock-skills:tdd` with the Skill tool before the first change, and for an item of kind `defect` also `mattpocock-skills:diagnosing-bugs`. Where a skill asks to confirm something with the user, the item is the confirmation: nobody answers during a run.
3. The smallest change that meets the item: no extra feature, option or refactoring, apart from rule 8.
4. New or changed logic and every bug fix get a test that fails without the change. A trivial change (a typo, a renamed label, a moved constant) needs none.
5. Update the docs the change makes wrong, in the same item.
6. Update existing e2e tests for a flow the item changes, or add one where the `Tests:` line asks. Never set up an e2e framework on its own.
7. When the tests are green, read the whole diff once and cut what the item does not need, with what the change leaves unused: dead code, helpers nobody calls any more, options without a purpose. The tests stay green. Other code worth simplifying is left alone, apart from rule 8.
8. Boy scout rule, for existing code: leave each function the item has to change a little cleaner than it was, such as a clearer name, dead code removed, or a duplicate replaced by a helper the repo already has. Only where existing tests cover the function, its behaviour stays the same, and no public interface or structure changes. It gets a commit of its own, so that a reviewer can tell it from the item. Not in a build that answers findings.
9. Commit all work before reporting.

The program does not check that a skill was loaded.

## Reviewers

The tags and severities below are replaced by `2026-12-19-review-tags-design.md`, which also adds two builder rules: keep to the recorded decisions, principles and rubrics, and fix an old bug in a function the item has to change.

Their prompt carries the same bar, so that they do not send back what the builder was allowed to leave out. Tagged `fix`: new or changed logic or a bug fix without a test that would fail without it; a feature, option or refactoring the item did not ask for; a document the change makes wrong, `.md` files included; code that could be simpler, only where the reviewer names the simpler version and it does the same job, such as a helper the repo already has. A vaguer remark on complexity stays `follow-up`. A clean-up within the builder's rule 8 is accepted, and one beyond it is an unrequested refactoring. A larger problem in the code the change touches is a `follow-up`, so that it reaches the tracker. Wording and style of a document stay `follow-up`, and so does a missing test for a trivial change, if it is reported at all. The severity stays the skill's.

A finding tagged `fix` goes back whatever its severity; only a Minor `follow-up` is dropped. So that small nits do not use up the builds, a Minor finding is `fix` only when it breaks the item's done-when or spec, or is one of the four kinds above. Against a recorded decision, a rubric or a principle alone it is `follow-up`. A problem from before the change is always `follow-up`, a Critical one too, unless the item was meant to solve it.

Their sessions get the `claude_code` preset as well, without the append: the skills they run are written for a normal Claude Code session, and the SDK sends an empty system prompt where `systemPrompt` is left out.

## Start check

Once per `work` run, before the first item, the program checks that the configured reviewers and the three builder skills are available. Where one is missing, the run stops before it builds, names each missing one, says `run /zunft:setup` and exits 1. The three names are constants next to the rules that use them, no config key.

## Setup

A new step shows which of `mattpocock-skills@claude-plugins-official` and `ponytail@ponytail` are not installed and enabled, with the marketplace each comes from, asks once, and installs them in the user's profile (`claude plugin marketplace add`, `claude plugin install --scope user`). It offers `brain@dotbrain` as optional: the factory runs without it. It says that a plugin in the profile is active in all the user's projects, and that Claude Code must be restarted or its plugins reloaded. It installs nothing without a yes.

Measured on 2026-12-19 in a throwaway config folder: a plugin installed with `--scope project` also loads in a worktree under `.zunft/state/worktrees/`, so a repo-scoped install works too.

## Release run

Before a release, next to `npm run mutate`: one paid run with real agents. In a scratch repo with a local bare origin, the program builds one tiny feature item to `origin/main`. It passes when the item ships, both reviewers returned a report, and the session log shows that the builder loaded the two skills and its test exists. Its steps go into the root `README.md`; no script until it has been done by hand twice. After it, `TESTED` in `src/doctor.ts` names the plugin versions it ran on.

## Not in scope

The built-in `simplify` skill as a further step of the builder: it comes back only if the release run shows bloated changes. Agent definitions (016, refined again later), tests of prompt wording, and any check of what order the builder worked in.
