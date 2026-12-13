import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[1]
FACTORY = PLUGIN / "factory"
SCRIPT = PLUGIN / "skills/factory/scripts/factory_check.py"
FIXTURES = Path(__file__).resolve().parent / "fixtures/factory_check"


def check(tree, **env):
    return subprocess.run(
        [sys.executable, str(SCRIPT), str(tree)], timeout=30, capture_output=True, text=True, env={**os.environ, **env}
    )


class FactoryCheckTest(unittest.TestCase):
    """factory_check.py prints `ok` for a safe blueprint and one numbered line per broken invariant."""

    def test_the_default_blueprint_is_ok(self):
        r = check(FACTORY)
        self.assertEqual((r.stdout, r.stderr, r.returncode), ("ok\n", "", 0))

    def test_each_fixture_fails_on_exactly_its_invariant(self):
        trees = sorted(FIXTURES.iterdir())
        self.assertEqual([t.name[0] for t in trees], list("1234567"))
        for tree in trees:
            with self.subTest(tree.name):
                r = check(tree)
                self.assertEqual(r.returncode, 1)
                self.assertTrue(r.stdout.strip(), "no violation printed")
                self.assertEqual({line.split(" ", 1)[0] for line in r.stdout.splitlines()}, {tree.name[0]})

    def test_a_rule_line_in_a_worker_brief_is_body_text(self):
        tree = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tree)
        shutil.copytree(FACTORY, tree, dirs_exist_ok=True)
        brief = tree / "workers/reviewer/worker.md"
        brief.write_text(brief.read_text(encoding="utf-8") + "\n---\nmore\n", encoding="utf-8")
        self.assertEqual(check(tree).stdout, "ok\n")

    def test_a_stage_without_a_prompt_takes_its_stage_file(self):
        tree = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tree)
        shutil.copytree(FACTORY, tree, dirs_exist_ok=True)
        manifest = tree / "factory.yaml"
        ship = re.search(r"(?m)^    ship:\n(?:      .*\n)*", manifest.read_text(encoding="utf-8"))[0]
        manifest.write_text(
            manifest.read_text(encoding="utf-8").replace(ship, re.sub(r"(?m)^      prompt: .*\n", "", ship)),
            encoding="utf-8",
        )
        (tree / "stages").mkdir(exist_ok=True)
        (tree / "stages/ship.md").write_text(
            "The builder runs the repo's CI commands, then pushes.\n", encoding="utf-8"
        )
        self.assertEqual(check(tree).stdout, "ok\n")
        (tree / "stages/ship.md").write_text("The builder ships.\n", encoding="utf-8")
        self.assertEqual(check(tree).stdout, "4 ship: names no CI commands before the push\n")

    def test_without_yaml_it_says_how_to_run_it(self):
        fake = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, fake)
        (fake / "yaml.py").write_text("raise ImportError('no yaml')\n", encoding="utf-8")
        r = check(FACTORY, PYTHONPATH=str(fake))
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stdout.splitlines(), [r.stdout.strip()])
        self.assertIn("uv run --with pyyaml", r.stdout)


class ViolationTest(unittest.TestCase):
    """Each rule of an invariant, broken alone in a scratch copy of the default, gives its exact line."""

    def scratch(self, edits=(), file="factory.yaml"):
        """A copy of the default tree with each (old, new) edit applied once to `file`, factory.yaml by default."""
        root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, root)
        tree = root / "factory"
        shutil.copytree(FACTORY, tree)
        path = tree / file
        text = path.read_text(encoding="utf-8")
        for old, new in edits:
            self.assertEqual(text.count(old), 1, old)
            text = text.replace(old, new)
        path.write_text(text, encoding="utf-8")
        return tree

    def assertLines(self, tree, lines):
        r = check(tree)
        self.assertEqual((r.stdout.splitlines(), r.returncode), (lines, 1))

    def test_a_stage_that_reaches_neither_end_nor_stuck(self):
        tree = self.scratch(
            [
                (
                    "    close:\n      worker: orchestrator\n      x-brain:\n        kind: control\n      to: end",
                    "    close:\n      worker: orchestrator\n      x-brain:\n        kind: control\n      to: close",
                )
            ]
        )
        self.assertLines(
            tree,
            [
                "1 close: in a cycle that passes no noProgressLimit stage leading to a note stage",
                "1 close: reaches neither end nor a note stage",
            ],
        )

    def test_an_edge_to_a_missing_stage_reaches_nothing(self):
        tree = self.scratch(
            [
                (
                    "    close:\n      worker: orchestrator\n      x-brain:\n        kind: control\n      to: end",
                    "    close:\n      worker: orchestrator\n      x-brain:\n        kind: control\n      to: nowhere",
                )
            ]
        )
        self.assertIn("1 close: reaches neither end nor a note stage", check(tree).stdout.splitlines())

    def test_a_limit_without_an_edge_to_a_note_stage_guards_no_cycle(self):
        tree = self.scratch([("        kind: note\n", "        kind: control\n")])
        lines = check(tree).stdout.splitlines()
        self.assertIn("1 round: in a cycle that passes no noProgressLimit stage leading to a note stage", lines)

    def test_a_stage_without_a_known_kind(self):
        tree = self.scratch(
            [
                (
                    "    ship:\n      worker: builder\n      x-brain:\n        kind: ship\n",
                    "    ship:\n      worker: builder\n      x-brain:\n        kind: shipp\n",
                ),
                (
                    "    sync:\n      worker: orchestrator\n      x-brain:\n        kind: control\n",
                    "    sync:\n      worker: orchestrator\n      x-brain:\n",
                ),
            ]
        )
        self.assertLines(
            tree,
            [
                "1 ship: x-brain.kind is 'shipp', not one of build, control, note, review, ship",
                "1 sync: x-brain.kind is None, not one of build, control, note, review, ship",
                "4 ship: a shipp stage pushes",
            ],
        )

    def test_a_review_stage_inheriting_the_builder_worker(self):
        tree = self.scratch(
            [
                ("blueprint:\n  worker: orchestrator\n", "blueprint:\n  worker: builder\n"),
                ("    review:\n      worker: reviewer\n", "    review:\n"),
            ]
        )
        self.assertLines(tree, ["2 review: review stage runs on builder, the worker of a build stage"])

    def test_a_build_stage_outside_a_cycle_that_exits_toward_review_without_status_pass(self):
        tree = self.scratch(
            [
                (
                    "fix-check\n          when: 'The round report says `status: pass`.'",
                    "fix-check\n          when: 'The round report says `status: fail`.'",
                )
            ]
        )
        self.assertLines(tree, ["3 fix: exits to fix-check on a when not naming `status: pass`"])

    def test_a_review_stage_on_the_builder_worker(self):
        tree = self.scratch([("    review:\n      worker: reviewer", "    review:\n      worker: builder")])
        self.assertLines(tree, ["2 review: review stage runs on builder, the worker of a build stage"])

    def test_a_build_cycle_that_exits_without_status_pass(self):
        tree = self.scratch(
            [
                (
                    "review\n          when: 'The round report says `status: pass`.'",
                    "review\n          when: 'The round report says `status: ready`.'",
                )
            ]
        )
        self.assertLines(tree, ["3 round: exits to review on a when not naming `status: pass`"])

    def test_only_an_exit_to_a_note_stage_may_leave_a_build_cycle_without_status_pass(self):
        tree = self.scratch(
            [
                (
                    "noProgressLimit: 3\n      to:\n        - stage: stuck\n",
                    "noProgressLimit: 3\n      to:\n        - stage: close\n",
                )
            ]
        )
        self.assertLines(tree, ["3 round: exits to close on a when not naming `status: pass`"])

    def test_ship_reached_without_review(self):
        tree = self.scratch(
            [
                (
                    "        - stage: review\n          when: 'The round report says `status: pass`.'",
                    "        - stage: ship\n          when: 'The round report says `status: pass`.'",
                )
            ]
        )
        self.assertLines(
            tree,
            [
                "3 ship: reachable from start without a review stage",
                "4 ship: entered from round, which is not a review stage",
            ],
        )

    def test_a_push_outside_ship_and_note(self):
        tree = self.scratch([("List the queue", "Push, then list the queue")], "stages/pick.md")
        self.assertLines(tree, ["4 pick: a control stage pushes"])

    def test_a_ship_stage_whose_prompt_names_no_ci_before_the_push(self):
        # The worker brief still names the CI commands: invariant 4 reads the stage's prompt alone.
        tree = self.scratch([("; its ship runs the repo's CI commands before it pushes.", ".")], "stages/ship.md")
        self.assertLines(tree, ["4 ship: names no CI commands before the push"])

    def test_a_note_stage_off_the_note_worker(self):
        tree = self.scratch([("    stuck:\n      worker: note", "    stuck:\n      worker: orchestrator")])
        self.assertLines(tree, ["4 stuck: note stage runs on orchestrator, not note"])

    def test_gates(self):
        tree = self.scratch(
            [
                ("blueprint:\n", "blueprint:\n  gates: []\n"),
                ("    ship:\n      worker: builder\n", "    ship:\n      worker: builder\n      gates: []\n"),
            ]
        )
        self.assertLines(tree, ["5 blueprint: declares gates", "5 ship: declares gates"])

    def test_grants_in_the_manifest_or_a_worker(self):
        tree = self.scratch([("name: zunft\n", "name: zunft\nsecrets: []\n")])
        meta = tree / "workers/reviewer/worker.md"
        meta.write_text(
            meta.read_text(encoding="utf-8").replace(
                "workerRole: review\n", "workerRole: review\nharness:\n  model: x\n"
            ),
            encoding="utf-8",
        )
        self.assertLines(
            tree,
            [
                "6 factory.yaml: declares secrets",
                "6 workers/reviewer/worker.md: declares harness",
                "6 workers/reviewer/worker.md: declares model",
            ],
        )

    def test_a_when_naming_an_undeclared_field(self):
        tree = self.scratch(
            [
                (
                    "'One reviewer reported `findings: reviewer failed` twice.'\n        - stage: fix\n",
                    "'One reviewer reported `verdict: reviewer failed` twice.'\n        - stage: fix\n",
                )
            ]
        )
        self.assertLines(tree, ["7 review: names `verdict:`, which no worker's x-brain.report declares"])


if __name__ == "__main__":
    unittest.main()
