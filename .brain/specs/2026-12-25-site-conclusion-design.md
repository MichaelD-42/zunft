# The site states one conclusion and compares every setup with vanilla

Approved by the user on 2026-12-25. The scope is decided: rework the site with the existing data, no new benchmark runs.

## Why

The three reports each hold a verdict, but nothing says what they mean together. The charts show one benchmark at a time, and the ones on quality look level or have labels struck through. A reader should learn within one screen which setup to use, and then be able to check it job by job.

## The landing page, from top to bottom

1. **Conclusion** as the headline: use plain Claude Code by default; the full workflows cost 4.5 to 6 times as much without a dependable gain in quality.
2. **Which setup when**, a table with a recommendation, its evidence and how sure we are:
   - Any job: vanilla. Cost and time: sure. Quality level: likely, one run per job.
   - A brief with open wishes: make it ask first. Thin, one job shows it.
   - A deep change where a serious defect is expensive: superpowers is worth a try. Thin, half of its lead comes from one job, and in the second benchmark the run without its process had as few serious defects.
   - A review on top: only with the checks for untouched behaviour run again. Thin, one job.
3. **Every setup against vanilla**, the main chart. One row per setup, one dot per job, vanilla as the zero line. Four panels: quality, serious defects, cost, time. Cost and time are multiples on a log scale. Filled dots are the third benchmark, hollow ones the second. A dot's tooltip names the job and both values.
4. **Compare two setups**: two selects, vanilla and superpowers at first. For each job both ran, it shows checks passed, defects by severity, cost and time side by side. Only jobs both ran are listed.
5. The three report cards and the zunft page, as today but smaller, each with its finding as the title.

## The reports

- All open the same way: finding, recommendation, how sure we are, then the results. The first report gets a finding as its headline; the second gets a recommendation.
- Third report: the three bar panels become the main chart limited to its five jobs. Defects stay stacked by severity. The total moves below quality, cost and time.
- Second report: the scatter keeps its form, gets labels no line runs through, and says that its axis starts at 45.
- Judges' quotes and defect tables stay in full, folded, after the results.

## Corrections

- "Points agreed before the first run" goes from the landing page and the README for the first benchmark, whose overall weights came after the results.
- The README gets the third benchmark and the shared conclusion.
- "Leads on quality by 4.7 points" becomes: over vanilla; 3.3 over Pocock.
- "More than three hours and $30" on the faster start is the whole run. The extra over vanilla is 2 h 42 and $27.
- The third report says next to its quality figures that checks sit at 94 to 98 % for all and defect points at zero in three of five jobs, so level points do not prove level quality.

## Names, marks and colours

One name everywhere: Vanilla, Vanilla + code review, Built-in skills, superpowers, superpowers + ponytail, both of those "skipped", Osmani, Pocock, Pocock questions only, zunft. In the first report "superpowers" becomes "superpowers + ponytail" and "pocock-flow" becomes "Pocock". Built-in skills and Vanilla + code review look the same today and get different marks.

Vanilla, Vanilla + code review, superpowers and Pocock get a fixed colour each; the others are grey with their mark. Every coloured mark also has its name beside it. The colours must pass the palette check in light and dark.

## Data

- `site/results.js` holds every number the new charts use, once: per setup and job the checks, defects by severity, quality, cost and time. A plain script, so the pages also open from disk.
- `site/charts.js` draws the main chart and the comparison from it. The tables in the HTML stay, so nothing is lost without JavaScript.
- Quality is shown as a share of its maximum, because the second benchmark counts to 70 and the third to 75. The second uses the values with every defect tried on every copy.
- Quality per job in the third benchmark is points minus cost and time points, worked out from the published formula. The page says so.
- The first benchmark stays out of the combined charts: its defects were counted differently.

## Approaches

- **One data file and a small script (chosen).** One place for the numbers, and the comparison needs a script anyway. Costs about one more file to load.
- A build step that writes finished SVG into the pages. No script needed for the main chart, but a new tool to run before each publish.
- SVG by hand, as today. Nothing new, but every number is typed several times, which is how the reports drifted apart.

## Not part of this

New runs, new judging, changed scores, a new look for the site, and the zunft page beyond its card.

## Done when

- A check recomputes the totals in `results.js` and they match the published tables: cost, time, defects and mean quality per setup.
- Each correction above is on the page, and no page or README line contradicts another on names, dates or numbers.
- Screenshots at 1280 and 390 pixels, light and dark, show no overlapping or clipped label, and the comparison works by keyboard.
