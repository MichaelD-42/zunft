#!/usr/bin/env python3
"""Check one factory tree against the seven safety invariants: one `<n> <stage or file>: <what>` line each, or `ok`.

The invariants read each stage's `x-brain.kind` and `x-brain.noProgressLimit`, never stage names. Exit 0 on ok,
1 on a violation, 2 when PyYAML is missing.
"""

import re
import sys
from collections import defaultdict
from pathlib import Path

try:
    import yaml
except ImportError:
    print("factory_check.py needs PyYAML: run it through uv run --with pyyaml python factory_check.py <factory dir>")
    sys.exit(2)

GRANTS = {"secrets", "networkPolicy", "mcpServers", "cloudProviders", "integrations", "runner", "model", "harness"}
PASS = "`status: pass`"
KINDS = ("build", "control", "note", "review", "ship")


def load(tree):
    """factory.yaml, with each stage's missing prompt read from stages/<name>.md, and {worker: frontmatter} from
    workers/<name>/worker.md."""
    factory = yaml.safe_load((tree / "factory.yaml").read_text(encoding="utf-8"))
    for name, stage in factory["blueprint"]["stages"].items():
        if "prompt" not in stage:
            stage["prompt"] = (tree / "stages" / f"{name}.md").read_text(encoding="utf-8")
    workers = {}
    for path in sorted((tree / "workers").glob("*/worker.md")):
        workers[path.parent.name] = yaml.safe_load(path.read_text(encoding="utf-8").split("---\n")[1])
    return factory, workers


def edges(node):
    """The (target, when) pairs of a stage or of start; an unconditional `to` has no when."""
    to = node["to"]
    return [(to, "")] if isinstance(to, str) else [(e["stage"], e.get("when", "")) for e in to]


def kinds(stages):
    """{kind: {stage names}} from each stage's x-brain.kind; an unknown kind is empty."""
    found = defaultdict(set)
    for name, stage in stages.items():
        found[stage["x-brain"].get("kind")].add(name)
    return found


def reach(stages, start, skip=()):
    """Every name reachable from `start` in one or more steps, never stepping into a stage in `skip`."""
    seen, todo = set(), [t for t, _ in edges(stages[start])]
    while todo:
        name = todo.pop()
        if name not in seen and name not in skip:
            seen.add(name)
            todo += [t for t, _ in edges(stages[name])] if name in stages else []
    return seen


def keys(data):
    """Every mapping key at any depth."""
    if isinstance(data, dict):
        return {*data, *(k for v in data.values() for k in keys(v))}
    return {k for v in data for k in keys(v)} if isinstance(data, list) else set()


def flow(stages, kind):
    """1: every stage reaches end or a note stage, and every cycle passes a limit stage that leads to a note stage."""
    exits = {*kind["note"], "end"}
    guards = {
        n for n, s in stages.items() if s["x-brain"].get("noProgressLimit") and {t for t, _ in edges(s)} & kind["note"]
    }
    out = []
    for name in stages:
        if stages[name]["x-brain"].get("kind") not in KINDS:
            out.append(
                f"1 {name}: x-brain.kind is {stages[name]['x-brain'].get('kind')!r}, not one of {', '.join(KINDS)}"
            )
        if name not in kind["note"] and not reach(stages, name) & exits:
            out.append(f"1 {name}: reaches neither end nor a note stage")
        if name not in guards and name in reach(stages, name, guards):
            out.append(f"1 {name}: in a cycle that passes no noProgressLimit stage leading to a note stage")
    return out


def roles(stages, kind):
    """2: no review stage runs on a worker that runs a build stage."""
    builders = {stages[n]["worker"] for n in kind["build"]}
    return [
        f"2 {name}: review stage runs on {stages[name]['worker']}, the worker of a build stage"
        for name in kind["review"]
        if stages[name]["worker"] in builders
    ]


def gating(stages, kind, start):
    """3: the suite gates the build stages: a build cycle leaves only on `status: pass` or for a note stage, and no
    build stage leads on toward review or ship without it; ship is reached only through review."""
    build = {n: stages[n] for n in kind["build"]}
    onward = {*kind["review"], *kind["ship"]}
    out = []
    for name, stage in build.items():
        cycle = {n for n in reach(build, name) if n in build and name in reach(build, n)}
        for target, when in edges(stage):
            leaves = cycle and target not in cycle and target not in kind["note"]
            ahead = target not in build and target in stages and {target, *reach(stages, target)} & onward
            if (leaves or ahead) and PASS not in when:
                out.append(f"3 {name}: exits to {target} on a when not naming {PASS}")
    unreviewed = reach({**stages, "start": start}, "start", kind["review"])
    out += [f"3 {n}: reachable from start without a review stage" for n in kind["ship"] & unreviewed]
    return out


def pushing(stages, kind):
    """4: only ship and note stages push; ship follows review and names CI before the push; note runs on note."""
    out = []
    for name, stage in stages.items():
        if name not in {*kind["ship"], *kind["note"]} and re.search(r"(?i)\bpush", stage["prompt"]):
            out.append(f"4 {name}: a {stage['x-brain'].get('kind')} stage pushes")
    for name in kind["ship"]:
        for other, s in stages.items():
            if name in {t for t, _ in edges(s)} and other not in kind["review"]:
                out.append(f"4 {name}: entered from {other}, which is not a review stage")
        if not re.search(r"\bCI\b.*\bpush", stages[name]["prompt"]):
            out.append(f"4 {name}: names no CI commands before the push")
    for name in kind["note"]:
        if stages[name]["worker"] != "note":
            out.append(f"4 {name}: note stage runs on {stages[name]['worker']}, not note")
    return out


def gates(blueprint):
    """5: no human gate on the blueprint or any stage."""
    places = {"blueprint": blueprint, **blueprint["stages"]}
    return [f"5 {name}: declares gates" for name, node in places.items() if "gates" in node]


def grants(factory, workers):
    """6: neither factory.yaml nor any worker grants secrets, network, tools, a runner or a model."""
    files = {"factory.yaml": factory, **{f"workers/{n}/worker.md": meta for n, meta in workers.items()}}
    return [f"6 {path}: declares {key}" for path, data in files.items() for key in sorted(keys(data) & GRANTS)]


def fields(stages, workers):
    """7: every field a when names as `<field>:` is declared in some worker's x-brain.report."""
    declared = {
        f for meta in workers.values() for req in meta.get("x-brain", {}).get("report", {}).values() for f in req
    }
    return [
        f"7 {name}: names `{field}:`, which no worker's x-brain.report declares"
        for name, stage in stages.items()
        for _, when in edges(stage)
        for field in re.findall(r"`([\w-]+):", when)
        if field not in declared
    ]


def violations(tree):
    factory, workers = load(tree)
    blueprint = factory["blueprint"]
    # A stage inherits the blueprint's worker, and a null x-brain is an empty one.
    stages = {
        n: {"worker": blueprint.get("worker"), **s, "x-brain": s.get("x-brain") or {}}
        for n, s in blueprint["stages"].items()
    }
    kind = kinds(stages)
    return sorted(
        set(
            flow(stages, kind)
            + roles(stages, kind)
            + gating(stages, kind, blueprint["start"])
            + pushing(stages, kind)
            + gates(blueprint)
            + grants(factory, workers)
            + fields(stages, workers)
        )
    )


found = violations(Path(sys.argv[1]))
print("\n".join(found) or "ok")
sys.exit(1 if found else 0)
