#!/bin/sh
# Mutation-test the plugin's scripts with cosmic-ray in a throwaway copy of the tracked files; `all` tests every line, not only those changed since origin/main.
# A copy, because cosmic-ray rewrites the files it mutates and a mutant can write outside a test's temp dir.
set -eu
cd "$(git rev-parse --show-toplevel)"
# The copy holds only tracked files, so an untracked or modified script would be skipped or break cosmic-ray init.
dirty=$(git status --porcelain -- plugins/zunft/skills)
if [ -n "$dirty" ]; then
	printf '%s\n' "$dirty" | sed 's/$/: commit or stash first/' >&2
	exit 1
fi
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
git ls-files -z | tar --null -T - -cf - | tar -xf - -C "$copy"
uv run --locked cosmic-ray init pyproject.toml "$copy/session.sqlite"
[ "${1:-}" = all ] || uv run --locked cr-filter-git --config pyproject.toml "$copy/session.sqlite" # git diff needs the repo
cd "$copy"
uv run --locked cr-filter-pragma session.sqlite # skips a line marked `# pragma: no mutate`, which names why its mutants change nothing
uv run --locked cosmic-ray baseline pyproject.toml # a suite that already fails would count every mutant killed
uv run --locked cosmic-ray exec pyproject.toml session.sqlite
uv run --locked cr-report session.sqlite --no-show-pending
