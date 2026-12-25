# Site conclusion and comparison: plan

**Goal:** the site opens with one conclusion and lets a reader compare every setup with vanilla, job by job.

**Architecture:** `site/results.js` sets `globalThis.RESULTS`; `site/charts.js` draws from it into elements marked `data-versus` or `data-compare`. Static HTML stays the source for all text and tables. No packages, no build step.

**Spec:** `.brain/specs/2026-12-25-site-conclusion-design.md`. Built in one session, by hand, on `main`; nothing is pushed before the user has seen it.

## Constraints

- Pages open from disk: plain scripts, no modules, no fetch.
- Names as listed in the spec, the same on every page and in the README.
- First benchmark never enters `RESULTS`.
- The text of quotes, briefs and defects does not change, only setup names.

## Review focus

- Two setups without a common job (zunft and Vanilla + code review): the comparison says so instead of showing an empty table.
- The same setup in both selects: not selectable.
- Several jobs with the same value: every dot stays visible.
- No JavaScript: conclusion, table and reports still read complete.
- 390 pixels wide, dark mode: no clipped or overlapping label.

## Tasks

1. **Data.** Test `test/results.test.mjs` (`node --test test/`): per setup, cost, time, defects by severity, checks and mean quality in `RESULTS` match the tables in the two reports. Then `site/results.js`: `{setups: {id: {name, mark, color?}}, jobs: [{id, name, bench, of, runs: {id: {q, checks: [passed, all], d: [serious, broken, flaw], cost, min}}}]}`.
2. **Charts.** `site/charts.js` and styles in `report.css`. `data-versus="2 3"` draws the four panels for those benchmarks, `data-compare` the two selects and the table. Colours pass the palette check on `#fff` and `#141618`.
3. **Landing page.** Conclusion, setup table, both charts, four small cards.
4. **Reports.** Same opening block in all three, corrections, names, marks, scatter labels, total after quality, cost and time in the third.
5. **README, journal, and a look** at every page at 1280 and 390 pixels, light and dark, plus the comparison by keyboard.
