<!-- brain:setup e9bc9d3727ea -->
## Agent skills

### Issue tracker

Work lives in `.brain/`: untriaged items in `.brain/backlog.md`, items ready for an agent in `.brain/queue/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, kept as states of backlog lines and queue files rather than GitHub labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. The glossary is `.brain/glossary.md` and decisions are in `.brain/decisions.md`, with no `GLOSSARY.md` or `docs/adr/`. See `docs/agents/domain.md`.
<!-- brain:setup end -->

## Factory changes

A change to the factory's steps, report formats or review protocol gets a short spec in `.brain/specs/` before it is built, and raises the version in `plugins/zunft/.claude-plugin/plugin.json`: Claude Code keeps an installed plugin under its version, so the repos running the loop pick the change up only with a new one. The next factory loop then runs on the new version before the next protocol change is built.
