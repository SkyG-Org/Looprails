"""The looprail commands that print JSON with --json, run from asyncio.

list_runs() is looprail runs --json, status() looprail runs status --json and
validate() looprail validate --json. Each finds the CLI with cli_path(), so a
missing one raises CLINotFoundError, and returns a small typed result that
keeps the whole JSON it read as raw. These read --json output, not the --std
protocol, whose lines only looprail.protocol reads.
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from looprail._cli import cli_path
from looprail._inputs import LooprailArg
from looprail.client import looprail_argument, write_temp
from looprail.looprail_model import Looprail
from looprail.protocol import JSON


class CommandError(Exception):
    """A looprail command failed: code is its exit code, stderr what it
    wrote there."""

    def __init__(self, argv: list[str], code: int, stderr: str) -> None:
        self.argv = argv
        self.code = code
        self.stderr = stderr
        super().__init__(f"{' '.join(argv[1:])} exited {code}: {stderr.strip()}")


def _object(value: JSON, what: str) -> dict[str, JSON]:
    if not isinstance(value, dict):
        raise CommandError([what], 0, f"printed {type(value).__name__}, not an object")
    return value


def _str(obj: Mapping[str, JSON], key: str) -> str | None:
    value = obj.get(key)
    return value if isinstance(value, str) else None


def _int(obj: Mapping[str, JSON], key: str) -> int | None:
    value = obj.get(key)
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _dict(obj: Mapping[str, JSON], key: str) -> dict[str, JSON]:
    value = obj.get(key)
    return value if isinstance(value, dict) else {}


def _list(obj: Mapping[str, JSON], key: str) -> list[JSON]:
    value = obj.get(key)
    return value if isinstance(value, list) else []


async def _json(
    argv: list[str],
    ok: tuple[int, ...] = (0,),
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
) -> JSON:
    proc = await asyncio.create_subprocess_exec(
        *argv,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        cwd=cwd,
        env=None if env is None else dict(env),
    )
    out, err = await proc.communicate()
    code = proc.returncode
    assert code is not None
    stderr = err.decode("utf-8", "replace")
    if code not in ok:
        raise CommandError(argv, code, stderr)
    try:
        return json.loads(out)
    except ValueError as exc:
        raise CommandError(argv, code, f"printed no JSON: {exc}. {stderr}") from exc


@dataclass(frozen=True)
class RunInfo:
    """One run of looprail runs: its name, folder, looprail, state and
    whether it can be resumed."""

    run: str
    dir: str
    loop: str
    state: str
    steps: str
    started: str
    resumable: bool
    raw: dict[str, JSON] = field(repr=False)


async def list_runs(
    project: str | os.PathLike[str] | None = None,
    cli: str | os.PathLike[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
) -> list[RunInfo]:
    """The runs of project, the working directory when None."""
    argv = [str(cli_path(cli)), "runs", "--json"]
    if project is not None:
        argv += ["--project", os.fspath(project)]
    got = await _json(argv, env=env)
    runs: list[RunInfo] = []
    for item in got if isinstance(got, list) else []:
        obj = _object(item, "runs")
        runs.append(
            RunInfo(
                run=_str(obj, "run") or "",
                dir=_str(obj, "dir") or "",
                loop=_str(obj, "loop") or "",
                state=_str(obj, "state") or "",
                steps=_str(obj, "steps") or "",
                started=_str(obj, "started") or "",
                resumable=obj.get("resumable") is True,
                raw=obj,
            )
        )
    return runs


@dataclass(frozen=True)
class RunStatus:
    """A run as looprail runs status --json prints it.

    end is how it ended, passed, failed, cancelled or interrupted, and None
    while it goes; exit its exit code then. waiting holds the questions it
    waits on. raw is the whole JSON, with the steps and the checkpoint.
    """

    loop: str
    started: str
    finished: str | None
    end: str | None
    exit: int | None
    outputs: dict[str, JSON]
    waiting: list[JSON]
    raw: dict[str, JSON] = field(repr=False)


async def status(
    run: str | os.PathLike[str],
    project: str | os.PathLike[str] | None = None,
    cli: str | os.PathLike[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
) -> RunStatus:
    """The status of run: a run folder, or the name of a run of project."""
    argv = [str(cli_path(cli)), "runs", "status", "--json"]
    if project is not None:
        argv += ["--project", os.fspath(project)]
    argv.append(os.fspath(run))
    obj = _object(await _json(argv, env=env), "runs status")
    state = _dict(obj, "state")
    end = _str(state, "end")
    return RunStatus(
        loop=_str(state, "loop") or "",
        started=_str(state, "started") or "",
        finished=_str(state, "finished"),
        end=end or None,
        exit=_int(state, "exit"),
        outputs=_dict(state, "outputs"),
        waiting=_list(obj, "waiting"),
        raw=obj,
    )


@dataclass(frozen=True)
class LoadError:
    """One reason a looprail does not load: the field, the message and the
    rule it broke, with the errors of the looprail it names under loop."""

    field: str
    message: str
    rule: str | None
    loop: str | None
    errors: list[LoadError]


@dataclass(frozen=True)
class Validation:
    """What looprail validate found: valid, or the errors."""

    file: str
    valid: bool
    errors: list[LoadError]


def _load_error(value: JSON) -> LoadError:
    obj = _object(value, "validate")
    return LoadError(
        field=_str(obj, "field") or "",
        message=_str(obj, "message") or "",
        rule=_str(obj, "rule"),
        loop=_str(obj, "loop"),
        errors=[_load_error(item) for item in _list(obj, "errors")],
    )


async def validate(
    looprail: LooprailArg,
    cli: str | os.PathLike[str] | None = None,
    *,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
) -> Validation:
    """Checks looprail, with every looprail it runs. It takes what run()
    takes; a Looprail is written to a temporary .json file first."""
    exe = str(cli_path(cli))
    temp: Path | None = None
    if isinstance(looprail, Looprail):
        temp = looprail = write_temp(looprail)
    try:
        argv = [exe, "validate", "--json", looprail_argument(looprail)]
        obj = _object(await _json(argv, ok=(0, 2), cwd=cwd, env=env), "validate")
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    return Validation(
        file=_str(obj, "file") or "",
        valid=obj.get("valid") is True,
        errors=[_load_error(item) for item in _list(obj, "errors")],
    )
