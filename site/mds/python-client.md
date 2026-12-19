# Driving a run from Python

This page covers the asyncio client of the `looprail` Python package: starting and resuming a run, reading its events, answering it, stopping it and reading its result. [The package's README](https://github.com/SkyG-Org/LoopRail/blob/main/python/README.md) says how to install it.

## A worked example

[`run_checks.py`](../../docs/examples/python-client/run_checks.py) runs the looprail `checks` on the working folder, answers its one failure with `retry`, and prints its outputs. A test of the package runs it on a real CLI, so it stays as shown.

<div data-file="../../docs/examples/python-client/run_checks.py"></div>

It runs [`checks.toml`](../../docs/examples/python-client/checks.toml), from the project's `.agents/looprails/`. Its check fails the first time, as a flaky one does, so the run asks a person, and the program answers.

<div data-file="../../docs/examples/python-client/checks.toml"></div>

Run from a folder of two files, it prints `{'files': 2}`.

## Starting a run

`looprail.run(looprail, inputs, options, cli)` returns a handle, and `async with` starts it. The client runs `looprail run --std --stop-with-parent` in a process group of its own, with stdin and stdout piped.

| `looprail` is | The CLI gets |
| ------------- | ------------ |
| A `str`, such as `"checks"` or `"checks.toml"` | The string as it is: a name found in the project's or your home's `.agents/looprails`, or a path |
| A `Path`, such as `Path("checks.toml")` | The path, always as a file: a bare file name gets `./` before it |
| A `Looprail` object | A temporary `.json` file, written with `model_dump_json(exclude_unset=True)`, and deleted when the run ends |

- `inputs`, a dict, goes on the command line as the inputs JSON. That is the one way the CLI takes an optional input, or any input of an unattended run. The run sends an `inputs` event only for a required input still missing or wrong, which `give_inputs()` answers.
- Any local user can read a command line, with `ps` or from `/proc`. Leave a secret out of `inputs` and answer the run's `inputs` event with it through `give_inputs()`, which writes it to stdin. That works only for a required input of a run that is not unattended. The run folder records the inputs either way.
- `cli` goes to `looprail.cli_path()`, which raises `CLINotFoundError` when it finds no CLI.
- `grace` is the seconds `--stop-with-parent` gives the run to stop, 10 by default. `capture_stderr=True` keeps what the CLI writes to stderr in the result. Otherwise it goes to the program's stderr.
- `cwd` and `env` are the CLI's working folder and environment. The working folder picks the project, as it does for `looprail run`.
- A `Looprail` object's file is in the temporary folder, so a relative path in it, such as a brief's, is read from there.

`looprail.resume(run, options, cli)` resumes a stopped run with `looprail runs resume --std --stop-with-parent`. `run` is the run's name or a unique prefix of it, as `runs resume` takes it. The CLI reads its looprail and inputs from the run's checkpoint.

## Options

`RunOptions` and `ResumeOptions` are pydantic models of the flags of `run` and `runs resume`. `run()` takes only a `RunOptions`, and `resume()` only a `ResumeOptions`.

| Model | Fields |
| ----- | ------ |
| `RunOptions` | `set`, `yes`, `unattended`, `fresh`, `continue_`, `force`, `redo` |
| `ResumeOptions` | `unattended`, `force`, `redo`, `project` |

- Each field is a flag, described by the flag's help. `set={"@coder": "model=opus"}` gives `--set @coder model=opus`, and `redo=["a", "b"]` gives two `--redo`.
- `continue_` is the flag `--continue`, a Python keyword, so `RunOptions(**{"continue": True})` works too.
- An unknown field fails at construction. So do the flags the CLI takes only together or apart: `continue_` with `fresh`, and `force` or `redo` without `continue_`.
- No field picks a mode: the client passes `--std` and `--stop-with-parent` itself. `yes` has no effect with `--std`, which never asks to confirm.
- `run(..., options=RunOptions(continue_=True))` continues with the file and inputs in hand, and with `--set`. `resume()` needs neither.

The two models are generated from the CLI's own flag table, so a new flag of either command fails the build until the package exposes it or the client owns it. The client owns the other flags of `run`, such as `--dir`, `--migrate`, `--limit` and `--notify`, and passes none of them.

## Events and replies

`handle.events()` gives the run's events, one per line of `--std`, as the types of `looprail.protocol`, such as `QuestionEvent` and `StepEvent`. The [stdio protocol](../../docs/reference/protocol/README.md) describes each one. An event or a field the package does not know is skipped, never raised.

Each reply method writes one reply line. Nothing a person would be asked is answered on its own.

| Method | Answers or does |
| ------ | --------------- |
| `answer(question, action=, text=, values=, files=)` | A `question` event, by its id |
| `give_inputs(inputs, cancel=False)` | An `inputs` event |
| `checkpoint(resume=True)` | A `checkpoint` event: continue from it, or start from the first step |
| `proceed(go=True)` | A `proceed` event: go on though the checkpoint no longer matches, or end the run |
| `authorize(form, action, url=, method=, text=)` | An `authorize` event, to sign in to MCP servers or agent harnesses |
| `confirm(start=True, ...)` | A `confirm` event, which `--std` never sends |
| `pause()`, `resume_run()`, `kill()` | The run, once its `run` event says it takes controls |
| `signal(step, fail=False, message=)` | A wait step on `until.signal` |
| `title(text)` | The run's title |

- A reply the run refuses with an `error` event raises `ReplyRefusedError` from `events()`, where that event comes, with the run's message. Call `events()` again to read on.
- `wait()` raises it too, for a refusal `events()` did not raise.
- A reply sent once the CLI has ended raises `RunEndedError`.

## How a run ends

`handle.result`, a `RunResult`, says how the run ended once the CLI exits. `wait()` waits for that and returns it, and leaving the `async with` block sets it.

- `exit_code` is the CLI's: 0 passed, 1 a step failed, 2 the invocation, the file, or a run that would ask with nobody to ask, and 130 a cancel before any step. A CLI a signal killed has the negative signal number.
- `end` and `outputs` come from the `done` event: `end` is `passed`, `failed`, `cancelled` or `interrupted`. A CLI that ends with no `done` event, killed or crashed, gives its exit code, `end` None and no outputs.
- With `RunOptions(unattended=True)`, a run that would ask a person ends with exit 2 instead, as at a missing input, an unanswered checkpoint or a sign-in.

## Stopping a run

- Leaving the `async with` block while the run goes ends the CLI's stdin. The run stops as interrupted and keeps its checkpoint, so `resume()` continues it.
- A CLI still there after the grace and five seconds more gets SIGTERM, then SIGKILL, in its process group.
- When the Python process dies, even by SIGKILL, `--stop-with-parent` stops the run as interrupted, and kills what it started once the grace is up.
- `kill()` stops the run as cancelled instead.

## The --json commands

`looprail.list_runs(project)`, `looprail.status(run, project)` and `looprail.validate(looprail)` run `looprail runs --json`, `runs status --json` and `validate --json`. They return `RunInfo`, `RunStatus` and `Validation`, each with the whole JSON as `raw`. A command that fails raises `CommandError`, with its exit code and stderr.
