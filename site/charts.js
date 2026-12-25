// Draws the comparisons from results.js: every setup against vanilla, and any two setups side by side.
(() => {
  const { setups, jobs } = RESULTS;
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const money = (n) => "$" + n.toFixed(2);
  const time = (n) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")}`);
  const times = (n) => (n >= 9.95 ? n.toFixed(0) : n.toFixed(1)) + "×";
  const signed = (n, digits = 0) => (Number(n.toFixed(digits)) > 0 ? "+" : "") + n.toFixed(digits).replace("-", "−").replace(/^−(0(\.0)?)$/, "$1");
  const share = (job, run) => (run.q / job.of) * 100;
  const total = (pairs, side, key) => sum(pairs.map((p) => p[side][key]));

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const mark = (id) => {
    const span = el("span", { class: "tone", style: setups[id].color && `--tone:${setups[id].color}` });
    span.innerHTML = `<svg class="mark" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="${setups[id].mark}"${setups[id].dashed ? ' stroke-dasharray="3 3"' : ""}/></svg>`;
    return span;
  };

  // `at` places a job on the scale; `all` is the figure for all jobs together.
  const PANELS = [
    {
      title: "Quality", better: "Points of the maximum. Right of the line is better.", min: -12, max: 12, ticks: [-10, -5, 0, 5, 10], tick: (t) => signed(t),
      at: (p) => share(p.job, p.run) - share(p.job, p.base),
      all: (ps) => signed(sum(ps.map((p) => share(p.job, p.run) - share(p.job, p.base))) / ps.length, 1), allName: "on average",
      say: (p) => `${p.run.q} of ${p.job.of}, vanilla ${p.base.q}`,
    },
    {
      title: "Serious defects", better: "Wrong results or losses. Left of the line is better.", min: -3.6, max: 3.6, ticks: [-3, -2, -1, 0, 1, 2, 3], tick: (t) => signed(t),
      at: (p) => p.run.d[0] - p.base.d[0],
      all: (ps) => signed(sum(ps.map((p) => p.run.d[0] - p.base.d[0]))), allName: "in all",
      say: (p) => `${p.run.d[0]}, vanilla ${p.base.d[0]}`,
    },
    {
      title: "Cost", better: "Times vanilla’s cost. Left of the line is better.", log: true, min: 0.5, max: 12, ticks: [0.5, 1, 2, 5, 10], tick: (t) => t + "×",
      at: (p) => p.run.cost / p.base.cost,
      all: (ps) => times(total(ps, "run", "cost") / total(ps, "base", "cost")), allName: "in all",
      say: (p) => `${money(p.run.cost)}, vanilla ${money(p.base.cost)}`,
    },
    {
      title: "Working time", better: "Times vanilla’s time. Left of the line is better.", log: true, min: 0.5, max: 12, ticks: [0.5, 1, 2, 5, 10], tick: (t) => t + "×",
      at: (p) => p.run.min / p.base.min,
      all: (ps) => times(total(ps, "run", "min") / total(ps, "base", "min")), allName: "in all",
      say: (p) => `${time(p.run.min)}, vanilla ${time(p.base.min)}`,
    },
  ];

  const place = (panel, value) => {
    const f = panel.log ? Math.log : (x) => x;
    return ((f(value) - f(panel.min)) / (f(panel.max) - f(panel.min))) * 100;
  };

  // Dots that would touch go into the next lane: middle, above, below, and so on.
  const lanes = (dots) => {
    const taken = [];
    for (const dot of dots.sort((a, b) => a.x - b.x)) {
      let lane = 0;
      while (taken.some((t) => t.lane === lane && Math.abs(t.x - dot.x) < 4.5)) lane++;
      dot.lane = lane;
      taken.push(dot);
    }
    return dots;
  };

  const versus = (root) => {
    const benches = root.dataset.versus.split(" ").map(Number);
    const own = jobs.filter((j) => benches.includes(j.bench));
    const compared = Object.keys(setups).filter((id) => id !== "vanilla" && own.some((j) => j.runs[id]));
    for (const panel of PANELS) {
      const body = el("div", { class: "vs-rows" });
      for (const id of compared) {
        const pairs = own.filter((j) => j.runs[id]).map((job) => ({ job, run: job.runs[id], base: job.runs.vanilla }));
        const dots = lanes(pairs.map((p) => ({ p, x: place(panel, panel.at(p)) })));
        const all = panel.all(pairs);
        const strip = el("div", {
          class: "vs-strip", tabindex: 0, role: "img", style: `--lanes:${Math.max(...dots.map((d) => d.lane)) + 1}`,
          "aria-label": `${setups[id].name}, ${panel.title}: ${all} ${panel.allName}. ${pairs.map((p) => `${p.job.name}: ${panel.say(p)}`).join(". ")}`,
          "data-tip": pairs.map((p) => `${p.job.name}: ${panel.say(p)}`).join("\n"),
        });
        for (const t of panel.ticks) strip.append(el("i", { class: t === (panel.log ? 1 : 0) ? "vs-line zero" : "vs-line", style: `left:${place(panel, t)}%` }));
        for (const { p, x, lane } of dots) {
          const shift = Math.ceil(lane / 2) * (lane % 2 ? -1 : 1);
          strip.append(el("b", { class: p.job.bench === 2 ? "vs-dot hollow" : "vs-dot", style: `left:${x}%;--shift:${shift}`, "data-tip": `${setups[id].name}, ${p.job.name}: ${panel.say(p)}` }));
        }
        body.append(
          el("div", { class: "vs-row tone", style: setups[id].color && `--tone:${setups[id].color}` },
            el("span", { class: "name" }, mark(id), setups[id].name), strip, el("span", { class: "vs-all" }, all)));
      }
      const axis = el("div", { class: "vs-row vs-axis", "aria-hidden": "true" }, el("span"), el("div"), el("span", { class: "vs-all" }, panel.allName));
      for (const t of panel.ticks) axis.children[1].append(el("span", { style: `left:${place(panel, t)}%` }, panel.tick(t)));
      root.append(el("figure", { class: "vs" }, el("h3", {}, panel.title), el("p", { class: "note" }, panel.better), body, axis));
    }
  };

  const KINDS = [["s-major", "wrong result or loss"], ["s-function", "broken function"], ["s-flaw", "visible flaw"]];

  const compare = (root) => {
    const select = (label, value) => {
      const s = el("select", { "aria-label": label }, ...Object.entries(setups).map(([id, { name }]) => el("option", { value: id }, name)));
      s.value = value;
      return s;
    };
    const picks = [select("First setup", "vanilla"), select("Second setup", "superpowers")];
    const out = el("div", { "aria-live": "polite" });

    const cell = (ids, values, parts, label) => {
      const most = Math.max(...values) || 1;
      const td = el("td");
      ids.forEach((id, i) => {
        const bar = el("span", { class: "cp-bar" });
        for (const [cls, n, tip] of parts(i)) if (n) bar.append(el("i", { class: cls, style: `width:${(n / most) * 100}%`, "data-tip": tip && `${setups[id].name}: ${tip}` }));
        td.append(el("div", { class: "cp-line tone", style: setups[id].color && `--tone:${setups[id].color}` }, mark(id), el("span", { class: "sr" }, setups[id].name + ": "), bar, el("b", {}, label(i))));
      });
      return td;
    };
    const row = (name, note, ids, runs) => {
      const checks = runs.map((r) => (r.checks[0] / r.checks[1]) * 100);
      const plain = (values) => (i) => [["cp-fill", values[i]]];
      return el("tr", {},
        el("th", { scope: "row" }, name, el("span", { class: "k" }, note)),
        cell(ids, [100], plain(checks), (i) => runs[i].checks.join(" of ")),
        cell(ids, runs.map((r) => sum(r.d)), (i) => KINDS.map(([cls, kind], k) => [cls, runs[i].d[k], `${runs[i].d[k]} ${kind}`]), (i) => runs[i].d.join(" / ")),
        cell(ids, runs.map((r) => r.cost), plain(runs.map((r) => r.cost)), (i) => money(runs[i].cost)),
        cell(ids, runs.map((r) => r.min), plain(runs.map((r) => r.min)), (i) => time(runs[i].min)));
    };
    const draw = () => {
      const ids = picks.map((s) => s.value);
      picks.forEach((s, i) => [...s.options].forEach((o) => (o.disabled = o.value === ids[1 - i])));
      const both = jobs.filter((j) => ids.every((id) => j.runs[id]));
      if (!both.length) return out.replaceChildren(el("p", { class: "cp-none" }, `${setups[ids[0]].name} and ${setups[ids[1]].name} never did the same job, so there is nothing to compare.`));
      const all = ids.map((id) => {
        const runs = both.map((j) => j.runs[id]);
        return {
          checks: [0, 1].map((k) => sum(runs.map((r) => r.checks[k]))), d: [0, 1, 2].map((k) => sum(runs.map((r) => r.d[k]))),
          cost: sum(runs.map((r) => r.cost)), min: sum(runs.map((r) => r.min)),
        };
      });
      const head = el("tr", {}, ...["Job", "Checks passed", "Defects", "Cost", "Working time"].map((h) => el("th", { scope: "col" }, h)));
      out.replaceChildren(el("div", { class: "scroll", tabindex: 0, role: "region", "aria-label": "Two setups, job by job" },
        el("table", { class: "cp" }, el("thead", {}, head), el("tbody", {},
          row(both.length === 1 ? "The one job both did" : `All ${both.length} jobs`, "together", ids, all),
          ...both.map((j) => row(j.name, j.bench === 2 ? "second benchmark" : "third benchmark", ids, ids.map((id) => j.runs[id])))))));
    };
    picks.forEach((s) => s.addEventListener("change", draw));
    root.append(el("div", { class: "cp-picks" }, picks[0], el("span", {}, "against"), picks[1]), out);
    draw();
  };

  document.querySelectorAll("[data-versus]").forEach(versus);
  document.querySelectorAll("[data-compare]").forEach(compare);
})();
