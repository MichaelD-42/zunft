# Audit fixes

A ponytail audit of zunft on 2026-12-13 found seven issues; the user asked for all of them fixed as 0.4.1.

## Changes

1. **The reviewer brief names the placeholder files itself.** It pointed to the factory skill's Rules, which only the builder's brief carries.
2. **`fix_lines.py` places a finding by any location in its line.** It took only the first `<file>:<line>`, which can be a file the `fix:` tag cites, and missed one followed by punctuation. Both made a finding `out` and sent the item to stuck. Now a finding is `in` when any of its locations is a written line, and a location may end in `,`, `;`, `:` or `)`.
3. **`doctor.py` reads only this repo's plugins.** The version check counted installs scoped to other projects, and the enabled check read only `~/.claude/settings.json`. It now counts user-scope installs and those whose `projectPath` is this repo, and reads `enabledPlugins` from the repo's `.claude/settings.json` and `.claude/settings.local.json` too.
4. **A fix round keeps its narrow mutation scope until its report passes.** A retried `round` inside a fix round did not "answer `fix:`", so it mutated the whole item.
5. **The factory_check fixtures go.** Seven hand copies of an old factory shape (1,710 lines) duplicated `ViolationTest`, which breaks each invariant in a copy of the current factory and asserts the exact lines.
6. **Sync leaves the exclude line to doctor.** Both added `.claude/worktrees/` to `.git/info/exclude`.
7. **`fix_lines.py` reads non-ASCII paths.** git quotes them by default, so their findings were all `out`; it now runs with `core.quotePath=false`.
