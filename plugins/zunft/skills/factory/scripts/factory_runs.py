#!/usr/bin/env python3
"""Summarise factory runs from a project's Claude Code transcripts: skills, test-first order, findings, tokens.

Usage: factory_runs.py <~/.claude/projects/<project dir>> [--since YYYY-MM-DD]
"""

import json
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

TEST_FILE = re.compile(r"(\.spec\.|\.test\.|/tests?/|_test\.|/test_)")
TEST_RUN = re.compile(
    r"\b(vitest|jest|playwright|pytest|unittest|bun (run )?test|npm (run )?test|pnpm test|cargo test|go test)\b"
)
RED = re.compile(r"\b([1-9]\d* failed|FAIL\b|FAILED)")
SEVERITY = re.compile(r"^\s*(Critical|Important|Minor)\b", re.M)


def records(path):
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            yield json.loads(line)
        except ValueError:
            pass  # a run killed mid-write leaves a partial last line


def text(content):
    if isinstance(content, str):
        return content
    parts = []
    for b in content or []:
        c = b.get("content", b.get("text", ""))
        parts.append(c if isinstance(c, str) else " ".join(x.get("text", "") for x in c if isinstance(x, dict)))
    return "\n".join(parts)


def role(first_prompt):
    for marker, name in (
        ("You are the builder", "builder"),
        ("You review one change", "reviewer"),
        ("make exactly these edits", "note"),
    ):
        if marker in first_prompt:
            return name
    return "nested"


def agent(path):
    meta = path.with_suffix(".meta.json")
    a = {"desc": json.loads(meta.read_text()).get("description", "") if meta.exists() else path.stem}
    a.update(role=None, skills=[], tokens=0, src=0, src_after_red=0, runs=0, red=0, report="")
    last_run, pending, counted = None, set(), set()
    for r in records(path):
        msg = r.get("message") or {}
        if r.get("type") == "user":
            if a["role"] is None:
                a["role"] = role(text(msg.get("content")))
            for b in msg.get("content") if isinstance(msg.get("content"), list) else []:
                if b.get("type") == "tool_result" and b.get("tool_use_id") in pending:
                    last_run = "red" if b.get("is_error") or RED.search(text([b])) else "green"
                    a["runs"] += 1
                    a["red"] += last_run == "red"
            continue
        if r.get("type") != "assistant":
            continue
        # One answer is written as several records, each repeating the answer's usage: count it once.
        if msg.get("id") not in counted:
            counted.add(msg.get("id"))
            u = msg.get("usage") or {}
            a["tokens"] += u.get("output_tokens", 0) + u.get("cache_creation_input_tokens", 0)
        for b in msg.get("content", []):
            if b.get("type") != "tool_use":
                continue
            name, inp = b["name"], b.get("input", {})
            if name == "Skill":
                a["skills"].append(inp.get("skill", "?"))
            elif name == "SubagentHandback":
                a["report"] = json.dumps(inp).replace("\\n", "\n")
            elif name in ("Edit", "Write", "MultiEdit"):
                f = inp.get("file_path", "").replace("\\", "/")
                if not TEST_FILE.search(f) and "/.brain/" not in f:
                    a["src"] += 1
                    a["src_after_red"] += last_run == "red"
            elif name == "Bash" and TEST_RUN.search(inp.get("command", "")):
                pending.add(b["id"])
    return a


def lines_for(a):
    out = [
        f"  {a['role']}  {a['desc']}  ({a['tokens']} tokens)",
        f"    skills: {', '.join(a['skills']) or 'none'}",
    ]
    if a["role"] == "builder":
        out.append(
            f"    source edits after a red run: {a['src_after_red']}/{a['src']}; test runs: {a['runs']} ({a['red']} red)"
        )
    if a["role"] == "reviewer":
        sev = Counter(SEVERITY.findall(a["report"]))
        out.append(
            "    findings: "
            + (", ".join(f"{k} {sev[k]}" for k in ("Critical", "Important", "Minor") if sev[k]) or "none")
        )
    return out


def main(argv):
    project = Path(argv[0])
    since = datetime.fromisoformat(argv[argv.index("--since") + 1]).timestamp() if "--since" in argv else 0
    per_role = Counter()
    count = Counter()
    for session in sorted(project.glob("*.jsonl"), key=lambda p: p.stat().st_mtime):
        agents = sorted(
            (session.with_suffix("") / "subagents").glob("*.jsonl"),
            key=lambda p: p.stat().st_mtime,
        )
        if session.stat().st_mtime < since or not agents:
            continue
        print(session.stem)
        for p in agents:
            a = agent(p)
            per_role[a["role"]] += a["tokens"]
            count[a["role"]] += 1
            print("\n".join(lines_for(a)))
    print("tokens (output plus cache writes) per role:")
    for r, t in per_role.most_common():
        print(f"  {r}: {count[r]} agents, {t} tokens")


if __name__ == "__main__":
    main(sys.argv[1:])
