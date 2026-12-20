# looprail

The Python package for running looprails. It carries the `looprail` CLI, an asyncio client that drives a run, the types of the standard protocol, and `Looprail`, a model of a looprail file.

## What the wheel holds

| Wheel | Holds | Platforms |
| ----- | ----- | --------- |
| `manylinux_2_17_x86_64.musllinux_1_1_x86_64` | The package and the `looprail` CLI of the same commit | Linux on x86-64, glibc or musl |
| `manylinux_2_17_aarch64.musllinux_1_1_aarch64` | The package and the CLI | Linux on arm64, glibc or musl |
| `macosx_11_0_arm64` | The package and the CLI | macOS 11 or later on Apple silicon |
| `py3-none-any`, the pure wheel | The package without a CLI | Any other platform |

The CLI is static, so one Linux wheel serves glibc and musl alike. There is no Windows wheel, since there is no Windows CLI. The bundled CLI is the one built from the wheel's commit, so it always speaks the protocol `protocol.py` describes. `looprail version` of it says the wheel's version with the commit's `+rev` added, such as `2026.12.19+c0ffee0` in the wheel `2026.12.19`. A `.postN` release carries the CLI of its day.

pydantic v2 is the one runtime dependency, for `Looprail` and the options. `protocol.py` uses the standard library.

## Install

GitHub Releases is the channel while the organization's PyPI account is locked. A release is tagged `python-vYYYY.M.D` and is not marked latest, so the latest release stays the CLI.

Check `SHA256SUMS` on the release, then install the wheel for your platform, here Linux on x86-64:

```sh
pip install "looprail @ https://github.com/SkyG-Org/LoopRail/releases/download/python-vYYYY.M.D/looprail-YYYY.M.D-py3-none-manylinux_2_17_x86_64.musllinux_1_1_x86_64.whl"
```

On a platform with no wheel, or to use a CLI you installed yourself, install the pure wheel:

```sh
pip install "looprail @ https://github.com/SkyG-Org/LoopRail/releases/download/python-vYYYY.M.D/looprail-YYYY.M.D-py3-none-any.whl"
```

A second release on the same day uses `python-vYYYY.M.D.post1`, and its wheels are named `looprail-YYYY.M.D.post1-py3-none-<platform>.whl`.

PyPI will use Trusted Publishing from `.github/workflows/python-release.yml` once a publisher is pending for this repository, that workflow and the protected `pypi` environment. The workflow stores no PyPI token. From PyPI, `pip` takes the platform wheel when one matches and the pure wheel otherwise.

## Use

### Driving a run

`looprail.run()` starts `looprail run --std --stop-with-parent`, and `async with` stops the run if it still goes when the block ends. Its events are the types of `looprail.protocol`, and its reply methods write the replies, so a program never writes or parses a line itself. This one runs the looprail `checks`, retries each failure and prints the outputs:

```python
import asyncio

import looprail
from looprail.protocol import QuestionEvent


async def main() -> None:
    async with looprail.run("checks", inputs={"dir": "."}) as run:
        async for event in run.events():
            if isinstance(event, QuestionEvent):
                await run.answer(event.id, action="retry")
    print(run.result.outputs)


asyncio.run(main())
```

- `run()` takes a name, a `.toml` or `.json` path, or a `Looprail` object, which it writes to a file it keeps under `~/.local/state/looprail/python`, or `$XDG_STATE_HOME/looprail/python`, so the run can be resumed.
- `looprail.resume("a-028")` resumes a stopped run by its name or a prefix of it.
- `RunOptions` and `ResumeOptions` carry the flags of `run` and `runs resume`, such as `RunOptions(unattended=True)`.
- `pause()`, `resume_run()`, `kill()`, `give_inputs()`, `checkpoint()`, `proceed()`, `signal()` and `title()` are the other replies. A reply the run refuses raises `ReplyRefusedError` with the run's message.
- `run.result` holds the exit code, how the run ended and its outputs.
- `list_runs()`, `status()` and `validate()` wrap the `--json` commands.

[Driving a run from Python](https://looprails.io/guide/#python-client) is the guide.

### Finding the CLI

`looprail.cli_path()` is the CLI to run. It takes the first executable file of:

1. the path you pass it;
2. the `LOOPRAIL_CLI` environment variable;
3. the CLI the platform wheel carries, at `looprail/_bin/looprail`;
4. `looprail` on `PATH`.

A path you pass, or a `LOOPRAIL_CLI` you set, that is not an executable file raises `looprail.CLINotFoundError` at once, so a wrong choice never runs another CLI. When none of the four holds a CLI, it raises the same error, which names every place it looked.

### The Looprail model

`looprail.Looprail` is a pydantic model of a looprail file. A field the schema does not name, or a value of the wrong type, fails at construction, with the field's path. A string, number or boolean is never coerced from another type, while an array takes any Python sequence, such as a tuple. The rules across fields, such as which fields a step kind takes, are `looprail validate`'s. `Looprail.model_dump_json(exclude_unset=True)` writes a JSON looprail file the CLI reads:

```python
from pathlib import Path

from looprail import Looprail

hello = Looprail.model_validate({
    "metadata": {"spec_version": "1.2.7", "name": "hello", "description": "Says hello."},
    "step": {"hello": {"kind": "shell", "description": "Says hello.", "run": ["echo hello"]}},
})
Path("hello.json").write_text(hello.model_dump_json(exclude_unset=True))
```

### Generated modules

`protocol.py` is generated from `looprail/looprail-std.schema.json`, `looprail_model.py` from `looprail/looprail.schema.json`, and `options.py` from the flags of `looprail run` and `looprail runs resume`. Do not edit any of them.
