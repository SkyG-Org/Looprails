# The shell kinds in Blood

This page covers K1 of `blood/internal/run/kinds`: the parts every kind shares, and the `shell` and `shell-gate` kinds. [The kinds of step in Blood](blood-kinds.md) plans the whole package.

## The map

| Go | Blood | File |
| -- | ----- | ---- |
| `Runners`, `NotImplemented` | The layer `Registry(o: Options)` of `engine.Kinds`, `is_kind`, `not_implemented` | `kinds.blood` |
| `os.Environ`, `os.LookupEnv`, `os.Getenv`, `filepath.Abs` | `Options`: `env`, `environ`, `lookup`, `getenv`, and `abs`. `UnitEnv` is the `std.sys.Env` a unit reads | `kinds.blood` |
| `ModelsEnv`, `MCPServersEnv`, `AllowedModel`, `MCPServersFromEnv` | `MODELS_ENV`, `MCP_SERVERS_ENV`, `allowed_model`, `mcp_servers_from_env` | `runenv.blood` |
| `secrets`, `lookupSecrets`, `newSecrets`, `and`, `hideValue`, `result`, `envScope`, `stepSecrets` | `Secrets`, `lookup_secrets`, `new_secrets`, `and` and `grow`, `hide_value`, `result`, `EnvScope`, `step_secrets` | `secrets.blood` |
| `HidingWriter`, `hidingWriter` | `HidingWriter`, whose `write` and `close` give the bytes to write on | `secrets.blood` |
| `responseOutputs`, `jsonObject`, `decodeJSONValue`, `failed`, `logOutput`, `quoteMost` | `response_outputs`, `json_object`, `decode_json_value`, `failed`, `log_output`, `QUOTE_MOST` | `secrets.blood` |
| `RunEnv`, `RunLine`, `shellCommand` | `run_env`, `run_line`, which hands output to a closure | `command.blood` |
| `attempt`, `attempts`, `timedOut`, `timeLimit`, `withTimeLimit` | `Attempt`, `Attempts` with `next` and `done`, `Attempt.expired`, `cancelled` | `attempts.blood` |
| `stopper`, `stopGroup`, exec's `Cancel` and `WaitDelay` | `run_in_group`, one loop on the task that runs the command | `proc.blood` |
| `maxPipeLine`, `newPipeScanner` | `MAX_PIPE_LINE`, `scan_lines` | `outputs.blood` |
| `readOutputs`, `parseOutputs`, `stateFiles`, `writeStateFile`, `readUpdates`, `readUpdate`, `decodeJSON` | The same, in snake case | `outputs.blood` |
| `encoding/json`'s Decoder with `UseNumber`, its `More`, and `Unmarshal`'s check | `decode_first`, `json_more`, `check_unmarshal`, with Go 1.27's texts | `json.blood` |
| `Shell`, `commandList`, `newShellRun`, `shellRun`, `runAll`, `command`, `commandDone`, `tail`, `ran` | `run_shell`, `CommandList`, `ShellPlan` and `new_shell_run`, `ShellRun`, `run_all`, `command`, `command_done`, `Tail`, `Ran` | `shell.blood` |

## A shell command, step by step

`ShellRun.command` does what Go's does, in Go's order. It starts a group with `procgroup.new`, writes the call record and the live command line, notes the command for the step's files, and writes `$ <command>` to `output.log`. Then `run_in_group` starts `sh -c` through `procgroup.join`, which finds `sh` in `PATH`, with one pipe for stdout and stderr, as Go's exec makes one when both are one writer.

- The task reads the pipe a slice at a time. Each piece goes to `output.log`, through the secrets' `HidingWriter`, to `Task.output` and to the tail, in Go's order.
- Between reads it looks whether the command exited, peeking with `WNOWAIT` for a dumped core, whether the unit was cancelled, and whether the attempt ran past its time limit.
- A cancel, or a time limit with no grace, kills the group. A time limit with a grace sends `SIGTERM`, then `SIGKILL` once the grace passed or the unit was cancelled, and `SIGKILL` to what is left once the output closed.
- Output that stays open `KILL_WAIT_NS`, plus the grace, after the exit or the stop is closed, and a command still running gets `SIGKILL`, as Go's `WaitDelay` has it. An exit 0 then fails with `exec: WaitDelay expired before I/O complete`.
- The result record, and for a failure the output records of the command's part of `output.log`, follow, as in Go.

## What the seam lacked

- A task a fork starts cannot reach `std.sys.Env`'s machine layer, which calls `getenv`, and a layer of the shareable `Kinds` cannot need `std.sys.Env`. [What a unit's task may use](blood-engine-kinds.md#what-a-units-task-may-use) gives the rule.
- So `run_step` provides `UnitEnv`, a layer of `std.sys.Env` that answers from `Options.environ()`, around the kind. `procgroup`, `gostd` and the other packages keep their signatures.
- `procgroup`'s spawn now gives a child the signal dispositions Go's child gets: a signal looprail inherited as ignored, but for `SIGHUP`, `SIGINT` and the job control signals, is at its default in the command.
- A kind's `Task` holds a copy of the unit's hold in its scope. After `Task.change_state`, the kind sets the scope again, where Go's scope reads the hold through a pointer.

## How parity was checked

A throwaway Go test, added to `looprail/internal/run/kinds` with `go test -overlay`, ran each generated case through Go's `Engine.Run` with `Runners()`, in a temp folder. A throwaway Blood test in the package ran each through `run_kind` and `Registry`, each unit on a task of its own and the run's loop on another. A script compared the two, with each case's folder named alike.

They compared each step's status, error, acceptance, rejection and outputs, the run's state at its end, every live line in order, the run's output and each `output.log` byte for byte, and every call, result, output and state record in order.

| Cases | What they hold |
| ----- | -------------- |
| 146 | Output on stdout and stderr interleaved, and output of up to 3 MB and 300,000 lines |
| 51 | Binary output and broken UTF-8, of a few bytes and of 70 KB |
| 136 | Exit codes from 0 to 300, `accept_exit` lists, eleven signals, timeouts with and without a trap of `SIGTERM`, retries, steps that pass outputs on, a missing folder and a missing command |
| 12 | Background children left behind: output after the shell exited, and a child that holds the pipe past `WaitDelay` |
| 303 | Outputs files: KEY=value lines of every schema type, and JSON with text after it, broken JSON, a BOM, numbers past `float64` and duplicate names |
| 96 | Hostile values through templates and the environment, and secrets in `$LOOPRAIL_MCP_SERVERS`, a broken one too |
| 140 | State updates of every op, bad lines, undeclared entries and JSON that holds two values, read back by the next step |

All 884 agreed but 10: the 10 cases whose output holds a broken UTF-8 sequence, as below. The case lists and both answers were deleted after the check. `kinds`' 50 tests, which hold Go's 42 of K1, ran under `--tsan` too, and `gostd` holds the one of durations.

The review's check, of its own generator, on 2026-12-24: a Go test binary built with `go test -overlay` and a Blood binary built with `blood build`, each running one shell step from a forked unit, in the same environment.

- 1,140 generated steps: interleaved and broken output, exits, gates, timeouts with traps, background holders and `setsid` children, retries, outputs files of every type, hostile outputs files, and secrets in output, in an error, in an outputs file, split across writes and as a prefix of another.
- Status, error, outputs, `output.log` and every record agreed, but for the U+FFFD forms above. No secret showed in either.
- A folder in place of the outputs file failed with `open`, where Go's says `read`: the review fixed it. A FIFO there hangs both after the command, and a number past `float64` passes as `+Inf` in both.
- The command's environment, `env -0` sorted, its argv, folder, umask, stdin, process group, session, limits and signal dispositions agreed. Before the review, a signal looprail inherited as ignored, as `SIGTERM`, stayed ignored in Blood's command, and a `SIGCHLD` inherited as ignored hung Blood's step.
- 1,000 steps in one process left no zombie and no descriptor open.

## Where it differs from Go

- A live line, and the text of an output record, read one U+FFFD for each broken UTF-8 sequence, where Go's JSON writes one for each byte: `E2 82` shows one where Go shows two. The engine's `LiveLines.feed` and `run/logs`' output records read them so. The output and `output.log` keep Go's bytes.
- A step's error holds one U+FFFD for each byte of its output's tail that starts no character, as Go's `--std` JSON writes it. Go's terminal writes those bytes as they are.
- A command whose wait fails, as when looprail inherited `SIGCHLD` ignored, fails with `wait: no child processes`. Go's runtime catches `SIGCHLD`, so its command passes. The run's root is to set `SIGCHLD` to its default.
- Go's `errors.Is(ctx.Err(), context.DeadlineExceeded)` arm, `timed out`, is left out: the engine sets no deadline on a unit, as the seam says.
- `Secrets.and` takes the values that grew, and `grow` is called each time they may have, where Go's takes a func it calls itself.
- Hiding a secret works on each run of whole UTF-8 characters, and leaves each byte that starts no character as it is. Every value hidden is text, so the bytes written are Go's.
- `mcp_servers_from_env` gives Go's text for a JSON syntax error, and std.json's for a value of the wrong type, where Go names its Go types.

## Custom code kept, and why

- `json.blood` checks JSON as Go 1.27's Decoder and `Unmarshal` do, with their texts, as `askhuman`, `systemone` and `front/ts/tsbuild` each do for their own. It is debt: the owner's rule takes std.json's texts, and one checker in `gostd` would replace the four.
- `gostd` holds `signal_name`, `duration_text` and `go_text`, which the review moved there from this package. `procpty`, `browser`, `notify`, `systemone` and `agent/harness` use them in place of their own copies. `scriptworker` keeps its own `signal_name`, as its imports test allows it `procgroup` alone.
- `run_in_group` stands for Go's `exec.Cmd`, its `Cancel` and `WaitDelay`, and the stopper. std's `spawn_io` can start no child in a group that exists.
- `UnitEnv` is a layer of `std.sys.Env` over a list of entries, which std has none of outside a root.

## Traps this port met

- A layer of a `shareable service` that needs `std.sys.Env` is refused as `layer_service_mismatch`. Provide a layer of your own for `std.sys.Env` inside the op instead, as `run_step` does.
- A `provide` of a host layer of std, as `std.sys.Env.Snapshot`, outside a root is refused as `service_wiring`. A layer of your own is not.
- A fork that borrows a `Task` built in a loop is refused as `live_view` unless it runs in a `scope` of its own inside the loop.
- A `?` in a `scope` that holds a linear task is refused as `linear_not_consumed`, even in a test. Break out of the loop instead.
- A layer op whose body calls `Mutex.with` can be refused as `unsupported closure` when a fork reaches it. Lock in a free function that takes the mutex.
- A trailing-brace closure as the one argument of a call bound to a `let` needs `()`: `let ok = looprail.waitfor.until() { … }`.
- Rebuilding a deep value by cloning each container's children costs the square of its depth. Move the children out with `spec.schema.children_of`.
