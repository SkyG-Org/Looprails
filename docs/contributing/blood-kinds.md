# The kinds of step in Blood

This page plans the port of `looprail/internal/run/kinds`, the twelve kinds of step, to `blood/internal/run/kinds`: every Go file, the batch it goes in, and what each batch needs. [The kind seam and the session pool in Blood](blood-engine-kinds.md) covers the seam a kind plugs into, and [The shell kinds in Blood](blood-kinds-shell.md) covers the first batch, K1.

## The batches

The package is about 9,000 lines of Go and 187 Go tests. Each batch owns its own Blood files, so the batches after K1 can be written at the same time by different coders. Each adds one branch to `run_kind_of` in `kinds.blood`, and the services its kind needs to the `needs` of `Registry`, `run_step` and `run_kind_of`: one-line edits, which merge by hand.

| Batch | Go files | Go tests | Blood files it owns |
| ----- | -------- | -------- | ------------------- |
| K1, ported | `kinds.go`, `command.go`, `scan.go`, `runenv.go`, `secrets.go`, `attempts.go`, `shell.go`, and `stepSecrets` of `agentlog.go` | 42 | `kinds`, `command`, `runenv`, `secrets`, `attempts`, `proc`, `json`, `outputs`, `shell` and their tests |
| K2, script | `script.go`, `builtin.go`, `jq.go`, `starlark.go` | 20 | `script`, `builtin` |
| K3, api and mcp | `api.go`, `mcp.go` | 12 | `api`, `mcp` |
| K4, human and the ask tools | `human.go`, `asktools.go`, `asked.go`, `bridge.go` | 20 | `human`, `asktools`, `asked`, `bridge` |
| K5, agent | `agent.go`, `agentlog.go`, `statetools.go`, `resume.go`, `summary.go`, `outside.go` | 62 | `agent`, `agentlog`, `statetools`, `resume`, `summary`, `outside` |
| K6, decision-model | `decision.go` | 7 | `decision` |
| K7, wait | `wait.go`, `waitapi.go`, `waitcommand.go`, `signal.go`, `watch.go`, `watch_linux.go`, `watch_other.go` | 24 | `wait`, `waitapi`, `waitcommand`, `signal`, `watch` |

- A `looprail` step is no kind of this package: Go's `Runners` maps it to `NotImplemented`, and `run/flow` runs it. `Registry` fails it with Go's text.
- K5 is the largest. Its agent turn, sessions and limits can be written beside K4, and its state tools and ask tools once K4's `bridge` lands.
- K7's `waitapi` sends its requests through K3's request code, so it lands after K3. Its file, command and signal waits need nothing new.
- `repo_looprails_test.go` runs whole looprails of the repo, and `summary_test.go` the engine's summary and fix: both wait for EN3 and EN4, with K5.

## Every Go file

| File | Lines | Imports of the module | Batch |
| ---- | ----- | --------------------- | ----- |
| `kinds.go` | 36 | `run/engine`, `spec` | K1 |
| `command.go` | 55 | `procgroup` | K1 |
| `scan.go` | 16 | none | K1 |
| `runenv.go` | 77 | `agent/harness` | K1 |
| `secrets.go` | 266 | `redact`, `run/engine`, `run/logs`, `spec`, `spec/tmpl` | K1 |
| `attempts.go` | 185 | `procgroup`, `run/engine` | K1 |
| `shell.go` | 579 | `agent/harness`, `procgroup`, `run/engine`, `run/logs`, `spec` | K1 |
| `script.go` | 377 | `agent/harness`, `procgroup`, `run/engine`, `run/logs`, `spec` | K2 |
| `builtin.go` | 117 | `run/engine`, `run/logs`, `spec` | K2 |
| `jq.go` | 39 | `jq`, `spec` | K2, through `scriptworker` |
| `starlark.go` | 83 | `scripting`, `spec` | K2, through `scriptworker` |
| `api.go` | 209 | `httpx`, `run/engine`, `run/logs`, `spec`, `spec/tmpl`, `text` | K3 |
| `mcp.go` | 192 | go-sdk's `mcp`, `agent/harness`, `httpx`, `procgroup`, `run/engine`, `run/logs`, `spec`, `spec/tmpl`, `text` | K3 |
| `human.go` | 237 | `askhuman`, `run/engine`, `spec` | K4 |
| `asktools.go` | 728 | go-sdk's `mcp`, `agent/harness`, `askhuman`, `run/engine`, `run/logs`, `spec` | K4 |
| `asked.go` | 195 | `askhuman`, `run/engine`, `run/logs` | K4 |
| `bridge.go` | 83 | none | K4 |
| `agent.go` | 1056 | `bgtask`, `agent/harness`, `harnessauth`, `run/engine`, `run/logs`, `spec` | K5 |
| `agentlog.go` | 163 | `bgtask`, `agent/harness`, `run/logs`, `spec`, `text` | K5, less `stepSecrets` |
| `statetools.go` | 288 | go-sdk's `mcp`, `agent/harness`, `spec` | K5 |
| `resume.go` | 71 | `run/engine`, `run/logs`, `spec` | K5 |
| `summary.go` | 156 | `bgtask`, `run/engine`, `spec` | K5 |
| `outside.go` | 166 | `agent/harness`, `redact`, `run/engine`, `spec` | K5 |
| `decision.go` | 203 | `run/engine`, `run/logs`, `spec`, `systemone` | K6 |
| `wait.go` | 465 | `fsx`, `run/engine`, `run/logs`, `spec`, `text` | K7 |
| `waitapi.go` | 263 | `run/engine`, `run/logs`, `spec`, `text` | K7, after K3 |
| `waitcommand.go` | 78 | `run/engine`, `spec` | K7 |
| `signal.go` | 149 | `run/engine`, `run/rundir`, `spec` | K7 |
| `watch.go`, `watch_linux.go`, `watch_other.go` | 66, 63, 20 | none | K7, one file branching on `std.os.linux()` |

## Every Go test file

| File | Tests | Batch |
| ---- | ----- | ----- |
| `kinds_test.go` | 19 | K1 17; `TestAHumanChoiceOfStopInAnyCaseStopsTheRun` K4; `TestAnAgentSeesTheSameAskToolWithNobodyToAsk` K5 |
| `attempts_test.go` | 15 | K1 13; `TestAPIStepRetriesAFailedRequest` and `TestAPIStepTimesOut` K3 |
| `state_test.go` | 15 | K1 8, the shell half of `TestEveryKindKeepsTheStateItStartedWith` among them; the 7 of the state tools K5 |
| `runenv_test.go` | 2 | K1 |
| `outside_test.go` | 4 | K1 `TestSecretsHideTheValuesGivenWhileTheStepRuns` and `TestHidingWriterHidesASecretSplitAcrossWrites`; K5 the other 2 |
| `script_test.go`, `scriptgate_test.go`, `jq_test.go`, `starlark_test.go` | 9, 6, 2, 3 | K2 |
| `requests_test.go` | 10 | K3 |
| `human_test.go`, `asktools_test.go`, `asktools_contract_test.go`, `asked_test.go` | 1, 14, 2, 2 | K4 |
| `agent_test.go`, `agentlog_test.go`, `session_test.go`, `tasks_test.go`, `limit_test.go`, `compaction_test.go`, `resume_test.go`, `summary_test.go` | 24, 4, 8, 4, 2, 1, 1, 3 | K5 |
| `repo_looprails_test.go` | 5 | K5, once EN3 runs a whole looprail |
| `decision_test.go` | 7 | K6 |
| `wait_test.go`, `waitcommand_test.go`, `waitapi_test.go`, `signal_test.go` | 5, 6, 7, 6 | K7 |

## What each batch needs

Every package a kind imports is ported: `bgtask`, `agent/harness`, `askhuman`, `fsx`, `harnessauth`, `httpx` and `httpclient`, `procgroup`, `redact`, `run/logs`, `run/rundir`'s signals, `scriptworker`, `spec/tmpl`, `systemone`, and `agent/mcp` and `mcpauth` for go-sdk. What a batch still lacks is listed with it.

| Batch | Needs | Lacks |
| ----- | ----- | ----- |
| K2 | K1's `Attempts`, `run_in_group` and outputs, `scriptworker` | Nothing: `scriptworker.start` reads `std.sys.Env` through `UnitEnv` |
| K3 | K1's `Secrets`, `Attempts` and `run_in_group`, `httpclient`, `agent/mcp`, the `McpAuth` service | Nothing known: a stdio server starts with `procgroup.join`, and `httpclient` and `agent/mcp` need no service a fork refuses |
| K4 | `askhuman`, `agent/mcp`'s server, the `Attention` service, a unix socket | A socket a unit's task listens on. `TestAHumanChoiceOfStopInAnyCaseStopsTheRun` needs EN3's run |
| K5 | `agent/harness`, `bgtask`, `harnessauth`, the `Lease`, `Sessions` and `HarnessAuth` services, K4's `bridge` | `harness.start` and `harnessauth` need `std.sys.Host`, whose `Tty` no fork may reach: they name the services they use instead. `Sessions.talk` is there; summarise and fix are EN3's and EN4's. An outside session's `Unit` is EN4's |
| K6 | `systemone`, `Unit.slot` | Nothing |
| K7 | K1's `ShellRun` for `until.command`, `fsx`, `run/rundir`'s signals, `Attention.show_wait`, `u.signals` | `waitapi` waits for K3. Go's `attempt.show`, which `shellRun.command` calls to show a wait's command, is K7's to add to `Attempt` |

## What a later batch must know

- A kind follows [What a unit's task may use](blood-engine-kinds.md#what-a-units-task-may-use). `run_step` provides `UnitEnv` around it, so it calls `procgroup.new` and `join` and any other code that needs `std.sys.Env` as they are, and needs nothing `Registry` cannot need.
- `Options`, a parameter of `Registry`, holds looprail's environment as its steps get it, and the knobs Go's tests set. A batch adds a field when its kind needs one.
- `run/flow` runs the `looprail` step, where Go sets `runners[KindLooprail]` over `Runners()`. Blood has one `Kinds` layer, so flow's layer handles `looprail` and calls the public `run_step` for every other kind.
- K2 to K7 each add a branch to `run_kind_of` and their services to the `needs` of `Registry`, `run_step` and `run_kind_of`: one-line edits that merge by hand. K7 also adds `show` to `Attempt` in `attempts.blood`, and its `waitapi` waits for K3.
- `Attempts` drives a step's attempts without a closure: `next` gives each attempt, and `done` says whether there is another. `run_in_group` runs one command, its output handed to a closure the call takes.
- A kind that changes the state through `Task.change_state` sets `t.scope` again with `with_state`. Go's scope reads the hold through a pointer, and Blood's holds a copy.
- `secrets.blood`'s `response_outputs`, `json_object`, `failed` and `log_output` are K3's, ported with the rest of `secrets.go`.
