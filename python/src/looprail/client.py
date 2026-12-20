"""The asyncio client of a looprail run.

run() starts looprail run --std --stop-with-parent, and resume() looprail runs
resume --std --stop-with-parent, each in its own process group with stdin and
stdout piped. The handle reads the run's events as the types of
looprail.protocol and writes each reply as one of them, so no caller writes or
parses a line of the protocol. Leaving its async with block stops a run that
is still going, and --stop-with-parent stops it when this process dies.
"""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import hashlib
import itertools
import json
import os
import re
import signal as signals
import tempfile
from collections.abc import AsyncIterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from types import TracebackType
from typing import TypeVar

from looprail._cli import cli_path
from looprail._inputs import LooprailArg, has_required_input
from looprail.looprail_model import Looprail
from looprail.options import ResumeOptions, RunOptions
from looprail.protocol import (
    JSON,
    UNSET,
    AnswerReply,
    AuthorizeReply,
    AuthorizeReplyAuthorize,
    ConfirmReply,
    ConfirmReplyConfirm,
    ContinueReply,
    ControlReply,
    DoneEvent,
    ErrorEvent,
    Event,
    InputsEvent,
    InputsReply,
    ProtocolError,
    Reply,
    SignalReply,
    TitleReply,
    Unset,
    event_from_json,
)

# The longest line of the protocol, events.MaxLineBytes in the Go code.
MAX_LINE = 16 << 20

# How long the CLI has to exit, past the grace of --stop-with-parent, once
# stdin ended, before the client signals it.
_EXIT_MARGIN = 5.0

# The grace of --stop-with-parent given alone.
DEFAULT_GRACE = 10.0

# The folder of the user's state files, with ~/.local/state when unset.
STATE_ENV = "XDG_STATE_HOME"


class RunEndedError(Exception):
    """A reply was sent to a run whose CLI has already ended."""


class ReplyRefusedError(Exception):
    """The run refused a reply this handle sent, with an error event.

    error is that event; the message holds the run's own message.
    """

    def __init__(self, error: ErrorEvent) -> None:
        self.error = error
        text = f"the run refused the reply {_text(error.reply)}: {error.error}"
        about = [
            f"{what} {_text(value)}"
            for what, value in (
                ("field", error.field),
                ("question", error.id),
                ("step", error.step),
            )
            if not isinstance(value, Unset)
        ]
        if about:
            text += f" ({', '.join(about)})"
        if not isinstance(error.message, Unset):
            text += f": {error.message}"
        super().__init__(text)


def _text(value: str | Unset) -> str:
    return "" if isinstance(value, Unset) else value


@dataclass(frozen=True)
class RunResult:
    """How the run ended.

    exit_code is the CLI's exit code: 0 passed, 1 a step failed, 2 the
    invocation, the file or a run that would ask a person with nobody to ask,
    and 130 a cancel before any step. A CLI a signal killed has the negative
    signal number, as asyncio gives it. end and outputs come from the done
    event; with none, as when the CLI was killed, end is None and outputs is
    empty. stderr is what the CLI wrote there when the caller captured it.
    """

    exit_code: int
    end: str | None
    outputs: dict[str, JSON]
    done: DoneEvent | None
    stderr: str | None = None

    @property
    def passed(self) -> bool:
        return self.exit_code == 0


T = TypeVar("T")


def _unset(value: T | None) -> T | Unset:
    return UNSET if value is None else value


def _grace_flag(grace: float | None) -> str:
    if grace is None:
        return "--stop-with-parent"
    if grace <= 0:
        raise ValueError(f"grace is {grace}: it must be above 0 seconds")
    return f"--stop-with-parent={max(1, round(grace * 1000))}ms"


def _looks_like_json(text: str) -> bool:
    """Whether the CLI takes text, given alone, as the inputs."""
    return text.strip().startswith("{")


def looprail_argument(looprail: LooprailArg) -> str:
    """The argument the CLI takes for looprail, which must not be a Looprail.

    A str is passed as it is: a name, as checks, or a path, as checks.toml.
    It must not start with -, which the CLI reads as a flag, nor look like
    JSON, which it reads as the inputs. A path-like is always a file, so a
    bare file name, or one that starts with - or looks like JSON, gets ./
    before it.
    """
    if isinstance(looprail, Looprail):
        raise TypeError("a Looprail is written to a file first")
    if isinstance(looprail, str):
        if looprail == "-":
            raise ValueError('"-" reads the looprail from stdin, which carries the replies')
        if looprail.startswith("-"):
            raise ValueError(
                f"{looprail!r} starts with -, which the CLI reads as a flag: "
                "pass a Path for a file of that name"
            )
        if _looks_like_json(looprail):
            raise ValueError(
                f"{looprail!r} looks like JSON, which the CLI reads as the inputs: "
                "pass a Path for a file of that name"
            )
        return looprail
    text = os.fspath(looprail)
    bare = os.sep not in text and (os.altsep is None or os.altsep not in text)
    if bare or text.startswith("-") or _looks_like_json(text):
        text = os.curdir + os.sep + text
    return text


def write_temp(looprail: Looprail) -> Path:
    """Writes looprail to a new temporary .json file, the caller's to
    delete."""
    fd, name = tempfile.mkstemp(prefix="looprail-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as out:
        out.write(looprail.model_dump_json(exclude_unset=True))
    return Path(name)


def state_folder() -> Path:
    """The folder that holds the files of the Looprail objects run() runs:
    looprail/python under $XDG_STATE_HOME, or under ~/.local/state when it
    is unset."""
    base = os.environ.get(STATE_ENV) or ""
    root = Path(base) if os.path.isabs(base) else Path.home() / ".local" / "state"
    return root / "looprail" / "python"


def write_kept(looprail: Looprail) -> Path:
    """Writes looprail to its own file, kept so its runs can be resumed.

    The file is <state_folder()>/<hash>/<metadata.name>.json, where hash is
    the first 16 hex digits of the SHA-256 of the JSON it holds, so an equal
    Looprail gets the same file, and so the same run folder, and a changed
    one a new file. It is written only when missing, and never deleted: the
    runs started from it reopen it when they continue.
    """
    text = looprail.model_dump_json(exclude_unset=True)
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
    name = re.sub(r"[^A-Za-z0-9._-]", "-", looprail.metadata.name) or "looprail"
    folder = state_folder() / digest
    path = folder / f"{name}.json"
    if path.is_file():
        return path
    folder.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=folder, prefix=f".{name}-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            out.write(text)
        os.replace(temp, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(temp)
        raise
    return path


async def _exited(proc: asyncio.subprocess.Process) -> int:
    """Waits for proc to exit, and returns its exit code. On older Pythons,
    such as 3.11, Process.wait() also waits for its pipes to close, which a
    child the CLI started may hold open, so this watches returncode too."""
    wait = asyncio.ensure_future(proc.wait())
    try:
        while proc.returncode is None and not wait.done():
            await asyncio.wait({wait}, timeout=0.1)
    finally:
        wait.cancel()
    code = proc.returncode
    assert code is not None
    return code


class Run:
    """A run of the CLI, started by run() or resume().

    Use it as async with: entering starts the CLI, and leaving stops the run
    if it still goes, by ending stdin, so the run stops as interrupted with
    its checkpoint kept. events() reads the run's events, the reply methods
    answer it, and result says how it ended once it has.
    """

    def __init__(
        self,
        argv: list[str],
        *,
        looprail: Looprail | None = None,
        source: LooprailArg | None = None,
        inputs: Mapping[str, JSON] | None = None,
        unattended: bool = False,
        grace: float | None = None,
        capture_stderr: bool = False,
        cwd: str | os.PathLike[str] | None = None,
        env: Mapping[str, str] | None = None,
    ) -> None:
        self._argv = argv
        self._looprail = looprail
        self._source = source
        self._inputs = None if inputs is None else dict(inputs)
        self._unattended = unattended
        self._answer: dict[str, JSON] | None = None
        self._grace = DEFAULT_GRACE if grace is None else grace
        self._capture = capture_stderr
        self._cwd = cwd
        self._env = None if env is None else dict(env)
        self._proc: asyncio.subprocess.Process | None = None
        self._queue: asyncio.Queue[Event | Exception | None] = asyncio.Queue()
        self._reader: asyncio.Task[None] | None = None
        self._stderr: asyncio.Task[None] | None = None
        self._err = bytearray()
        self._result: RunResult | None = None
        self._done: DoneEvent | None = None
        self._ids = itertools.count(1)
        self._sent: set[str] = set()
        self._refused: list[ReplyRefusedError] = []
        self._raised: set[int] = set()
        self._write = asyncio.Lock()

    @property
    def argv(self) -> list[str]:
        """The command line the CLI runs with, once started."""
        return list(self._argv)

    @property
    def pid(self) -> int:
        """The CLI's process id, which is also its process group's."""
        return self._started().pid

    @property
    def result(self) -> RunResult:
        """How the run ended. Raises RuntimeError while it goes."""
        if self._result is None:
            raise RuntimeError("the run has not ended: await wait() or read events() to the end")
        return self._result

    @property
    def ended(self) -> bool:
        return self._result is not None

    async def start(self) -> Run:
        """Starts the CLI. async with calls it."""
        if self._proc is not None:
            raise RuntimeError("the run was already started")
        if self._inputs is not None:
            await self._place_inputs()
        if self._looprail is not None:
            kept = looprail_argument(write_kept(self._looprail))
            self._argv = [kept if arg == _PLACEHOLDER else arg for arg in self._argv]
        self._proc = await asyncio.create_subprocess_exec(
            *self._argv,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE if self._capture else None,
            cwd=self._cwd,
            env=self._env,
            start_new_session=True,
            limit=MAX_LINE + 1,
        )
        if self._proc.stderr is not None:
            self._stderr = asyncio.create_task(self._read_stderr(self._proc.stderr))
        self._reader = asyncio.create_task(self._read())
        return self

    async def _place_inputs(self) -> None:
        """Puts the inputs where the run takes them: in the reply to its
        inputs event when one will come, which keeps them off the command
        line, else on the command line. An attended run sends that event
        when a required input is missing, so a looprail that declares one
        gets none on the command line. Whichever way, the first inputs event
        is answered with them."""
        assert self._inputs is not None
        self._answer = self._inputs
        source = self._looprail if self._looprail is not None else self._source
        if not self._unattended and source is not None:
            required = await has_required_input(source, self._argv[0], self._cwd, self._env)
            if required is True:
                return
        self._argv.append(json.dumps(self._inputs))

    async def __aenter__(self) -> Run:
        return await self.start()

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        if exc is None:
            await self.stop()
            return
        # The block's exception goes on, not one of stopping the run.
        with contextlib.suppress(Exception):
            await self.stop()

    def _started(self) -> asyncio.subprocess.Process:
        if self._proc is None:
            raise RuntimeError("the run is not started: use async with, or await start()")
        return self._proc

    async def _read_lines(self, proc: asyncio.subprocess.Process) -> None:
        stdout = proc.stdout
        assert stdout is not None
        while True:
            try:
                line = await stdout.readline()
            except ValueError as exc:
                self._queue.put_nowait(ProtocolError(f"a line longer than {MAX_LINE} bytes: {exc}"))
                continue
            if not line:
                break
            if not line.strip():
                continue
            try:
                event = event_from_json(json.loads(line))
            except ValueError as exc:
                self._queue.put_nowait(ProtocolError(f"a line that is not JSON: {exc}"))
                continue
            except ProtocolError as exc:
                self._queue.put_nowait(exc)
                continue
            if event is None:
                continue
            if isinstance(event, DoneEvent):
                self._done = event
            if isinstance(event, InputsEvent) and self._answer is not None:
                inputs, self._answer = self._answer, None
                self._queue.put_nowait(event)
                with contextlib.suppress(RunEndedError):
                    await self.send(InputsReply(inputs=inputs))
                continue
            if (
                isinstance(event, ErrorEvent)
                and not isinstance(event.reply, Unset)
                and event.reply in self._sent
            ):
                refused = ReplyRefusedError(event)
                self._refused.append(refused)
                self._queue.put_nowait(refused)
                continue
            self._queue.put_nowait(event)

    async def _read_stderr(self, stream: asyncio.StreamReader) -> None:
        while chunk := await stream.read(1 << 16):
            self._err += chunk

    async def _read(self) -> None:
        proc = self._started()
        lines = asyncio.create_task(self._read_lines(proc))
        exited = asyncio.create_task(_exited(proc))
        await asyncio.wait({lines, exited}, return_when=asyncio.FIRST_COMPLETED)
        code = await exited
        # Once the CLI has exited, its pipes get a margin to end: a child it
        # started may still hold them open.
        pipes = {task for task in (lines, self._stderr) if task is not None and not task.done()}
        if pipes:
            await asyncio.wait(pipes, timeout=_EXIT_MARGIN)
        cut = [task for task in pipes if not task.done()]
        for task in cut:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if cut:
            # Closes the pipes this process holds, which asyncio leaves open
            # while a child still holds the other end; the CLI has exited.
            transport = getattr(proc, "_transport", None)
            if isinstance(transport, asyncio.SubprocessTransport):
                transport.close()
        if not lines.cancelled() and lines.exception() is not None:
            # events() raises it, and the result still comes.
            exc = lines.exception()
            assert isinstance(exc, Exception)
            self._queue.put_nowait(exc)
        stderr = None if self._stderr is None else self._err.decode("utf-8", "replace")
        done = self._done
        outputs: dict[str, JSON] = {}
        end = None
        if done is not None:
            outputs = {} if isinstance(done.outputs, Unset) else dict(done.outputs)
            end = None if isinstance(done.end, Unset) else done.end
        self._result = RunResult(code, end, outputs, done, stderr)
        self._queue.put_nowait(None)

    async def events(self) -> AsyncIterator[Event]:
        """The run's events, in order, until the CLI ends.

        An event or field this package does not know is skipped, never
        raised. An inputs event that run()'s inputs answered comes too, with
        the answer already sent: answer it again only once a refusal says a
        value is wrong. A reply of this handle that the run refuses raises
        ReplyRefusedError where its error event comes; call events() again to
        read on from there.
        """
        self._started()
        while True:
            item = await self._queue.get()
            if item is None:
                self._queue.put_nowait(None)
                return
            if isinstance(item, Exception):
                self._raised.add(id(item))
                raise item
            yield item

    async def wait(self) -> RunResult:
        """Waits for the CLI to end, and returns the result.

        Raises ReplyRefusedError for a refused reply that events() has not
        raised; result holds the result all the same.
        """
        self._started()
        assert self._reader is not None
        await asyncio.shield(self._reader)
        for refused in self._refused:
            if id(refused) not in self._raised:
                self._raised.add(id(refused))
                raise refused
        return self.result

    async def stop(self) -> RunResult:
        """Stops the run if it still goes, and returns the result.

        It ends stdin, which stops the run as interrupted with its checkpoint
        kept, then gives the CLI the grace of --stop-with-parent and a margin
        to exit, then SIGTERM and SIGKILL its process group. Once the CLI
        has exited, its stdout gets the same margin to end. Stopping a run
        that has ended returns its result.
        """
        proc = self._proc
        if proc is None:
            raise RuntimeError("the run was never started")
        assert self._reader is not None
        stdin = proc.stdin
        if stdin is not None and not stdin.is_closing():
            stdin.close()
            with contextlib.suppress(OSError):
                await stdin.wait_closed()
        for sig, wait in (
            (None, self._grace + _EXIT_MARGIN),
            (signals.SIGTERM, _EXIT_MARGIN),
            (signals.SIGKILL, None),
        ):
            if proc.returncode is not None:
                break
            if sig is not None:
                with contextlib.suppress(ProcessLookupError, PermissionError):
                    os.killpg(proc.pid, sig)
            try:
                await asyncio.wait_for(_exited(proc), wait)
            except TimeoutError:
                continue
        # The reader ends within the margin of the CLI's exit.
        await asyncio.shield(self._reader)
        return self.result

    async def send(self, reply: Reply) -> str:
        """Writes reply as one line, and returns its id.

        A reply with no id gets one of this handle's, so the error event of a
        refusal names it, and events() raises ReplyRefusedError for it.
        """
        proc = self._started()
        if isinstance(reply.id, Unset):
            reply = dataclasses.replace(reply, id=f"py{next(self._ids)}")
        assert isinstance(reply.id, str)
        line = json.dumps(reply.to_json(), separators=(",", ":")) + "\n"
        stdin = proc.stdin
        if stdin is None or stdin.is_closing() or proc.returncode is not None:
            raise RunEndedError("the run has ended, so it takes no reply")
        self._sent.add(reply.id)
        async with self._write:
            try:
                stdin.write(line.encode("utf-8"))
                await stdin.drain()
            except (BrokenPipeError, ConnectionResetError) as exc:
                raise RunEndedError("the run has ended, so it takes no reply") from exc
        return reply.id

    async def answer(
        self,
        question: str,
        *,
        action: str | None = None,
        text: str | None = None,
        values: JSON | Unset = UNSET,
        files: Sequence[str] | None = None,
    ) -> str:
        """Answers the question event whose id is question, with one of its
        choices as action, text, a typed question's values, or files."""
        return await self.send(
            AnswerReply(
                answer=question,
                action=_unset(action),
                text=_unset(text),
                values=values,
                files=UNSET if files is None else list(files),
            )
        )

    async def give_inputs(
        self, inputs: Mapping[str, JSON] | None = None, *, cancel: bool = False
    ) -> str:
        """Answers an inputs event with the inputs it asked for, or with
        cancel ends the run before any step."""
        return await self.send(
            InputsReply(inputs=dict(inputs or {}), cancel=True if cancel else UNSET)
        )

    async def confirm(
        self,
        start: bool = True,
        *,
        inputs: Mapping[str, JSON] | None = None,
        models: Mapping[str, int | None] | None = None,
        limits: Mapping[str, int] | None = None,
        kinds: Mapping[str, int] | None = None,
    ) -> str:
        """Answers a confirm event: start the run with the choices, or not."""
        return await self.send(
            ConfirmReply(
                confirm=ConfirmReplyConfirm(
                    start=start,
                    inputs=UNSET if inputs is None else dict(inputs),
                    models=UNSET if models is None else dict(models),
                    limits=UNSET if limits is None else dict(limits),
                    kinds=UNSET if kinds is None else dict(kinds),
                )
            )
        )

    async def authorize(
        self,
        form: str,
        action: str,
        *,
        url: str | None = None,
        method: str | None = None,
        text: str | None = None,
    ) -> str:
        """Answers the authorize event whose id is form: paste with url,
        retry or cancel, or for a harness method, input or skip."""
        return await self.send(
            AuthorizeReply(
                authorize=AuthorizeReplyAuthorize(
                    form=form,
                    action=action,
                    url=_unset(url),
                    method=_unset(method),
                    text=_unset(text),
                )
            )
        )

    async def proceed(self, go: bool = True) -> str:
        """Answers a proceed event: go on though the checkpoint no longer
        matches, or with go false end the run."""
        return await self.send(ContinueReply(continue_=go, question="proceed"))

    async def checkpoint(self, resume: bool = True) -> str:
        """Answers a checkpoint event: continue from the checkpoint, or with
        resume false start from the first step."""
        return await self.send(ContinueReply(continue_=resume, question="checkpoint"))

    async def pause(self) -> str:
        """Pauses the run, once its run event says it takes controls."""
        return await self.send(ControlReply(control="pause"))

    async def resume_run(self) -> str:
        """Resumes a paused run."""
        return await self.send(ControlReply(control="resume"))

    async def kill(self) -> str:
        """Kills the run."""
        return await self.send(ControlReply(control="kill"))

    async def signal(self, step: str, *, fail: bool = False, message: str | None = None) -> str:
        """Sends a signal to the wait step on until.signal named step: it
        releases the step, or with fail fails it."""
        return await self.send(
            SignalReply(signal=step, fail=True if fail else UNSET, message=_unset(message))
        )

    async def title(self, text: str) -> str:
        """Sets the run's title, or with an empty text clears a person's."""
        return await self.send(TitleReply(title=text))


# Stands in the argv for the file of a Looprail, written at start.
_PLACEHOLDER = "\0looprail\0"


def run(
    looprail: LooprailArg,
    inputs: Mapping[str, JSON] | None = None,
    options: RunOptions | None = None,
    cli: str | os.PathLike[str] | None = None,
    *,
    grace: float | None = None,
    capture_stderr: bool = False,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
) -> Run:
    """A run of looprail, started by async with.

    looprail is what the CLI reads: a str as it is, a name such as checks or
    a path such as checks.toml, which must not start with - or look like
    JSON; a path-like, always a file; or a Looprail, written to a .json file
    under state_folder() named by its content, which write_kept() says, and
    kept, so resume() or RunOptions(continue_=True) with an equal Looprail
    and inputs continues the run.

    inputs answer the run's inputs event, written to stdin, so no other user
    reads them on the command line. The CLI sends that event only while a
    required input is missing, and never to an unattended run, so at start
    the client reads the looprail's inputs: the Looprail's own, its file's,
    or for a name those looprail list --json gives. In an attended run of a
    looprail that declares a required input, the inputs go only through the
    event. Otherwise, or when its inputs cannot be read, they go on the
    command line, the one way the CLI takes them then, and the first inputs
    event that still comes is answered with them.

    options are the flags of looprail run. cli
    goes to cli_path(), which raises CLINotFoundError when it finds no CLI.
    grace is the seconds --stop-with-parent gives the run to stop, 10 by
    default. With capture_stderr, the result holds what the CLI wrote
    there; else it goes to this process's stderr.
    """
    if options is not None and not isinstance(options, RunOptions):
        raise TypeError(f"run() takes RunOptions, not {type(options).__name__}")
    argv = [str(cli_path(cli)), "run", "--std", _grace_flag(grace)]
    if options is not None:
        argv += options.to_args()
    model = looprail if isinstance(looprail, Looprail) else None
    # -- ends the flags, so the looprail is never read as one.
    argv += ["--", _PLACEHOLDER if model is not None else looprail_argument(looprail)]
    return Run(
        argv,
        looprail=model,
        source=looprail,
        inputs=inputs,
        unattended=options is not None and options.unattended,
        grace=grace,
        capture_stderr=capture_stderr,
        cwd=cwd,
        env=env,
    )


def resume(
    run: str,
    options: ResumeOptions | None = None,
    cli: str | os.PathLike[str] | None = None,
    *,
    grace: float | None = None,
    capture_stderr: bool = False,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
) -> Run:
    """A resume of the stopped run named run, or by a unique prefix of its
    name, started by async with. The CLI reads its looprail and inputs from
    the run's checkpoint. options are the flags of looprail runs resume; the
    rest is as run() takes it.
    """
    if options is not None and not isinstance(options, ResumeOptions):
        raise TypeError(f"resume() takes ResumeOptions, not {type(options).__name__}")
    argv = [str(cli_path(cli)), "runs", "resume", "--std", _grace_flag(grace)]
    if options is not None:
        argv += options.to_args()
    # -- ends the flags, so run is never read as one.
    argv += ["--", run]
    return Run(argv, grace=grace, capture_stderr=capture_stderr, cwd=cwd, env=env)
