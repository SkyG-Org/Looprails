"""list_runs(), status() and validate() against a fake looprail CLI that
prints recorded --json output, so no engine: the argv each runs, the typed
result it reads, and how a failing command raises."""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path

import looprail
from looprail import CommandError, Looprail
from looprail.commands import _object

# The fake CLI records its argv, and the content of a .json argument that is
# a file, then prints FAKE_OUT to stdout and FAKE_ERR to stderr, and exits
# FAKE_EXIT.
FAKE = """\
import json, os, sys
record = os.environ["FAKE_RECORD"]
args = sys.argv[1:]
with open(os.path.join(record, "argv.json"), "w") as out:
    json.dump(args, out)
for arg in args:
    if arg.endswith(".json") and os.path.isfile(arg):
        with open(arg) as src, open(os.path.join(record, "looprail.json"), "w") as out:
            out.write(src.read())
sys.stdout.write(os.environ.get("FAKE_OUT", ""))
sys.stderr.write(os.environ.get("FAKE_ERR", ""))
sys.exit(int(os.environ.get("FAKE_EXIT", "0")))
"""

RUNS = [
    {
        "run": "checks-028",
        "dir": "/p/.looprail/runs/checks-028",
        "loop": "checks",
        "file": "/p/.agents/looprails/checks.toml",
        "inputs": {"dir": "."},
        "started": "2026-12-19T10:00:00Z",
        "state": "interrupted",
        "steps": "1/2",
        "resumable": True,
    },
    {
        "run": "checks-027",
        "dir": "/p/.looprail/runs/checks-027",
        "loop": "checks",
        "started": "2026-12-18T10:00:00Z",
        "state": "passed",
        "steps": "2/2",
        "resumable": False,
    },
]

STATUS = {
    "dir": "/p/.looprail/runs/checks-028",
    "state": {
        "loop": "checks",
        "hash": "abc",
        "inputs": {"dir": "."},
        "started": "2026-12-19T10:00:00Z",
        "finished": "2026-12-19T10:05:00Z",
        "exit": 1,
        "end": "failed",
        "steps": [],
        "outputs": {"files": 2},
    },
    "waiting": [{"id": "q1", "step": "check", "ask": "Step check failed."}],
}

INVALID = {
    "file": "/p/bad.toml",
    "valid": False,
    "errors": [
        {"field": "metadata.name", "message": "is required", "rule": "LR-001"},
        {
            "field": "step.child.run",
            "message": "child.toml does not load",
            "loop": "child.toml",
            "errors": [{"field": "step", "message": "needs a step"}],
        },
    ],
}


class FakeJSONCLI(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.record = self.dir / "record"
        self.record.mkdir()
        self.cli = self.dir / "looprail"
        self.cli.write_text(f"#!{sys.executable}\n{FAKE}")
        self.cli.chmod(self.cli.stat().st_mode | stat.S_IXUSR)
        self.env = {**os.environ, "FAKE_RECORD": str(self.record)}

    def prints(self, out: object, code: int = 0, err: str = "") -> None:
        text = out if isinstance(out, str) else json.dumps(out)
        self.env.update(FAKE_OUT=text, FAKE_ERR=err, FAKE_EXIT=str(code))

    def argv(self) -> list[str]:
        return json.loads((self.record / "argv.json").read_text())


class TestListRuns(FakeJSONCLI):
    async def test_it_reads_each_run(self) -> None:
        self.prints(RUNS)
        got = await looprail.list_runs("/p", cli=self.cli, env=self.env)
        self.assertEqual(self.argv(), ["runs", "--json", "--project", "/p"])
        self.assertEqual([r.run for r in got], ["checks-028", "checks-027"])
        first = got[0]
        self.assertEqual(
            (first.dir, first.loop, first.state, first.steps, first.started, first.resumable),
            (
                "/p/.looprail/runs/checks-028",
                "checks",
                "interrupted",
                "1/2",
                "2026-12-19T10:00:00Z",
                True,
            ),
        )
        self.assertFalse(got[1].resumable)
        self.assertEqual(first.raw["inputs"], {"dir": "."})

    async def test_no_runs_and_no_project(self) -> None:
        self.prints("null")
        self.assertEqual(await looprail.list_runs(cli=self.cli, env=self.env), [])
        self.assertEqual(self.argv(), ["runs", "--json"])


class TestStatus(FakeJSONCLI):
    async def test_it_reads_the_state_and_what_the_run_waits_on(self) -> None:
        self.prints(STATUS)
        got = await looprail.status("checks-028", "/p", cli=self.cli, env=self.env)
        self.assertEqual(self.argv(), ["runs", "status", "--json", "--project", "/p", "checks-028"])
        self.assertEqual(
            (got.loop, got.started, got.finished, got.end, got.exit, got.outputs),
            ("checks", "2026-12-19T10:00:00Z", "2026-12-19T10:05:00Z", "failed", 1, {"files": 2}),
        )
        self.assertEqual(got.waiting, STATUS["waiting"])
        self.assertEqual(got.raw, STATUS)

    async def test_a_run_that_goes_has_no_end(self) -> None:
        self.prints({"state": {"loop": "checks", "started": "t", "steps": []}, "waiting": []})
        got = await looprail.status(
            Path("/p/.looprail/runs/checks-029"), cli=self.cli, env=self.env
        )
        self.assertEqual(self.argv()[-1], "/p/.looprail/runs/checks-029")
        self.assertEqual((got.finished, got.end, got.exit, got.outputs), (None, None, None, {}))

    async def test_a_failing_command_raises_with_its_code_and_stderr(self) -> None:
        self.prints("", code=2, err="looprail: no run checks-999\n")
        with self.assertRaises(CommandError) as caught:
            await looprail.status("checks-999", cli=self.cli, env=self.env)
        self.assertEqual(caught.exception.code, 2)
        self.assertIn("no run checks-999", str(caught.exception))

    async def test_output_that_is_not_json_raises(self) -> None:
        self.prints("not json")
        with self.assertRaises(CommandError):
            await looprail.status("checks-028", cli=self.cli, env=self.env)


class TestValidate(FakeJSONCLI):
    async def test_a_valid_looprail(self) -> None:
        self.prints({"file": "/p/checks.toml", "valid": True, "errors": []})
        got = await looprail.validate(Path("checks.toml"), cli=self.cli, env=self.env)
        self.assertEqual(self.argv(), ["validate", "--json", "./checks.toml"])
        self.assertEqual((got.file, got.valid, got.errors), ("/p/checks.toml", True, []))

    async def test_an_invalid_looprail_exits_2_and_gives_its_errors_nested(self) -> None:
        self.prints(INVALID, code=2)
        got = await looprail.validate("bad.toml", cli=self.cli, env=self.env)
        self.assertFalse(got.valid)
        first, child = got.errors
        self.assertEqual(
            (first.field, first.message, first.rule, first.loop, first.errors),
            ("metadata.name", "is required", "LR-001", None, []),
        )
        self.assertEqual((child.loop, child.rule), ("child.toml", None))
        self.assertEqual([(e.field, e.message) for e in child.errors], [("step", "needs a step")])

    async def test_a_nested_error_that_is_not_an_object_names_the_command(self) -> None:
        self.prints({"file": "/p/bad.toml", "valid": False, "errors": ["boom"]}, code=2)
        with self.assertRaises(CommandError) as caught:
            await looprail.validate("bad.toml", cli=self.cli, env=self.env)
        message = str(caught.exception)
        self.assertTrue(message.startswith("looprail validate --json bad.toml"), message)
        self.assertIn("printed a string, not a JSON object", message)
        self.assertNotIn("exited", message)
        self.assertEqual(caught.exception.code, 2)

    async def test_another_exit_code_raises(self) -> None:
        self.prints("", code=1, err="looprail: boom\n")
        with self.assertRaises(CommandError) as caught:
            await looprail.validate("checks", cli=self.cli, env=self.env)
        self.assertEqual(caught.exception.code, 1)

    async def test_a_looprail_object_goes_in_a_temporary_file_gone_after(self) -> None:
        self.prints({"file": "x.json", "valid": True, "errors": []})
        model = Looprail.model_validate(
            {
                "metadata": {"spec_version": "1.2.7", "name": "hello", "description": "Hi."},
                "step": {"hello": {"kind": "shell", "description": "Hi.", "run": ["echo hi"]}},
            }
        )
        await looprail.validate(model, cli=self.cli, env=self.env)
        path = Path(self.argv()[-1])
        self.assertEqual(path.suffix, ".json")
        self.assertFalse(path.exists())
        written = json.loads((self.record / "looprail.json").read_text())
        self.assertEqual(written, json.loads(model.model_dump_json(exclude_unset=True)))

    async def test_the_file_is_gone_when_the_command_fails_too(self) -> None:
        self.prints("", code=1)
        model = Looprail.model_validate(
            {
                "metadata": {"spec_version": "1.2.7", "name": "hello", "description": "Hi."},
                "step": {"hello": {"kind": "shell", "description": "Hi.", "run": ["echo hi"]}},
            }
        )
        with self.assertRaises(CommandError):
            await looprail.validate(model, cli=self.cli, env=self.env)
        self.assertFalse(Path(self.argv()[-1]).exists())


class TestNotAnObject(unittest.TestCase):
    def test_the_error_names_the_command_and_what_it_printed(self) -> None:
        with self.assertRaises(CommandError) as caught:
            _object(["looprail", "validate", "--json"], [])
        message = str(caught.exception)
        self.assertTrue(message.startswith("looprail validate --json"), message)
        self.assertNotIn("exited 0", message)
        self.assertIn("a list", message)
        self.assertEqual(caught.exception.code, 0)


class TestMissingCLI(unittest.IsolatedAsyncioTestCase):
    async def test_each_helper_raises_cli_not_found(self) -> None:
        absent = Path(tempfile.gettempdir()) / "no-such-looprail-cli"
        for call in (
            lambda: looprail.list_runs(cli=absent),
            lambda: looprail.status("a", cli=absent),
            lambda: looprail.validate("a", cli=absent),
        ):
            with self.assertRaises(looprail.CLINotFoundError):
                await call()


if __name__ == "__main__":
    unittest.main()
