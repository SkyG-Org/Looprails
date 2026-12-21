# Driving a run from Python

This page covers the asyncio client of the `looprail` Python package: starting and resuming a run, reading its events, answering it, stopping it and reading its result. [The package's README](https://github.com/SkyG-Org/Looprails/blob/main/python/README.md) says how to install it.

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
| A `Path`, such as `Path("checks.toml")` | The path, always as a file: a bare file name, or one that starts with `-` or `{`, gets `./` before it |
| A `Looprail` object | A `.json` file the client keeps, written with `model_dump_json(exclude_unset=True)`, as [A Looprail object's file](#a-looprail-objects-file) says |

- The client passes `--` before the looprail, so the CLI never reads it as a flag.
- A `str` that starts with `-`, such as `"--web"`, or that looks like JSON, such as `'{"a": 1}'`, raises `ValueError` before any process starts. The CLI would read the first as a flag and the second as the inputs. Pass a `Path` for a file of that name.

- `inputs`, a dict, answers the run's `inputs` event on stdin, so no other user reads it on the command line, as `ps` or `/proc` would show it. `events()` still gives that event, with the answer already sent.
- The CLI sends an `inputs` event only while a required input, one with no default, is missing, and never to an unattended run. So the client first reads the looprail's inputs: a `Looprail` object's own, its file's, or for a name those that `looprail list --json` gives.

| The run | Where `inputs` goes |
| ------- | ------------------- |
| Not unattended, of a looprail that declares a required input | Only in the reply to the `inputs` event |
| Unattended, of a looprail with no required input, or of one whose inputs cannot be read | On the command line, the one way the CLI takes them then; an `inputs` event that still comes is answered with them |

- The run folder records the inputs either way.
- `cli` goes to `looprail.cli_path()`, which raises `CLINotFoundError` when it finds no CLI.
- `grace` is the seconds `--stop-with-parent` gives the run to stop, 10 by default. `capture_stderr=True` keeps what the CLI writes to stderr in the result. Otherwise it goes to the program's stderr.
- `cwd` and `env` are the CLI's working folder and environment. The working folder picks the project, as it does for `looprail run`.

`looprail.resume(run, options, cli)` resumes a stopped run with `looprail runs resume --std --stop-with-parent`. `run` is the run's name or a unique prefix of it, as `runs resume` takes it, and the client passes `--` before it. The CLI reads its looprail and inputs from the run's checkpoint, and reopens the looprail's file.

### A Looprail object's file

The client writes a `Looprail` object to `<state>/looprail/python/<hash>/<name>.json`, and keeps it, so the run can be resumed.

- `<state>` is `$XDG_STATE_HOME`, or `~/.local/state` when it is unset. `looprail.client.state_folder()` gives `<state>/looprail/python`.
- `<hash>` is the first 16 hex digits of the SHA-256 of the file's JSON. `<name>` is the object's `metadata.name`, with each character other than a letter, a digit, `.`, `_` and `-` replaced by `-`.
- The CLI names the run folder after the file, so `list_runs()` lists the run as `<name>-<hash>`, with a hash of the CLI's own.
- An equal object reuses its file, so with equal inputs it finds the same run folder. The client writes the file only when it is missing, and never deletes it, as it cannot tell when the last run that needs it is gone. Deleting a file makes the runs started from it unresumable.
- A changed object gets a new file, and so a new run folder, where `continue_=True` finds no checkpoint. To continue a run across a change to the looprail, with `force`, write the looprail to a file of your own and pass its `Path`.
- A relative path in the object, such as a brief's, is read from the file's folder.

## Options

`RunOptions` and `ResumeOptions` are pydantic models of the flags of `run` and `runs resume`. `run()` takes only a `RunOptions`, and `resume()` only a `ResumeOptions`.

| Model | Fields |
| ----- | ------ |
| `RunOptions` | `set`, `yes`, `unattended`, `fresh`, `continue_`, `force`, `redo` |
| `ResumeOptions` | `unattended`, `force`, `redo`, `project` |

- Each field is a flag, described by the flag's help. `set={"@coder": "model=opus"}` gives `--set @coder model=opus`, and `redo=["a", "b"]` gives two `--redo`.
- `continue_` is the flag `--continue`, a Python keyword, so `RunOptions(**{"continue": True})` works too.
- An unknown field fails at construction. So do the flags the CLI takes only together or apart: `continue_` with `fresh`, and `force` or `redo` without `continue_`. Setting a field on a model checks it the same way, and raises `pydantic.ValidationError`.
- No field picks a mode: the client passes `--std` and `--stop-with-parent` itself. `yes` has no effect with `--std`, which never asks to confirm.
- `run(..., options=RunOptions(continue_=True))` continues with the file and inputs in hand, and with `--set`. For a `Looprail` object, that is an equal object. `resume()` needs neither.

The two models are generated from the CLI's own flag table, so a new flag of either command fails the build until the package exposes it or the client owns it. The client owns the other flags of `run`, such as `--dir`, `--migrate`, `--limit` and `--notify`, and passes none of them.

## Events and replies

`handle.events()` gives the run's events, one per line of `--std`, as the types of `looprail.protocol`, such as `QuestionEvent` and `StepEvent`. The [stdio protocol](../../docs/reference/protocol/README.md) describes each one. An event or a field the package does not know is skipped, never raised.

Each reply method writes one reply line. Nothing a person would be asked is answered on its own.

| Method | Answers or does |
| ------ | --------------- |
| `answer(question, action=, text=, values=, files=)` | A `question` event, by its id |
| `give_inputs(inputs, cancel=False)` | An `inputs` event that `run()` had no `inputs` for, or whose values the run refused |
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

- Leaving the `async with` block while the run goes ends the CLI's stdin. The run stops as interrupted and keeps its checkpoint. `resume()` continues it while its looprail's file is there: the file you named, or the one the client keeps for a `Looprail` object.
- An exception raised in the block leaves it as it is, even when stopping the run fails.
- A CLI still there after the grace and five seconds more gets SIGTERM, then SIGKILL, in its process group.
- Once the CLI has exited, its stdout and captured stderr get five seconds more to end, as a process it started may still hold them open. Then `events()` ends and the result holds what was read by then.
- Stopping a run that has ended returns its result again.
- When the Python process dies, even by SIGKILL, `--stop-with-parent` stops the run as interrupted, and kills what it started once the grace is up.
- `kill()` stops the run as cancelled instead.

## The --json commands

`looprail.list_runs(project)`, `looprail.status(run, project)` and `looprail.validate(looprail)` run `looprail runs --json`, `runs status --json` and `validate --json`. They return `RunInfo`, `RunStatus` and `Validation`, each with the whole JSON as `raw`. A command that fails, or prints JSON of the wrong shape, raises `CommandError`, whose message names the command, with its exit code and stderr.
