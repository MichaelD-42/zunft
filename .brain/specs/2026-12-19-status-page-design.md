# The status page shows a run at a glance (0.7.0)

Today's page lists the run, the queue, the backlog and the journal as text. It does not say how an item got to its step, what the reviewers found, what it cost, or which items need the user. The user settled the new page on 2026-12-19 from a clickable draft: branch `prototype/status-page`, `plugins/zunft/prototype/status-page.html`. The draft is throwaway with sample data; the page is written anew in `serve.ts`.

## The page

- **Top bar:** whether a run is going, paused or absent, and the usage of the five-hour and the weekly window, each with a mark at `usageThreshold`.
- **Top half:** backlog, queue and done, side by side, as cards. Each list scrolls on its own.
- **Bottom half:** the running item. On the left the flow chart, drawn from `STEPS` and `EDGES`: the current step is filled, and transitions taken are highlighted, with a count from the second time on. On the right one row per build with a field each for the builder, CI and every configured reviewer, then time and cost. Below it, the agent's latest message and tool call.
- **Done** holds the last ten finished items, stuck ones first, in red and with what the user can do next. An item that got stuck or took more than one build carries the label `Retro`.
- **Side panel:** a card or a field opens it. It shows the item's text and, per build, the builder's report, CI's output and each reviewer's findings. The full chat stays in the log files.
- **Look:** dark grey, colour only for status, and every colour also said in words. On a narrow window the running item comes first and the lists follow.

The page only displays. It stays on 127.0.0.1, writes nothing and is called the status page.

## Where the data comes from

- **Sessions:** the logs in `.zunft/state/log/<item>/` already hold each report, message, duration and cost.
- **Cost:** the sum over an item's sessions of the last `total_cost_usd` each session reported, grouped by `session_id`. The ship resumes the builder's session and its figure includes the build, so adding up log files counts the build twice. Measured on the 0.6.0 release run: 2.34 USD, the same as ccusage 20.0.34 reports for those three sessions. ccusage is therefore not called. A session reports its cost only when it ends; until then the field says so. The figure is the list price, not what a subscription pays.
- **New: `steps.jsonl`** in the item's log folder. The program appends one line per decision with the time, the step, the next step, CI's result with its output's tail, and the closing line when the item ends. It gives the transitions taken, the time, CI's results and the done list; the state file holds none of that history and goes when the item ends. Its text is masked like the session logs.

## Also fixed, as the page rests on it

- A request whose Host header is not the page's own address is refused.
- The queue comes from the configured tracker, not always from the local folder.
- A queue file removed while it is being read gives no error page.
- `serve` that cannot start prints `error: ...` instead of a stack trace.

## Not in scope

Buttons that pause, requeue or start anything; the cost of other Claude use on the machine; history beyond ten items; pull requests waiting for a merge, which come with 0.8.0.

## Done when

- A test holds the chart to `EDGES`, so a new transition cannot be missing from it.
- A test sums the cost of a build and a ship that share a session without counting the build twice.
- Item text, findings and messages that contain markup show as text.
- The page works by keyboard, and refreshing does not close an open side panel.
- A look at a real run shows the same builds, findings and cost as its logs.
