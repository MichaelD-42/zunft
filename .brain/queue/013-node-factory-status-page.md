# Node factory status page: `zunft serve` shows the run, queue, backlog and today's journal
kind: feature
done when: in plugins/zunft, `npm test` passes on Node 22.18 or later including `test/serve.test.ts`, and `node src/cli.ts serve --port 0` in this repo prints a 127.0.0.1 URL whose page lists the queue
spec: .brain/specs/2026-12-14-node-factory-design.md
plan: .brain/plans/2026-12-14-node-factory-status-page.md
source: backlog

A read-only local page for watching the Node factory, built on 011's state and queue parsers and 012's CLI.
- `node:http` only, bound to 127.0.0.1.
- `GET /` returns HTML that refreshes every 5 seconds, with no JavaScript. `GET /state.json` returns the same data as JSON.
- Any other method returns 405, any other path 404, and nothing is written.
- Every file text is HTML-escaped.

Open behaviour, settled:
- A malformed queue file is shown with its parse error, not hidden.
- With no state, the page shows an empty run section.
- With no `.zunft/`, `serve` exits 2.
- The page reads files fresh on every request and keeps no cache.

Not in scope: buttons or any write, authentication, serving beyond localhost, the band above the prompt.

Tests: `plugins/zunft/test/serve.test.ts`, which covers the data function over fixture files, HTTP fetches on port 0 (routes, escaping, 405 and 404, loopback address), and the CLI `serve` cases in `test/cli.test.ts`.
Tunable: none
