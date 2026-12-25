// The numbers behind the charts must be the ones the reports publish.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), "utf8");
(0, eval)(read("results.js"));
const { setups, jobs } = globalThis.RESULTS;

const text = (html) => html.replace(/<br>/g, " ").replace(/<[^>]+>/g, "").trim();
const rows = (table) =>
  [...table.matchAll(/<tr>(.*?)<\/tr>/gs)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map((c) => text(c[1])));
const tables = (page) => [...page.matchAll(/<table[^>]*>(.*?)<\/table>/gs)].map((t) => ({ html: t[0], rows: rows(t[1]) }));
const minutes = (s) => (s.includes("h") ? s.split("h").reduce((h, m) => Number(h) * 60 + Number(m)) : parseInt(s));
const id = (name) => Object.keys(setups).find((k) => setups[k].name === name);
const sum = (list) => list.reduce((a, b) => a + b, 0);

const pages = { 2: tables(read("three-builds/index.html")), 3: tables(read("bigger-jobs/index.html")) };
const inBench = (bench) => jobs.filter((j) => j.bench === bench);

for (const bench of [2, 3]) {
  // Per job: the table with the costs, then the matrix of defects tried on every version.
  const results = pages[bench].filter((t) => t.rows[0].at(-1) === (bench === 2 ? "Time" : "Points") && t.rows[0][1].startsWith("Checks") && !t.html.includes("lead"));
  const matrices = pages[bench].filter((t) => t.html.includes("matrix"));
  inBench(bench).forEach((job, n) => {
    test(`benchmark ${bench}, ${job.name}: cost, time and checks as published`, () => {
      const [head, ...body] = results[n].rows;
      assert.equal(body.length, Object.keys(job.runs).length);
      for (const row of body) {
        const run = job.runs[id(row[0])];
        assert.equal(run.cost, Number(row[head.indexOf("Cost")].slice(1)), row[0]);
        assert.equal(run.min, minutes(row[head.indexOf("Time")]), row[0]);
        const checks = bench === 3 ? row[1].split(" of ").map(Number) : [(Number(row[1]) / 40) * run.checks[1], run.checks[1]];
        assert.deepEqual(run.checks, checks, row[0]);
      }
    });
    test(`benchmark ${bench}, ${job.name}: defects as in the matrix`, () => {
      const [head, ...body] = matrices[n].rows;
      const kinds = ["Wrong result or loss", "Broken function", "Visible flaw"];
      head.slice(1).forEach((name, i) => {
        const count = kinds.map((k) => body.filter((r) => r[0].startsWith(k) && r[i + 1] === "yes").length);
        assert.deepEqual(job.runs[id(name)].d, count, name);
      });
    });
  });
}

test("benchmark 3: mean quality, cost and defects match the overall table", () => {
  const byJob = pages[3].find((t) => t.rows[0].includes("Mean"));
  const overall = pages[3].find((t) => t.html.includes("lead"));
  for (const row of byJob.rows.slice(1)) {
    const runs = inBench(3).map((j) => j.runs[id(row[0])]);
    const quality = Number(row[byJob.rows[0].indexOf("Quality of 75")]);
    assert.ok(Math.abs(sum(runs.map((r) => r.q)) / 5 - quality) <= 0.15, row[0]);
    const all = overall.rows.find((r) => r[0] === row[0]);
    assert.equal(sum(runs.map((r) => r.cost)).toFixed(2), all[overall.rows[0].indexOf("Cost")].slice(1));
    assert.equal([0, 1, 2].map((k) => sum(runs.map((r) => r.d[k]))).join(" / "), all[overall.rows[0].indexOf("Defects")]);
  }
});

test("benchmark 2: quality with every bug tried on every copy matches the planning table", () => {
  const plan = pages[2].find((t) => t.rows[0][5]?.startsWith("Design"));
  for (const row of plan.rows.slice(1))
    inBench(2).forEach((job, i) => assert.ok(Math.abs(job.runs[id(row[0])].q - Number(row[i + 1])) <= 0.06, `${row[0]}, ${job.name}`));
});
