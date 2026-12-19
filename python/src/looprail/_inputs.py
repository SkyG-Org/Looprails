"""Whether a looprail has a required input, read before its run starts.

run() gives its inputs through the run's inputs event when it can, so they
stay off the command line, which any local user can read. The CLI sends that
event only while a required input, one with no default, is missing, and never
to an unattended run. So run() first reads the looprail's static inputs: from
a Looprail object, from its .toml or .json file, or for a bare name from
looprail list --json, which finds it as looprail run does. This reads the
looprail file format and --json output, not the --std protocol.
"""

from __future__ import annotations

import asyncio
import json
import os
import tomllib
from collections.abc import Mapping
from pathlib import Path

from pydantic import ValidationError

from looprail.looprail_model import Looprail
from looprail.protocol import JSON, InputsEventFieldsItem, ProtocolError, Unset

LooprailArg = str | os.PathLike[str] | Looprail


def required_in(model: Looprail) -> bool:
    """Whether model declares a static input with no default."""
    static = model.inputs.static if model.inputs is not None else None
    return any("default" not in given.model_fields_set for given in (static or {}).values())


def is_name(text: str, cwd: str | os.PathLike[str] | None) -> bool:
    """Whether looprail run takes text as a bare name, such as checks: it has
    no folder, no .toml or .json ending, and no file of that name in cwd."""
    if "/" in text or "\\" in text:
        return False
    if Path(text).suffix.lower() in {".toml", ".json"}:
        return False
    return not (Path(cwd or os.curdir) / text).exists()


def _parse(path: Path) -> JSON:
    text = path.read_text(encoding="utf-8")
    if path.suffix.lower() == ".json" or text.lstrip().startswith("{"):
        return json.loads(text)
    return tomllib.loads(text)


def _file_required(path: Path) -> bool | None:
    try:
        return required_in(Looprail.model_validate(_parse(path)))
    except (OSError, ValueError, ValidationError):
        return None


async def _listed_required(
    name: str,
    cli: str,
    cwd: str | os.PathLike[str] | None,
    env: Mapping[str, str] | None,
) -> bool | None:
    proc = await asyncio.create_subprocess_exec(
        cli,
        "list",
        "--json",
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        cwd=cwd,
        env=None if env is None else dict(env),
    )
    out, _ = await proc.communicate()
    if proc.returncode != 0:
        return None
    try:
        listing = json.loads(out)
    except ValueError:
        return None
    loops = listing.get("loops") if isinstance(listing, dict) else None
    found = [
        entry
        for entry in (loops if isinstance(loops, list) else [])
        if isinstance(entry, dict)
        and isinstance(entry.get("file"), str)
        and name in {entry.get("name"), Path(str(entry.get("file"))).stem}
    ]
    if len({str(entry.get("file")) for entry in found}) != 1 or found[0].get("errors"):
        return None
    fields = found[0].get("inputs")
    try:
        items = [InputsEventFieldsItem.from_json(f) for f in (fields or [])]
    except (ProtocolError, TypeError):
        return None
    return any(isinstance(item.default, Unset) for item in items)


async def has_required_input(
    looprail: LooprailArg,
    cli: str,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
) -> bool | None:
    """Whether the looprail run would take declares a static input with no
    default, or None when it cannot be told, as for a file that does not
    load or a name that is not one looprail's."""
    if isinstance(looprail, Looprail):
        return required_in(looprail)
    text = os.fspath(looprail)
    if isinstance(looprail, str) and is_name(text, cwd):
        try:
            return await _listed_required(text, cli, cwd, env)
        except OSError:
            return None
    path = Path(text)
    if cwd is not None and not path.is_absolute():
        path = Path(cwd) / path
    return _file_required(path)
