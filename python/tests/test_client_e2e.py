"""The client against a real looprail run --std on fixture looprails. Skipped
when cli_path() finds no CLI."""

from __future__ import annotations

import asyncio
import os
import re
import signal
import sys
import tempfile
import time
import tomllib
import unittest
import uuid
from pathlib import Path
from unittest import mock

import looprail
import looprail.client as client
from looprail import Looprail, RunOptions
from looprail.protocol import DoneEvent, Event, RunEvent, StepEvent

try:
    CLI: Path | None = looprail.cli_path()
except looprail.CLINotFoundError:
    CLI = None

# The package's folder, for a child Python that imports it.
SRC = Path(looprail.__file__).resolve().parent.parent

# The worked example of the guide, in the repository's docs/examples/.
EXAMPLE = Path(__file__).resolve().parents[2] / "docs" / "examples" / "python-client"

# Two steps: first sleeps a little, second writes its shell's pid to the
# run folder and sleeps long, so a test acts on a run mid-step.
SLOW = """\
[metadata]
spec_version = "1.2.7"
name = "slow"
description = "Sleeps a little, then long."

[inputs.static]
who = { description = "Who runs it.", schema = { type = "string" } }

[[step.first]]
kind = "shell"
description = "Sleeps a little."
run = ["sleep 0.1"]

[[step.second]]
kind = "shell"
description = "Sleeps long."
needs = ["first"]
run = ["echo $$ > \\"$LOOPRAIL_CURRENT_RUN_DIR/pid\\"; exec sleep 60"]
"""

# As slow, but its second step ends at once when it runs again, so a run
# stopped in it can be continued to the end. RESUME_MARK is the file it
# writes the first time.
RESUMABLE = """\
[metadata]
spec_version = "1.2.7"
name = "resumable"
description = "Sleeps a little, then long the first time only."

[inputs.static]
who = { description = "Who runs it.", schema = { type = "string" } }

[[step.first]]
kind = "shell"
description = "Sleeps a little."
run = ["sleep 0.1"]

[[step.second]]
kind = "shell"
description = "Sleeps long the first time."
needs = ["first"]
run = ["if [ -e \\"$RESUME_MARK\\" ]; then exit 0; fi; touch \\"$RESUME_MARK\\"; exec sleep 60"]
"""

# A child Python that runs slow with a short grace, and says where it is.
CHILD = """\
import asyncio, sys
import looprail
from looprail.protocol import RunEvent, StepEvent

async def main() -> None:
    async with looprail.run("slow", inputs={"who": "child"}, grace=0.2) as run:
        async for event in run.events():
            if isinstance(event, RunEvent) and isinstance(event.dir, str):
                print("DIR", event.dir, flush=True)
            if isinstance(event, StepEvent) and event.step == "second":
                if event.status == "running":
                    print("RUNNING", flush=True)

asyncio.run(main())
"""


@unittest.skipIf(CLI is None, "cli_path() finds no looprail CLI")
class RealCLI(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        assert CLI is not None
        self.cli = CLI
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.project = self.dir / "project"
        looprails = self.project / ".agents" / "looprails"
        looprails.mkdir(parents=True)
        (looprails / "slow.toml").write_text(SLOW)
        (self.dir / "home").mkdir()
        self.state = self.dir / "state"
        state = mock.patch.dict(os.environ, {client.STATE_ENV: str(self.state)})
        state.start()
        self.addCleanup(state.stop)
        self.resume_mark = self.dir / "second-ran"
        self.mark = uuid.uuid4().hex
        self.env = {
            key: value
            for key, value in os.environ.items()
            if key not in {"LOOPRAIL_CURRENT_RUN_DIR", "LOOPRAIL_CLI"}
        }
        self.env.update(
            {
                "HOME": str(self.dir / "home"),
                "LOOPRAIL_RUN_DIR": str(self.dir / "runs"),
                "LOOPRAIL_TELEMETRY": "off",
                "LOOPRAIL_NOTIFY": "off",
                "LOOPRAIL_CLI": str(self.cli),
                "LOOPRAIL_TEST_MARK": self.mark,
                "RESUME_MARK": str(self.resume_mark),
            }
        )

    def start(self, options: RunOptions | None = None, **inputs: str) -> looprail.Run:
        return looprail.run(
            "slow",
            inputs or None,
            options,
            grace=0.2,
            capture_stderr=True,
            cwd=self.project,
            env=self.env,
        )

    def resumable(self) -> Looprail:
        return Looprail.model_validate(tomllib.loads(RESUMABLE))

    def run_object(self, options: RunOptions | None = None) -> looprail.Run:
        return looprail.run(
            self.resumable(),
            {"who": "test"},
            options,
            grace=0.2,
            capture_stderr=True,
            cwd=self.project,
            env=self.env,
        )

    async def interrupted(self) -> str:
        """Runs the resumable Looprail object, and leaves the block in its
        second step. Returns the run folder."""
        folder = ""
        async with self.run_object() as run:
            async for event in run.events():
                if isinstance(event, RunEvent) and isinstance(event.dir, str):
                    folder = event.dir
                if isinstance(event, StepEvent) and event.step == "second":
                    if event.status == "running":
                        deadline = time.monotonic() + 10
                        while not self.resume_mark.exists() and time.monotonic() < deadline:
                            await asyncio.sleep(0.05)
                        break
        self.assertTrue(self.resume_mark.exists(), run.result.stderr)
        self.assertEqual(run.result.end, "interrupted", run.result.stderr)
        self.assertTrue(folder)
        return folder

    async def ended(self, run: looprail.Run) -> list[Event]:
        async with run:
            return await asyncio.wait_for(self.all_events(run), 60)

    async def all_events(self, run: looprail.Run) -> list[Event]:
        return [event async for event in run.events()]

    async def test_a_looprail_objects_run_is_listed_by_its_name_and_resumed(self) -> None:
        folder = await self.interrupted()
        runs = await looprail.list_runs(self.project, env=self.env)
        (info,) = [info for info in runs if info.dir == folder]
        self.assertRegex(info.run, r"^resumable-[0-9a-f]{12}$")
        got = await looprail.status(folder, env=self.env)
        record = got.raw["state"]
        assert isinstance(record, dict) and isinstance(record["file"], str)
        self.assertTrue(
            Path(record["file"]).is_relative_to(self.state / "looprail" / "python"), record
        )
        run = looprail.resume(
            info.run, grace=0.2, capture_stderr=True, cwd=self.project, env=self.env
        )
        events = await self.ended(run)
        self.assertIsInstance(events[-1], DoneEvent)
        self.assertEqual(run.result.end, "passed", run.result.stderr)

    async def test_a_looprail_objects_run_is_continued_by_an_equal_object(self) -> None:
        folder = await self.interrupted()
        run = self.run_object(RunOptions(continue_=True))
        events = await self.ended(run)
        self.assertIsInstance(events[-1], DoneEvent)
        self.assertEqual(run.result.end, "passed", run.result.stderr)
        runs = await looprail.list_runs(self.project, env=self.env)
        self.assertEqual([info.dir for info in runs if re.match("resumable-", info.run)], [folder])

    def marked(self) -> list[int]:
        """The processes that carry this test's mark in their environment."""
        mark = f"LOOPRAIL_TEST_MARK={self.mark}".encode()
        found = []
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            try:
                environ = Path("/proc", pid, "environ").read_bytes()
            except OSError:
                continue
            if mark in environ.split(b"\0"):
                found.append(int(pid))
        return found

    async def test_the_guides_example_runs_and_prints_the_outputs(self) -> None:
        if not EXAMPLE.is_dir():
            self.skipTest(f"no {EXAMPLE}, as in an sdist")
        looprails = self.project / ".agents" / "looprails"
        (looprails / "checks.toml").write_text((EXAMPLE / "checks.toml").read_text())
        for name in ("a", "b"):
            (self.project / name).write_text("")
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            str(EXAMPLE / "run_checks.py"),
            cwd=self.project,
            env={**self.env, "PYTHONPATH": str(SRC)},
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        out, err = await asyncio.wait_for(proc.communicate(), 120)
        self.assertEqual(proc.returncode, 0, err.decode())
        self.assertEqual(out.decode(), "{'files': 2}\n")

    async def test_a_run_is_paused_resumed_and_killed(self) -> None:
        seen: list[str] = []
        async with self.start(who="test") as run:
            async for event in run.events():
                if isinstance(event, RunEvent):
                    if event.controls is True and "pause" not in seen:
                        seen.append("pause")
                        await run.pause()
                    elif event.pause == "paused" and "resume" not in seen:
                        seen.append("resume")
                        await run.resume_run()
                if isinstance(event, StepEvent) and event.step == "second":
                    if event.status == "running" and "kill" not in seen:
                        seen.append("kill")
                        await run.kill()
        self.assertEqual(seen, ["pause", "resume", "kill"])
        self.assertEqual(run.argv[-1], "slow", "the required input went through the inputs event")
        self.assertIsInstance(run.result.done, DoneEvent)
        self.assertEqual((run.result.exit_code, run.result.end), (1, "cancelled"))

    async def test_an_unattended_run_missing_an_input_ends_with_exit_2(self) -> None:
        async with self.start(RunOptions(unattended=True)) as run:
            result = await asyncio.wait_for(run.wait(), 60)
        self.assertEqual(result.exit_code, 2)
        self.assertIn("unattended", result.stderr or "")

    @unittest.skipUnless(Path("/proc/self/environ").exists(), "needs /proc")
    async def test_a_sigkilled_python_leaves_no_process_and_an_interrupted_run(self) -> None:
        child = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            CHILD,
            cwd=self.project,
            env={**self.env, "PYTHONPATH": str(SRC)},
            stdout=asyncio.subprocess.PIPE,
        )
        assert child.stdout is not None
        folder = ""
        while line := await asyncio.wait_for(child.stdout.readline(), 60):
            word, _, rest = line.decode().strip().partition(" ")
            if word == "DIR":
                folder = rest
            if word == "RUNNING":
                break
        self.assertTrue(folder)
        deadline = time.monotonic() + 10
        while not (Path(folder) / "pid").exists() and time.monotonic() < deadline:
            await asyncio.sleep(0.05)
        self.assertGreaterEqual(len(self.marked()), 3, "the CLI, its runner and the step")
        child.send_signal(signal.SIGKILL)
        await child.wait()
        deadline = time.monotonic() + 10
        while self.marked() and time.monotonic() < deadline:
            await asyncio.sleep(0.1)
        self.assertEqual(self.marked(), [], "processes of the run outlived it")
        got = await looprail.status(folder, env=self.env)
        self.assertEqual(got.end, "interrupted")


if __name__ == "__main__":
    unittest.main()
