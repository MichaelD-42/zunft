<!-- brain:setup 993382edb1b1 -->
# Domain Docs

This is a single-context repo. Its domain docs live in `.brain/`. There is no root `GLOSSARY.md` and no `docs/adr/`, and you must not create them.

## Before exploring, read these

- **`.brain/glossary.md`**: the glossary. One `## Term` heading per entry, in alphabetical order.
- **`.brain/decisions.md`**: the decision log, which plays the part of ADRs. Each entry is a `## YYYY-MM-DD: choice` heading and one paragraph of at most ~80 words: why, then `Lost:`. Read the entries that touch the area you are about to work in.
- **`.brain/principles.md`**: the engineering principles every change is held to.

Search before asking: `rg --hidden <pattern> .brain`. Plain `rg` skips hidden directories.

## Writing

The `/domain-modeling` skill writes terms to `.brain/glossary.md` and decisions to `.brain/decisions.md`, in those files' formats. Use the brain skill before writing to `.brain/`. A decision that replaces another deletes the old entry and says `Replaces: <old heading>`.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis or a test name), use the term as `.brain/glossary.md` defines it. Don't drift to synonyms.

If the concept you need isn't in the glossary, either you are inventing language the project doesn't use (reconsider) or there is a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts an entry in `.brain/decisions.md`, say so explicitly. Never override it silently:

> _Contradicts "2026-12-05: The factory ships to trunk after its own review, with no pull requests", but worth reopening because…_
