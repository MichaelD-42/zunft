import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/work/scripts/factory_runs.py"


def user(text):
    return {"type": "user", "message": {"content": text}}


def tool(name, id_="t", out_tokens=10, msg_id=None, **inp):
    return {
        "type": "assistant",
        "message": {
            "id": msg_id or f"msg-{id_}-{name}",
            "content": [{"type": "tool_use", "id": id_, "name": name, "input": inp}],
            "usage": {"output_tokens": out_tokens},
        },
    }


def assistant(msg_id, blocks, **usage):
    return {"type": "assistant", "message": {"id": msg_id, "content": blocks, "usage": usage}}


def use(name, **inp):
    return {"type": "tool_use", "id": name, "name": name, "input": inp}


def result(id_, text, error=False):
    return {
        "type": "user",
        "message": {
            "content": [
                {
                    "type": "tool_result",
                    "tool_use_id": id_,
                    "content": text,
                    "is_error": error,
                }
            ]
        },
    }


class FactoryRunsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.project = Path(self.tmp.name)
        self.subagents = self.project / "s1" / "subagents"
        self.subagents.mkdir(parents=True)
        (self.project / "s1.jsonl").write_text("")

    def tearDown(self):
        self.tmp.cleanup()

    def agent(self, name, description, records):
        (self.subagents / f"{name}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
        (self.subagents / f"{name}.meta.json").write_text(json.dumps({"description": description}))

    def report(self, *args):
        r = subprocess.run(
            [sys.executable, str(SCRIPT), str(self.project), *args],
            capture_output=True,
            text=True,
            timeout=30,
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_builder_skills_and_red_before_source(self):
        self.agent(
            "agent-b",
            "Build item 001",
            [
                user("You are the builder for one factory queue item."),
                tool("Skill", skill="mattpocock-skills:tdd"),
                tool("Edit", file_path="/w/src/calc.test.ts"),
                tool("Bash", id_="r1", command="bun run vitest run src/calc.test.ts"),
                result("r1", "Tests  1 failed | 4 passed", error=True),
                tool("Edit", file_path="/w/src/calc.ts"),
                tool("Bash", id_="r2", command="bun run vitest run"),
                result("r2", "Tests  5 passed"),
                tool("Edit", file_path="/w/src/other.ts"),
            ],
        )
        out = self.report()
        self.assertIn("builder  Build item 001", out)
        self.assertIn("skills: mattpocock-skills:tdd", out)
        self.assertIn("source edits after a red run: 1/2", out)
        self.assertIn("test runs: 2 (1 red)", out)

    def test_reviewer_findings_by_severity(self):
        handback = "findings:\n  Important a.ts:3 x\n  Minor b.ts:4 y\n  Minor c.ts:5 z\n  worktree: /w"
        self.agent(
            "agent-r",
            "Review: ponytail-review",
            [
                user("You review one change. Change no file."),
                tool("Skill", skill="ponytail:ponytail-review"),
                tool("SubagentHandback", report=handback),
            ],
        )
        out = self.report()
        self.assertIn("reviewer  Review: ponytail-review", out)
        self.assertIn("findings: Important 1, Minor 2", out)

    def test_fix_check_findings_with_scope_tags_by_severity(self):
        handback = (
            "findings:\n  Important fix: breaks the done-when a.ts:3 x\n  Minor follow-up b.ts:4 y\n"
            "  Critical fix: breaks the spec c.ts:5 z\n  worktree: /w"
        )
        self.agent(
            "agent-r",
            "Fix check: code-review",
            [
                user("You review one change. Change no file. This is a fix check."),
                tool("Skill", skill="code-review"),
                tool("SubagentHandback", report=handback),
            ],
        )
        self.assertIn("findings: Critical 1, Important 1, Minor 1", self.report())

    def test_tokens_per_role(self):
        self.agent(
            "agent-n",
            "Note",
            [
                user("Run git fetch origin. make exactly these edits: x"),
                tool("Bash", out_tokens=1234, command="git push"),
            ],
        )
        self.assertIn("note: 1 agents, 1234 tokens", self.report())

    def test_one_answer_split_over_records_counts_its_tokens_once(self):
        # Claude Code writes one answer's text and tool calls as separate lines, each repeating its usage.
        self.agent(
            "agent-n",
            "Note",
            [
                user("Run git fetch origin. make exactly these edits: x"),
                tool("Bash", id_="a", out_tokens=100, msg_id="m1", command="git add x"),
                tool("Bash", id_="b", out_tokens=100, msg_id="m1", command="git commit"),
            ],
        )
        self.assertIn("note: 1 agents, 100 tokens", self.report())

    def test_windows_test_path_is_not_a_source_edit(self):
        self.agent(
            "agent-b",
            "Build",
            [
                user("You are the builder for one factory queue item."),
                tool("Edit", file_path="C:\\w\\tests\\test_calc.py"),
            ],
        )
        self.assertIn("source edits after a red run: 0/0", self.report())

    def test_tokens_add_cache_writes_and_count_missing_output_as_zero(self):
        self.agent(
            "agent-n",
            "Note",
            [
                user("make exactly these edits: x"),
                assistant("m1", [], output_tokens=100, cache_creation_input_tokens=30),
                assistant("m2", [], cache_creation_input_tokens=5),
            ],
        )
        self.assertIn("note: 1 agents, 135 tokens", self.report())

    def test_red_runs_are_read_from_output_and_edits_before_any_run_are_not_after_red(self):
        self.agent(
            "agent-b",
            "Build",
            [
                user("You are the builder for one factory queue item."),
                tool("Write", file_path="/w/src/a.py"),
                tool("Bash", id_="r1", command="uv run pytest -q"),
                result("r1", [{"type": "text", "text": "1 failed, 2 passed"}]),
                tool("Edit", file_path="/w/src/a.py"),
                tool("Bash", id_="r2", command="uv run pytest -q"),
                result("r2", "3 passed"),
                tool("Bash", id_="r3", command="uv run pytest -q"),
                result("r3", "FAILED test_a.py::t"),
            ],
        )
        out = self.report()
        self.assertIn("source edits after a red run: 1/2", out)
        self.assertIn("test runs: 3 (2 red)", out)

    def test_bash_commands_that_write_files_are_counted(self):
        # urbar's builders changed files only through Bash, which the Edit and Write count cannot see.
        writes = [
            "sed -i 's/a/b/' src/a.py",
            "python3 - <<'EOF'\np='src/a.py'\nopen(p,'w',encoding='utf-8').write(s)\nEOF",
            "python3 - <<'EOF'\nPath('src/a.py').write_text(s)\nEOF",
            "cat > src/a.py <<'EOF'\nx = 1\nEOF",
            "printf x | tee src/a.py",
        ]
        reads = ["sed -n 1,5p src/a.py", "uv run pytest -q > $TMPDIR/log 2>&1", "cat src/a.py", "git commit -F - -- a"]
        self.agent(
            "agent-b",
            "Build",
            [user("You are the builder for one factory queue item.")]
            + [tool("Bash", id_=f"c{i}", command=c) for i, c in enumerate(writes + reads)],
        )
        self.assertIn("file writes through Bash: 5", self.report())

    def test_only_bash_test_commands_count_as_test_runs(self):
        self.agent(
            "agent-b",
            "Build",
            [
                user("You are the builder for one factory queue item."),
                tool("Bash", id_="g", command="git status"),
                result("g", "1 failed"),
                tool("Agent", id_="a", command="pytest"),
                result("a", "1 failed"),
                tool("Monitor", id_="m", command="pytest"),
                result("m", "1 failed"),
            ],
        )
        self.assertIn("test runs: 0 (0 red)", self.report())

    def test_reviewer_findings_come_from_the_handback_only(self):
        self.agent(
            "agent-r",
            "Review",
            [
                user("You review one change. Change no file."),
                tool("SubagentHandback", report="findings:\n  Important a.ts:3 x"),
                tool("TodoWrite", todos="Minor"),
            ],
        )
        self.assertIn("findings: Important 1", self.report())

    def test_other_record_and_block_types_are_ignored(self):
        self.agent(
            "agent-b",
            "Build",
            [
                {"type": "worktree-state", "message": {"content": "You review one change."}},
                user("You are the builder for one factory queue item."),
                {"type": "system", "message": {"id": "s", "content": [use("Skill", skill="s")], "usage": {}}},
                {"type": "agent-name", "message": {"id": "n", "content": [use("Skill", skill="n")], "usage": {}}},
                assistant(
                    "m",
                    [
                        {"type": "text", "text": "hi"},
                        {"type": "web_search_tool_result", "content": []},
                        use("Skill", skill="real"),
                    ],
                    output_tokens=5,
                ),
            ],
        )
        out = self.report()
        self.assertIn("builder  Build  (5 tokens)", out)
        self.assertIn("skills: real\n", out)

    def test_a_partial_last_line_is_skipped(self):
        self.agent("agent-b", "Build", [user("You are the builder for one factory queue item.")])
        with (self.subagents / "agent-b.jsonl").open("a", encoding="utf-8") as f:
            f.write('{"type": "assist')
        self.assertIn("builder  Build", self.report())

    def session(self, name, mtime, with_agent=True):
        path = self.project / f"{name}.jsonl"
        path.write_text("", encoding="utf-8")
        if with_agent:
            (self.project / name / "subagents").mkdir(parents=True)
            (self.project / name / "subagents/agent-x.jsonl").write_text("", encoding="utf-8")
        os.utime(path, (mtime, mtime))

    def test_since_skips_sessions_older_than_the_date(self):
        self.agent("agent-n", "Note", [user("make exactly these edits: x")])
        since = datetime.fromisoformat("2026-01-02").timestamp()
        self.session("older", since - 60)
        self.session("same-second", since)
        out = self.report("--since", "2026-01-02")
        self.assertNotIn("older", out)
        self.assertIn("same-second", out)
        self.assertIn("s1", out)

    def test_a_session_without_subagents_is_not_listed(self):
        self.agent("agent-n", "Note", [user("make exactly these edits: x")])
        self.session("lonely", 1_000_000, with_agent=False)
        out = self.report()
        self.assertNotIn("lonely", out)
        self.assertIn("s1", out)


if __name__ == "__main__":
    unittest.main()
