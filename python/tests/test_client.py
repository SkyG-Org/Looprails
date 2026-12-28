"""The client against a fake looprail CLI that prints recorded --std lines,
so no engine and no network: the argv it gets, the events it reads, the
replies it writes and how a run ends."""

from __future__ import annotations

import ast
import asyncio
import contextlib
import json
import os
import signal
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import looprail
import looprail.client as client
from looprail import Looprail, ReplyRefusedError, ResumeOptions, RunOptions
from looprail.protocol import (
    JSON,
    AnswerReply,
    ConfirmReply,
    ContinueReply,
    ControlReply,
    DesignEvent,
    DoneEvent,
    InputsReply,
    QuestionEvent,
    SignalReply,
    StepEvent,
    TitleReply,
    reply_from_json,
)

# The fake CLI. It records its argv, and the content of a .json argument
# that is a file, then follows FAKE_SCRIPT line by line: a line that starts
# with # is a directive, any other line is printed as it is.
#   #read        reads one reply line and records it, or EOF
#   #refuse      reads one reply and prints the error event that refuses it
#   #until-eof   reads replies until stdin ends, recording EOF
#   #sleep S     sleeps S seconds
#   #exit N      exits N at the end
#   #deaf        ignores SIGTERM
#   #stderr T    writes T to stderr
#   #hold        starts a detached child that holds stdout and stderr open,
#                its pid recorded in held.pid
# list --json prints FAKE_LIST, or no looprails, and records nothing.
FAKE = """\
import json, os, signal, subprocess, sys, time
record = os.environ["FAKE_RECORD"]
args = sys.argv[1:]
if args == ["list", "--json"]:
    print(os.environ.get("FAKE_LIST", '{"loops":[],"clashes":[]}'))
    sys.exit(0)
with open(os.path.join(record, "argv.json"), "w") as out:
    json.dump(args, out)
for arg in args:
    if arg.endswith(".json") and os.path.isfile(arg):
        with open(arg) as src, open(os.path.join(record, "looprail.json"), "w") as out:
            out.write(src.read())
replies = open(os.path.join(record, "replies.jsonl"), "a")
code = 0
for line in open(os.environ["FAKE_SCRIPT"]).read().splitlines():
    word, _, rest = line.partition(" ")
    if word == "#read":
        got = sys.stdin.readline()
        replies.write(got or "EOF\\n")
        replies.flush()
    elif word == "#refuse":
        got = json.loads(sys.stdin.readline())
        refusal = {"event": "error", "error": "bad input", "field": "control",
                   "message": "control is pause, resume or kill", "reply": got["id"]}
        print(json.dumps(refusal), flush=True)
    elif word == "#until-eof":
        while sys.stdin.readline():
            pass
        replies.write("EOF\\n")
        replies.flush()
    elif word == "#sleep":
        time.sleep(float(rest))
    elif word == "#exit":
        code = int(rest)
    elif word == "#deaf":
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    elif word == "#stderr":
        print(rest, file=sys.stderr, flush=True)
    elif word == "#hold":
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"],
                                 stdin=subprocess.DEVNULL, start_new_session=True)
        with open(os.path.join(record, "held.pid"), "w") as out:
            out.write(str(child.pid))
    else:
        print(line, flush=True)
sys.exit(code)
"""

DESIGN = '{"event":"design","looprail":"checks","path":"/w/checks.toml","steps":[]}'
QUESTION = (
    '{"event":"question","id":"q1","step":"check","ask":"Step check failed.",'
    '"choices":["retry","skip","stop"]}'
)
DONE = '{"event":"done","exit":0,"end":"passed","outputs":{"files":3}}'
INPUTS = '{"event":"inputs","fields":[{"name":"dir","description":"The folder."}]}'

# The metadata and step of a looprail, for a Looprail object or a file.
HELLO: dict[str, JSON] = {
    "metadata": {"spec_version": "1.2.7", "name": "hello", "description": "Hi."},
    "step": {"hello": {"kind": "shell", "description": "Hi.", "run": ["echo hi"]}},
}
REQUIRED: dict[str, JSON] = {"dir": {"description": "The folder.", "schema": {"type": "string"}}}
OPTIONAL: dict[str, JSON] = {
    "dir": {"description": "The folder.", "schema": {"type": "string"}, "default": "."}
}


def listing(*fields: dict[str, JSON]) -> str:
    """What looprail list --json prints for the looprail checks."""
    loop = {"name": "checks", "scope": "project", "file": "/w/.agents/looprails/checks.toml"}
    return json.dumps({"loops": [{**loop, "inputs": list(fields)}], "clashes": []})


class FakeCLI(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.record = self.dir / "record"
        self.record.mkdir()
        self.cli = self.dir / "looprail"
        self.cli.write_text(f"#!{sys.executable}\n{FAKE}")
        self.cli.chmod(self.cli.stat().st_mode | stat.S_IXUSR)
        self.script = self.dir / "script"
        self.state = self.dir / "state"
        state = mock.patch.dict(os.environ, {client.STATE_ENV: str(self.state)})
        state.start()
        self.addCleanup(state.stop)
        self.env = {
            **os.environ,
            "FAKE_RECORD": str(self.record),
            "FAKE_SCRIPT": str(self.script),
        }
        self.addCleanup(self.release)

    def release(self) -> None:
        """Kills the child #hold started, if any."""
        held = self.record / "held.pid"
        if held.exists():
            with contextlib.suppress(ProcessLookupError):
                os.kill(int(held.read_text()), signal.SIGKILL)

    def play(self, *lines: str) -> None:
        self.script.write_text("\n".join(lines) + "\n")

    def argv(self) -> list[str]:
        return json.loads((self.record / "argv.json").read_text())

    def replies(self) -> list[str]:
        return (self.record / "replies.jsonl").read_text().splitlines()

    def start(
        self,
        looprail_arg: client.LooprailArg = "checks",
        inputs: dict[str, JSON] | None = None,
        options: RunOptions | None = None,
        grace: float | None = None,
        capture_stderr: bool = False,
    ) -> client.Run:
        return looprail.run(
            looprail_arg,
            inputs,
            options,
            cli=self.cli,
            grace=grace,
            capture_stderr=capture_stderr,
            env=self.env,
        )


class TestArguments(FakeCLI):
    async def test_run_passes_its_own_flags_then_the_options_and_the_looprail(self) -> None:
        self.play(DONE)
        options = RunOptions(set={"@coder": "model=opus"}, unattended=True)
        async with self.start("checks", inputs={"dir": "."}, options=options) as run:
            await run.wait()
        self.assertEqual(
            self.argv(),
            [
                "run",
                "--std",
                "--stop-with-parent",
                "--set",
                "@coder",
                "model=opus",
                "--unattended",
                "--",
                "checks",
                '{"dir": "."}',
            ],
        )
        self.assertEqual(run.result.exit_code, 0)
        self.assertEqual(run.result.outputs, {"files": 3})

    async def test_a_grace_goes_after_stop_with_parent(self) -> None:
        self.play(DONE)
        async with self.start("checks", grace=2.5) as run:
            await run.wait()
        self.assertEqual(self.argv()[:3], ["run", "--std", "--stop-with-parent=2500ms"])
        with self.assertRaises(ValueError):
            self.start("checks", grace=0)

    async def test_the_cli_gets_the_right_argument_for_each_kind_of_looprail(self) -> None:
        self.play(DONE)
        for given, want in (
            ("checks", "checks"),
            ("checks.toml", "checks.toml"),
            ("sub/checks.json", "sub/checks.json"),
            (Path("checks.toml"), "./checks.toml"),
            (Path("checks.json"), "./checks.json"),
            (Path("/w/checks"), "/w/checks"),
            (Path("-x.toml"), "./-x.toml"),
            (Path("-sub/x.toml"), "./-sub/x.toml"),
            (Path("{a}/x.toml"), "./{a}/x.toml"),
        ):
            with self.subTest(given=given):
                async with self.start(given) as run:
                    await run.wait()
                self.assertEqual(self.argv()[3:], ["--", want])

    def test_a_looprail_str_the_cli_would_read_as_a_flag_or_inputs_raises(self) -> None:
        for given in ("-", "--help", "--web", "-x", '{"a": 1}', ' {"a": 1}'):
            with self.subTest(given=given), self.assertRaises(ValueError):
                self.start(given)
        self.assertFalse((self.record / "argv.json").exists(), "no process started")

    async def test_a_looprail_object_goes_in_a_kept_file_named_by_its_content(self) -> None:
        self.play(DONE)
        model = Looprail.model_validate(HELLO)
        async with self.start(model) as run:
            await run.wait()
        path = Path(self.argv()[-1])
        self.assertEqual(self.argv()[-2], "--")
        self.assertEqual(path.name, "hello.json")
        self.assertEqual(path.parent.parent, self.state / "looprail" / "python")
        self.assertTrue(path.is_file(), "the file outlives the run")
        written = json.loads((self.record / "looprail.json").read_text())
        self.assertEqual(written, json.loads(model.model_dump_json(exclude_unset=True)))

        async with self.start(Looprail.model_validate(HELLO)) as run:
            await run.wait()
        self.assertEqual(Path(self.argv()[-1]), path, "an equal object reuses its file")

        metadata = {"spec_version": "1.2.7", "name": "my hello!", "description": "Hello."}
        changed = Looprail.model_validate({**HELLO, "metadata": metadata})
        failed = self.start(changed)
        self.cli.unlink()
        with self.assertRaises(OSError):
            await failed.start()
        other = Path(failed.argv[-1])
        self.assertEqual(other.name, "my-hello-.json")
        self.assertNotEqual(other.parent, path.parent)
        self.assertTrue(other.is_file(), "the file outlives a failed start")
        self.assertTrue(path.is_file())
        kept = sorted(found for found in self.state.rglob("*") if found.is_file())
        self.assertEqual(kept, sorted([path, other]), "one file each, and no temporary one")

    async def test_resume_names_the_run_and_takes_resume_options(self) -> None:
        self.play(DONE)
        options = ResumeOptions(unattended=True, force=True)
        async with looprail.resume("a-028", options, cli=self.cli, env=self.env) as run:
            await run.wait()
        self.assertEqual(
            self.argv(),
            [
                "runs",
                "resume",
                "--std",
                "--stop-with-parent",
                "--unattended",
                "--force",
                "--",
                "a-028",
            ],
        )

    def test_resume_refuses_run_options(self) -> None:
        with self.assertRaises(TypeError):
            looprail.resume("a-028", RunOptions(), cli=self.cli)  # ty: ignore[invalid-argument-type]
        with self.assertRaises(TypeError):
            looprail.run("checks", options=ResumeOptions(), cli=self.cli)  # ty: ignore[invalid-argument-type]

    def test_a_missing_cli_raises(self) -> None:
        with self.assertRaises(looprail.CLINotFoundError):
            looprail.run("checks", cli=self.dir / "absent")


class TestInputs(FakeCLI):
    """inputs= answers the inputs event, and goes on the command line only
    when no inputs event will come for it."""

    async def started(
        self, looprail_arg: client.LooprailArg, options: RunOptions | None = None
    ) -> list[InputsReply]:
        async with self.start(looprail_arg, inputs={"dir": "/w"}, options=options) as run:
            got = [event async for event in run.events()]
        self.assertIsInstance(got[-1], DoneEvent)
        replies = [reply_from_json(json.loads(line)) for line in self.replies() if line != "EOF"]
        return [reply for reply in replies if isinstance(reply, InputsReply)]

    async def test_a_required_input_of_a_named_looprail_goes_only_in_the_reply(self) -> None:
        self.env["FAKE_LIST"] = listing({"name": "dir", "description": "The folder."})
        self.play(DESIGN, INPUTS, "#read", DONE)
        replies = await self.started("checks")
        self.assertEqual(self.argv()[3:], ["--", "checks"])
        self.assertEqual([reply.inputs for reply in replies], [{"dir": "/w"}])

    async def test_a_looprail_object_or_file_with_a_required_input_keeps_them_off_argv(
        self,
    ) -> None:
        file = self.dir / "checks.toml"
        file.write_text(
            '[metadata]\nspec_version = "1.2.7"\nname = "checks"\ndescription = "Hi."\n'
            '[inputs.static]\ndir = { description = "The folder.", schema = { type = "string" } }\n'
            '[[step.hello]]\nkind = "shell"\ndescription = "Hi."\nrun = ["echo hi"]\n'
        )
        model = Looprail.model_validate({**HELLO, "inputs": {"static": REQUIRED}})
        for given in (model, file, str(file)):
            with self.subTest(given=given):
                (self.record / "replies.jsonl").unlink(missing_ok=True)
                self.play(DESIGN, INPUTS, "#read", DONE)
                replies = await self.started(given)
                self.assertEqual(len(self.argv()), 5)
                self.assertEqual([reply.inputs for reply in replies], [{"dir": "/w"}])

    async def test_inputs_go_on_argv_when_no_inputs_event_will_come(self) -> None:
        optional = Looprail.model_validate({**HELLO, "inputs": {"static": OPTIONAL}})
        required = Looprail.model_validate({**HELLO, "inputs": {"static": REQUIRED}})
        self.env["FAKE_LIST"] = listing(
            {"name": "dir", "description": "The folder.", "default": "."}
        )
        for given, options in (
            ("checks", None),
            ("unknown", None),
            (Path("absent.toml"), None),
            (optional, None),
            (required, RunOptions(unattended=True)),
        ):
            with self.subTest(given=given, options=options):
                self.play(DONE)
                await self.started(given, options)
                self.assertEqual(self.argv()[-1], '{"dir": "/w"}')

    async def test_an_inputs_event_that_still_comes_is_answered_once(self) -> None:
        self.play(INPUTS, "#read", INPUTS, DONE)
        replies = await self.started("checks")
        self.assertEqual(self.argv()[-1], '{"dir": "/w"}')
        self.assertEqual([reply.inputs for reply in replies], [{"dir": "/w"}])


class TestEvents(FakeCLI):
    async def test_events_are_typed_and_the_result_comes_from_done(self) -> None:
        self.play(DESIGN, QUESTION, DONE)
        async with self.start() as run:
            got = [event async for event in run.events()]
        self.assertIsInstance(got[0], DesignEvent)
        self.assertIsInstance(got[1], QuestionEvent)
        self.assertIsInstance(got[2], DoneEvent)
        self.assertEqual(run.result.end, "passed")
        self.assertTrue(run.result.passed)

    async def test_an_event_or_field_of_a_newer_protocol_never_raises(self) -> None:
        self.play(
            '{"event":"weather","sky":"blue"}',
            '{"event":"step","step":"a","status":"running","loops":1,"mood":"good"}',
            DONE,
        )
        async with self.start() as run:
            got = [event async for event in run.events()]
        self.assertEqual([type(event) for event in got], [StepEvent, DoneEvent])

    async def test_a_cli_that_ends_with_no_done_gives_its_exit_code(self) -> None:
        self.play(DESIGN, "#sleep 60")
        async with self.start() as run:
            async for event in run.events():
                if isinstance(event, DesignEvent):
                    os.kill(run.pid, signal.SIGKILL)
        self.assertEqual(run.result.exit_code, -signal.SIGKILL)
        self.assertIsNone(run.result.done)
        self.assertEqual(run.result.outputs, {})

    async def test_an_unattended_run_that_would_ask_ends_with_exit_2(self) -> None:
        self.play(DESIGN, '{"event":"done","exit":2,"end":"failed"}', "#exit 2")
        async with self.start("checks", options=RunOptions(unattended=True)) as run:
            result = await asyncio.wait_for(run.wait(), 10)
        self.assertEqual((result.exit_code, result.end, result.passed), (2, "failed", False))
        self.assertIn("--unattended", self.argv())

    async def test_stderr_is_captured_when_asked(self) -> None:
        self.script.write_text(DONE + "\n")
        self.cli.write_text(
            f"#!{sys.executable}\nimport sys\nprint('looprail: hello', file=sys.stderr)\n{FAKE}"
        )
        async with self.start(capture_stderr=True) as run:
            await run.wait()
        self.assertEqual(run.result.stderr, "looprail: hello\n")

    async def test_stderr_read_before_a_child_holds_it_open_is_kept(self) -> None:
        self.play("#stderr boom", "#hold", DONE)
        with mock.patch.object(client, "_EXIT_MARGIN", 0.15):
            async with self.start(capture_stderr=True) as run:
                await run.wait()
        self.assertIn("boom", run.result.stderr or "")

    async def test_the_result_raises_while_the_run_goes(self) -> None:
        self.play("#until-eof", DONE)
        async with self.start() as run:
            with self.assertRaises(RuntimeError):
                run.result


class TestReplies(FakeCLI):
    async def test_each_reply_method_writes_one_line_of_its_reply_type(self) -> None:
        self.play(QUESTION, *["#read"] * 10, DONE)
        async with self.start() as run:
            await run.answer("q1", action="retry", text="once more")
            await run.give_inputs({"dir": "."})
            await run.checkpoint(resume=False)
            await run.proceed()
            await run.pause()
            await run.resume_run()
            await run.kill()
            await run.signal("deploy", fail=True, message="no")
            await run.title("Nightly")
            await run.confirm(start=True, inputs={"dir": "."})
            await run.wait()
        got = [reply_from_json(json.loads(line)) for line in self.replies()]
        self.assertEqual(
            [type(reply) for reply in got],
            [
                AnswerReply,
                InputsReply,
                ContinueReply,
                ContinueReply,
                ControlReply,
                ControlReply,
                ControlReply,
                SignalReply,
                TitleReply,
                ConfirmReply,
            ],
        )
        answer, _, checkpoint, proceed, pause, resume, kill, sent, title, _ = got
        assert isinstance(answer, AnswerReply)
        self.assertEqual((answer.answer, answer.action, answer.text), ("q1", "retry", "once more"))
        assert isinstance(checkpoint, ContinueReply) and isinstance(proceed, ContinueReply)
        self.assertEqual((checkpoint.continue_, checkpoint.question), (False, "checkpoint"))
        self.assertEqual((proceed.continue_, proceed.question), (True, "proceed"))
        controls = [
            reply.control for reply in (pause, resume, kill) if isinstance(reply, ControlReply)
        ]
        self.assertEqual(controls, ["pause", "resume", "kill"])
        assert isinstance(sent, SignalReply) and isinstance(title, TitleReply)
        self.assertEqual((sent.signal, sent.fail, sent.message), ("deploy", True, "no"))
        self.assertEqual(title.title, "Nightly")
        self.assertEqual(len({reply.id for reply in got}), len(got))

    async def test_a_refused_reply_raises_with_the_runs_message(self) -> None:
        self.play(DESIGN, "#refuse", DONE)
        async with self.start() as run:
            with self.assertRaises(ReplyRefusedError) as caught:
                async for event in run.events():
                    if isinstance(event, DesignEvent):
                        await run.pause()
            self.assertIn("control is pause, resume or kill", str(caught.exception))
            self.assertEqual(caught.exception.error.field, "control")
            rest = [event async for event in run.events()]
        self.assertIsInstance(rest[-1], DoneEvent)

    async def test_wait_raises_a_refusal_events_did_not(self) -> None:
        self.play("#refuse", DONE)
        async with self.start() as run:
            await run.kill()
            with self.assertRaises(ReplyRefusedError):
                await run.wait()
            self.assertEqual(run.result.exit_code, 0)

    async def test_a_reply_after_the_end_raises(self) -> None:
        self.play(DONE)
        async with self.start() as run:
            await run.wait()
            with self.assertRaises(client.RunEndedError):
                await run.pause()


class TestStop(FakeCLI):
    async def test_leaving_the_block_ends_stdin_so_the_run_stops(self) -> None:
        self.play(DESIGN, "#until-eof", '{"event":"done","exit":1,"end":"interrupted"}', "#exit 1")
        async with self.start() as run:
            async for event in run.events():
                if isinstance(event, DesignEvent):
                    break
        self.assertEqual(self.replies(), ["EOF"])
        self.assertEqual((run.result.exit_code, run.result.end), (1, "interrupted"))

    async def test_a_cli_that_does_not_stop_is_signalled_after_the_grace(self) -> None:
        self.play("#deaf", DESIGN, "#until-eof", "#sleep 60")
        with mock.patch.object(client, "_EXIT_MARGIN", 0.2):
            async with self.start(grace=0.2) as run:
                async for event in run.events():
                    if isinstance(event, DesignEvent):
                        break
        self.assertEqual(run.result.exit_code, -signal.SIGKILL)


class TestHeldPipes(FakeCLI):
    """A child the CLI started may hold its stdout open after it exits."""

    async def test_events_and_wait_end_within_the_margin_of_the_exit(self) -> None:
        self.play(DESIGN, "#hold", DONE)
        with mock.patch.object(client, "_EXIT_MARGIN", 0.15):
            async with self.start() as run:
                began = time.monotonic()
                got = [event async for event in run.events()]
                result = await asyncio.wait_for(run.wait(), 5)
                self.assertLess(time.monotonic() - began, 0.15 + 1.5)
                self.assertIs(await run.stop(), result)
            self.assertIs(await run.stop(), result)
        self.assertEqual([type(event) for event in got], [DesignEvent, DoneEvent])
        self.assertEqual((result.exit_code, result.end), (0, "passed"))

    async def test_the_blocks_exception_leaves_it(self) -> None:
        self.play(DESIGN, "#hold", "#until-eof", DONE)
        with mock.patch.object(client, "_EXIT_MARGIN", 0.15):
            with self.assertRaises(ValueError):
                async with self.start() as run:
                    raise ValueError("from the body")
        self.assertEqual(run.result.exit_code, 0)


# The string keys each module may name: fields of the --json documents it
# reads, which are not the protocol's, and environment variables.
ALLOWED_KEYS: dict[str, set[str]] = {
    "commands.py": {"valid", "resumable"},
    "_inputs.py": {"loops", "file", "name", "errors", "inputs"},
    "_cli.py": {"PATH"},
}

# The modules that read the protocol by name, or are generated from schemas.
UNCHECKED = {"protocol.py", "options.py", "looprail_model.py"}


def string_keys(source: str) -> list[tuple[str, str]]:
    """Each string a dict is indexed by, got by with get, pop or setdefault,
    or built with as a key, with the code that names it."""
    found: list[tuple[str, str]] = []

    def text(node: ast.AST | None) -> str | None:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return node.value
        return None

    for node in ast.walk(ast.parse(source)):
        keys: list[str | None] = []
        if isinstance(node, ast.Subscript):
            keys = [text(node.slice)]
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in {"get", "pop", "setdefault"}
            and node.args
        ):
            keys = [text(node.args[0])]
        elif isinstance(node, ast.Dict):
            keys = [text(key) for key in node.keys]
        found += [(key, ast.unparse(node)) for key in keys if key is not None]
    return found


class TestNoWireNames(unittest.TestCase):
    def test_no_module_but_protocol_reads_or_writes_a_wire_field_by_name(self) -> None:
        """The client builds replies and reads events only with the types of
        looprail.protocol: no other module indexes a dict by a string, gets
        one by it, or builds one with string keys, but for the --json
        fields and environment variables ALLOWED_KEYS lists."""
        folder = Path(client.__file__).parent
        modules = sorted(path for path in folder.glob("*.py") if path.name not in UNCHECKED)
        self.assertIn(folder / "client.py", modules)
        for path in modules:
            allowed = ALLOWED_KEYS.get(path.name, set())
            for key, code in string_keys(path.read_text()):
                with self.subTest(module=path.name, key=key):
                    self.assertIn(key, allowed, code)

    def test_a_key_outside_the_list_is_found(self) -> None:
        for name in ("commands.py", "_inputs.py"):
            source = (Path(client.__file__).parent / name).read_text()
            added = source + '\nWIRE = {"event": 1}\nobj.get("step")\nobj["reply"]\n'
            keys = {key for key, _ in string_keys(added)} - ALLOWED_KEYS[name]
            self.assertEqual(keys, {"event", "step", "reply"}, name)


if __name__ == "__main__":
    unittest.main()
