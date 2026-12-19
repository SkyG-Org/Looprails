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
import itertools
import json
import os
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


def looprail_argument(looprail: LooprailArg) -> str:
    """The argument the CLI takes for looprail, which must not be a Looprail.

    A str is passed as it is: a name, as checks, or a path, as checks.toml.
    A path-like is always a file, so a bare file name gets ./ before it.
    """
    if isinstance(looprail, Looprail):
        raise TypeError("a Looprail is written to a file first")
    if isinstance(looprail, str):
        if looprail == "-":
            raise ValueError('"-" reads the looprail from stdin, which carries the replies')
        return looprail
    text = os.fspath(looprail)
    if os.sep not in text and (os.altsep is None or os.altsep not in text):
        text = os.curdir + os.sep + text
    return text


def write_temp(looprail: Looprail) -> Path:
    """Writes looprail to a new temporary .json file, the caller's to
    delete."""
    fd, name = tempfile.mkstemp(prefix="looprail-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as out:
        out.write(looprail.model_dump_json(exclude_unset=True))
    return Path(name)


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
        self._temp: Path | None = None
        self._proc: asyncio.subprocess.Process | None = None
        self._queue: asyncio.Queue[Event | Exception | None] = asyncio.Queue()
        self._reader: asyncio.Task[None] | None = None
        self._stderr: asyncio.Task[bytes] | None = None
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
            self._temp = write_temp(self._looprail)
            self._argv = [
                looprail_argument(self._temp) if arg == _PLACEHOLDER else arg for arg in self._argv
            ]
        try:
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
        except BaseException:
            self._remove_temp()
            raise
        if self._proc.stderr is not None:
            self._stderr = asyncio.create_task(self._proc.stderr.read())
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

    async def _read(self) -> None:
        proc = self._started()
        try:
            await self._read_lines(proc)
        except Exception as exc:
            # events() raises it, and the result still comes.
            self._queue.put_nowait(exc)
        code = await proc.wait()
        stderr = None
        if self._stderr is not None:
            try:
                data = await asyncio.wait_for(asyncio.shield(self._stderr), _EXIT_MARGIN)
            except TimeoutError:
                # A runner the CLI started may still hold stderr open.
                self._stderr.cancel()
                data = b""
            stderr = data.decode("utf-8", "replace")
        done = self._done
        outputs: dict[str, JSON] = {}
        end = None
        if done is not None:
            outputs = {} if isinstance(done.outputs, Unset) else dict(done.outputs)
            end = None if isinstance(done.end, Unset) else done.end
        self._result = RunResult(code, end, outputs, done, stderr)
        self._remove_temp()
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
        to exit, then SIGTERM and SIGKILL its process group.
        """
        proc = self._proc
        if proc is None:
            self._remove_temp()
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
                await asyncio.wait_for(asyncio.shield(proc.wait()), wait)
            except TimeoutError:
                continue
        try:
            await asyncio.wait_for(asyncio.shield(self._reader), _EXIT_MARGIN * 2)
        except TimeoutError:
            # Something the CLI started still holds its stdout open.
            self._reader.cancel()
            self._remove_temp()
            raise
        return self.result

    def _remove_temp(self) -> None:
        if self._temp is not None:
            with contextlib.suppress(FileNotFoundError):
                self._temp.unlink()
            self._temp = None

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


# Stands in the argv for the temporary file of a Looprail, written at start.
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
    a path such as checks.toml; a path-like, always a file; or a Looprail,
    written to a temporary .json file that is gone once the run ends.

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
    argv.append(_PLACEHOLDER if model is not None else looprail_argument(looprail))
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
    argv.append(run)
    return Run(argv, grace=grace, capture_stderr=capture_stderr, cwd=cwd, env=env)
