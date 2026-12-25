# zunft

Benchmarks of ways of working with Claude Code: the same starting model and the same job, with a different way of working each time, judged blind. [The site](https://michaeld-42.github.io/zunft/) has the conclusion, compares every setup job by job and links the reports.

**Use plain Claude Code by default.** All three benchmarks point the same way: the full workflows cost several times as much, and none was clearly better. Over the eight jobs of the second and third benchmark:

| Setup | Cost | Working time | Serious defects | All defects |
|---|---:|---:|---:|---:|
| Claude Code without plugins | $30 | 2 h 23 | 23 | 73 |
| [superpowers](https://github.com/obra/superpowers) | $138 | 11 h 20 | 17 | 67 |
| [Pocock's skills](https://github.com/mattpocock/skills) | $178 | 16 h 23 | 21 | 63 |

superpowers left fewer serious defects, but half of that lead comes from one job, and in the second benchmark it did as well without its process. Every setup ran once per job, so cost and time are sure and small gaps in quality are not.

## Benchmarks

### Five bigger jobs, four ways of working

From 22 to 24 December 2026 Claude Code did five jobs in [klappe](https://github.com/MichaelD-42/klappe), four of them large: two features, a refactoring, a faster start and two planted bugs. [The report](https://michaeld-42.github.io/zunft/bigger-jobs/) has every rating, defect and judge's comment.

| Setup | Hidden checks | Serious defects | All defects | Cost | Time |
|---|---:|---:|---:|---:|---:|
| Claude Code without plugins | 138 of 141 | 11 | 56 | $26.37 | 2 h 08 |
| The same, with Claude Code's own code review on top | 132 of 141 | 10 | 51 | $43.16 | 3 h 56 |
| superpowers | 132 of 141 | 8 | 42 | $119.64 | 10 h 12 |
| Pocock's skills, whole flow | 136 of 141 | 11 | 45 | $156.15 | 15 h 08 |

### Three small builds, nine ways of working

On 20 December 2026 Claude Code did three small jobs once with each way of working: a finance dashboard, a command-line tool that sorts files, and five bug fixes in [klappe](https://github.com/MichaelD-42/klappe). [The report](https://michaeld-42.github.io/zunft/three-builds/) has the points, the dashboards and every confirmed bug tried on every copy.

The setups cost between $3.94 and $22.16 for all three jobs, while their quality lay within a few points. The cheap direct setups came out on top. superpowers ran twice: once skipping its process, once with its written design, plan, driven execution and review. The full process cost $18.03 instead of $4.21, took 67 minutes instead of 15, and ended about 3 of 70 quality points lower, which is within the noise of single runs. In one of its three full runs superpowers had Sonnet 5.5 write the code; everywhere else Opus 5.5 did.

### Five ways to build one dashboard

On 19 December 2026 Claude Code built the same dashboard five times, from one prompt, one spreadsheet and one model (Claude Opus 5.5). [The full report](https://michaeld-42.github.io/zunft/one-dashboard/) shows every dashboard, the points, the bugs and where the time went.

![The five dashboards: superpowers, vanilla, pocock with questions only, pocock-flow, zunft](site/img/overview.webp)

| Method | Overall | Quality | Cost | Tokens | Claude worked | Your inputs | Blind rating | Outcome |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Claude Code without plugins | 85 | 79 | $6.96 | 5.9 M | 17 min | 2 | 8 of 10 | finished |
| [superpowers](https://github.com/obra/superpowers) with [ponytail](https://github.com/DietrichGebert/ponytail) | 80 | 82 | $17.46 | 19.5 M | 37 min | 9 | 9 of 10 | finished |
| Pocock's questions, then straight to code | 71 | 59 | $6.50 | 8.9 M | 15 min | 6 | 4 of 10 | finished |
| [Pocock's skills](https://github.com/mattpocock/skills), whole flow | 68 | 86 | $55.50 | 61.8 M | 1 h 40 | 25 | 2 of 10 | finished |
| zunft 0.6.0 | 60 | 75 | $63.12 | 99.7 M | 1 h 52 | 10 | 3 of 10 | stuck twice |

Overall is 70 % quality, 20 % cost and 10 % working time; cost and time are scored in fixed categories, such as up to $10 or up to 20 minutes for full marks. Weights and limits were set after the results were known, and they decide the order: on quality alone, the whole Pocock flow leads. There, a lead under 10 points counts as a draw, so it is level with superpowers and with Claude Code without plugins.

Pocock's questions alone lost 20 points at once: one empty cell in a spreadsheet the program had never seen stops its build. With that cell filled it would reach 84, almost level with the plain run.

Tokens are input, output and cache together; more than nine in ten are cache reads, which cost a fraction of the rest.

zunft came last overall: its two reviewers found something new after each of eight builds, and it never shipped by itself. For one small new project, the test gives no reason to use it. It did not test what zunft is made for, a queue of many small tickets worked off unattended.

The number of tests and their coverage say little about how good they are, so small mistakes were planted in each program, one at a time, and its own tests ran on each. Only zunft tests the page itself:

| Method | Tests | Coverage | Caught in the calculations | Caught in the page's code |
|---|---:|---:|---:|---:|
| Pocock, whole flow | 149 | 99.9 % | 86 % | 0 % |
| zunft | 174 | 99 % | 84 % | 38 % |
| superpowers | 57 | 98 % | 78 % | 0 % |
| Pocock, questions only | 51 | 96 % | 64 % | 0 % |
| No plugins | 36 | 99 % | 46 % | 0 % |

Working time in minutes. The first three columns are the model thinking and writing, tool calls are waiting for commands, files and tests:

| Method | Refine | Implement | Review | Tool calls |
|---|---:|---:|---:|---:|
| Pocock, whole flow | 6.4 | 58.6 | 12.2 | 22.8 |
| superpowers | 12.4 | 13.7 | 7.1 | 4.0 |
| No plugins | 3.1 | 11.8 | none | 2.2 |
| Pocock, questions only | 3.3 | 10.4 | none | 0.9 |
| zunft | 8.1 | 53.5 | 34.5 | 16.4 |

**How it was judged.** Right numbers 40 (half on the known spreadsheet, half on a hidden one), requirements 25, bugs 15, build and tests from a fresh clone 5, planted mistakes the tests catch 5, design 10 (half one person's blind rating, half a style review by three Claude sessions with the rules of [impeccable](https://github.com/pbakaus/impeccable)). Fresh Claude sessions judged pages that carried only a letter, and a second session tried to disprove every bug. The first version of the points was fixed before the first line of code; the hidden spreadsheet, the style review and the planted mistakes were added after its results were known. The report shows both scores, and which skills each run used in which order.

**What limits it.** Each method ran once, on one small new project, and zunft's author ran the test. The [report](https://michaeld-42.github.io/zunft/one-dashboard/#limits) lists the rest.

## zunft, retired

zunft was a software factory for Claude Code, built here from 12 to 20 December 2026: you refined backlog items with Claude, and a Node program built, reviewed and shipped each one without asking. It ran in the first two benchmarks and came last in both, in the second one level with superpowers: its reviews cost more than its builds and kept sending finished work back. It is no longer offered. [A page on the site](https://michaeld-42.github.io/zunft/zunft/) shows how it worked, and the code is kept at the tag [`zunft-final`](https://github.com/MichaelD-42/zunft/tree/zunft-final).

If you installed it, the next update of the `zunft` marketplace removes the plugin. To remove it now:

```
/plugin uninstall zunft@zunft
/plugin marketplace remove zunft
```

## Repo layout

- [`site/`](site/): the reports, static HTML with their pictures and font, and `results.js` with the numbers the charts draw, published with GitHub Pages on each push to `main` that changes `site/`.
- [`test/`](test/): holds those numbers against the tables in the reports, with `node --test test/`.
- [`.brain/`](.brain/): decisions, glossary and journal from building zunft and running the benchmarks.

The spreadsheet of the first benchmark, its session logs and its judges' files hold a household's private data and are not in this repo; the pictures show an invented household.

## License

MIT, see [LICENSE](LICENSE).
