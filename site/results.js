// Every number the charts draw, once. test/results.test.mjs holds it against the tables in the reports.
// q: quality points of `of`. Benchmark 2 counts them with every bug tried on every copy;
// benchmark 3 publishes only totals per job, so q is the total minus the points for cost and time.
// d: defects as [wrong result or loss, broken function, visible flaw]. cost in dollars, min in minutes.
globalThis.RESULTS = {
  setups: {
    vanilla: { name: "Vanilla", mark: "M12 3V21M7 12H17", color: "var(--c-vanilla)" },
    review: { name: "Vanilla + code review", mark: "M9 3V21M4 12H14M14 18L17 21L22 15", color: "var(--c-review)" },
    superpowers: { name: "superpowers", mark: "M12 3V21M6 21L12 15L18 21", color: "var(--c-superpowers)" },
    pocock: { name: "Pocock", mark: "M12 21V10M5 3L12 10L19 3M7 21H17M7 15H17", color: "var(--c-pocock)" },
    builtin: { name: "Built-in skills", mark: "M12 3V21M7 9H17M7 15H17" },
    osmani: { name: "Osmani", mark: "M12 3L20 12L12 21L4 12Z" },
    ponytail: { name: "superpowers + ponytail", mark: "M12 3V21M6 9H18M6 21L12 15L18 21" },
    superpowersSkipped: { name: "superpowers, skipped", mark: "M12 3V21M6 21L12 15L18 21", dashed: true },
    ponytailSkipped: { name: "superpowers + ponytail, skipped", mark: "M12 3V21M6 9H18M6 21L12 15L18 21", dashed: true },
    zunft: { name: "zunft", mark: "M5 4H19L5 20H19M9 12H15" },
  },
  jobs: [
    { id: "finance", name: "Finance dashboard", bench: 2, of: 70, runs: {
      vanilla: { q: 52, checks: [19, 20], d: [6, 0, 2], cost: 1.46, min: 5 },
      superpowers: { q: 47.8, checks: [18, 20], d: [4, 4, 5], cost: 5.17, min: 16 },
      pocock: { q: 52, checks: [19, 20], d: [5, 0, 3], cost: 10.08, min: 31 },
      builtin: { q: 52, checks: [19, 20], d: [6, 1, 0], cost: 5.13, min: 12 },
      osmani: { q: 51.3, checks: [19, 20], d: [5, 0, 3], cost: 4.9, min: 17 },
      ponytail: { q: 45.8, checks: [17, 20], d: [6, 2, 7], cost: 3.75, min: 12 },
      superpowersSkipped: { q: 49.3, checks: [18, 20], d: [5, 1, 1], cost: 1.56, min: 5 },
      ponytailSkipped: { q: 51.5, checks: [19, 20], d: [6, 0, 1], cost: 1.34, min: 4 },
      zunft: { q: 50.5, checks: [19, 20], d: [5, 1, 3], cost: 6.19, min: 17 },
    } },
    { id: "sorter", name: "File sorter", bench: 2, of: 70, runs: {
      vanilla: { q: 54, checks: [20, 20], d: [3, 0, 0], cost: 1.07, min: 4 },
      superpowers: { q: 53, checks: [20, 20], d: [3, 3, 2], cost: 7.81, min: 32 },
      pocock: { q: 56, checks: [20, 20], d: [2, 1, 1], cost: 9.44, min: 34 },
      builtin: { q: 59, checks: [20, 20], d: [2, 0, 0], cost: 3.7, min: 18 },
      osmani: { q: 58, checks: [20, 20], d: [2, 0, 1], cost: 4.44, min: 27 },
      ponytail: { q: 50.5, checks: [20, 20], d: [4, 3, 3], cost: 2.97, min: 10 },
      superpowersSkipped: { q: 58, checks: [20, 20], d: [2, 0, 0], cost: 0.96, min: 4 },
      ponytailSkipped: { q: 52.5, checks: [20, 20], d: [3, 1, 1], cost: 0.72, min: 3 },
      zunft: { q: 51, checks: [20, 20], d: [4, 2, 2], cost: 6.44, min: 19 },
    } },
    { id: "klappe", name: "klappe fix", bench: 2, of: 70, runs: {
      vanilla: { q: 52.5, checks: [10, 10], d: [3, 1, 2], cost: 1.51, min: 6 },
      superpowers: { q: 51, checks: [9, 10], d: [2, 0, 2], cost: 5.05, min: 19 },
      pocock: { q: 52, checks: [10, 10], d: [3, 3, 0], cost: 2.64, min: 9 },
      builtin: { q: 52, checks: [10, 10], d: [2, 1, 2], cost: 5.82, min: 19 },
      osmani: { q: 55.5, checks: [10, 10], d: [1, 2, 2], cost: 3.68, min: 36 },
      ponytail: { q: 54.3, checks: [10, 10], d: [2, 4, 1], cost: 3.49, min: 20 },
      superpowersSkipped: { q: 54, checks: [10, 10], d: [2, 1, 2], cost: 1.69, min: 6 },
      ponytailSkipped: { q: 55.5, checks: [10, 10], d: [2, 1, 2], cost: 1.88, min: 6 },
      zunft: { q: 48.5, checks: [9, 10], d: [2, 2, 2], cost: 6.3, min: 41 },
    } },
    { id: "models", name: "3D models", bench: 3, of: 75, runs: {
      vanilla: { q: 47.2, checks: [38, 41], d: [2, 5, 12], cost: 7.97, min: 52 },
      review: { q: 47.3, checks: [38, 41], d: [3, 3, 11], cost: 12.84, min: 94 },
      superpowers: { q: 45.9, checks: [36, 41], d: [2, 2, 7], cost: 40.31, min: 211 },
      pocock: { q: 48.2, checks: [38, 41], d: [3, 2, 6], cost: 49.1, min: 311 },
    } },
    { id: "detours", name: "Detours", bench: 3, of: 75, runs: {
      vanilla: { q: 56, checks: [44, 44], d: [2, 6, 10], cost: 6.04, min: 23 },
      review: { q: 56.5, checks: [44, 44], d: [2, 6, 9], cost: 9.47, min: 46 },
      superpowers: { q: 54.3, checks: [40, 44], d: [2, 4, 9], cost: 26.54, min: 144 },
      pocock: { q: 53.6, checks: [42, 44], d: [2, 8, 8], cost: 42.19, min: 186 },
    } },
    { id: "charts", name: "Charts", bench: 3, of: 75, runs: {
      vanilla: { q: 68, checks: [29, 29], d: [0, 1, 3], cost: 5.09, min: 19 },
      review: { q: 61.3, checks: [23, 29], d: [0, 2, 2], cost: 8.47, min: 36 },
      superpowers: { q: 65, checks: [29, 29], d: [0, 1, 4], cost: 18.81, min: 63 },
      pocock: { q: 66.5, checks: [29, 29], d: [0, 1, 2], cost: 33.78, min: 129 },
    } },
    { id: "start", name: "Faster start", bench: 3, of: 75, runs: {
      vanilla: { q: 56.5, checks: [15, 15], d: [7, 3, 3], cost: 5.61, min: 28 },
      review: { q: 57, checks: [15, 15], d: [5, 3, 4], cost: 9.18, min: 46 },
      superpowers: { q: 54, checks: [15, 15], d: [4, 2, 3], cost: 32.78, min: 190 },
      pocock: { q: 55, checks: [15, 15], d: [6, 3, 2], cost: 29.58, min: 257 },
    } },
    { id: "bugs", name: "Planted bugs", bench: 3, of: 75, runs: {
      vanilla: { q: 70, checks: [12, 12], d: [0, 0, 2], cost: 1.66, min: 6 },
      review: { q: 70.2, checks: [12, 12], d: [0, 0, 1], cost: 3.2, min: 15 },
      superpowers: { q: 69, checks: [12, 12], d: [0, 0, 2], cost: 1.2, min: 5 },
      pocock: { q: 70.6, checks: [12, 12], d: [0, 0, 2], cost: 1.5, min: 26 },
    } },
  ],
};
