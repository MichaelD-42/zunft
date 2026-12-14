# Plan: Node factory status page

- **Spec:** `.brain/specs/2026-12-14-node-factory-design.md`, "Afterwards": status page.
- **Builds on:**
  - 011: `state.ts` with its parser, `queue.ts` with `parseItem`, and `config.ts`;
  - 012: `cli.ts`.
- **What it adds:** `node src/cli.ts serve [--port <n>]`, a read-only local page showing the current run, the queue, the open backlog and today's journal.

## Every place the change reaches

- **New:**
  - `plugins/zunft/src/serve.ts`
  - `plugins/zunft/test/serve.test.ts`
- **`plugins/zunft/src/cli.ts`:** add the `serve` command, and add it to the usage text.
- **`plugins/zunft/README.md`:** one line under "Node factory (preview)".
- **Untouched:** everything else. No new dependency.

## Constraints

- **Server.**
  - Built on `node:http` only.
  - Binds to `127.0.0.1`, never `0.0.0.0`.
  - Default port 4141. `--port 0` picks a free port and prints it.
- **Read-only.**
  - `GET /` returns HTML.
  - `GET /state.json` returns the same data as JSON.
  - Any other method returns 405.
  - Any other path returns 404.
  - Nothing writes to disk.
- **What it reads, on every request** (no cache, no watcher):
  - `.zunft/state/*.json`, through 011's `parseState`;
  - the lock file;
  - `.brain/queue/*.md`, through `parseItem`. A file that fails to parse is shown with its error, not dropped;
  - the open `- [ ]` lines of `.brain/backlog.md`;
  - the `## ` headings of `.brain/journal/<today>.md`.

  Today's date comes from an injected clock.
- **The page shows:**
  - each running or resumable item: name, step, round, fix round, denials, the last Beschau verdict, and the paused usage message if there is one;
  - the queue in pick order;
  - the backlog;
  - today's journal headings.

  The page reloads itself every 5 seconds with `<meta http-equiv="refresh">`; there is no JavaScript.
- **HTML-escaping:** every text taken from a file is escaped. Queue and backlog text is written by agents and people.
- **The repo root** is the directory `serve` runs in. It refuses with exit 2 if `.zunft/` is missing.

## Tasks, in order

1. **The data function.** `statusData(repo, clock)` returns the typed snapshot.
   - Tests in `test/serve.test.ts`, in a temp repo with state, queue, backlog and journal fixtures:
     - every field appears;
     - a malformed queue file shows its parse error;
     - with no state, the run section is empty.
2. **HTML and the server.**
   - Tests: start on port 0 and fetch over HTTP.
     - `/` has status 200, contains the item names and the refresh tag, and escapes a `<script>` in a backlog line;
     - `/state.json` matches `statusData`;
     - a POST returns 405;
     - an unknown path returns 404;
     - the server's address is `127.0.0.1`.
3. **CLI wiring.**
   - Tests, in `test/cli.test.ts`:
     - `serve` without `.zunft/` exits 2;
     - `serve --port 0` prints the URL.

## Review focus

- **No path traversal.** The server serves no files by path, only the two routes.
- **No request may write:** no state change, no lock.
- **A state file written while it's being read:** 011's writes are atomic (a rename), so `serve` reads either the old file or the new one, never a partial one. Check that `serve` doesn't read the temp file.
