import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/factory/scripts/factory_runs.py"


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

    def report(self):
        r = subprocess.run(
            [sys.executable, str(SCRIPT), str(self.project)],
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


if __name__ == "__main__":
    unittest.main()
