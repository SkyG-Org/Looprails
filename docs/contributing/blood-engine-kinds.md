# The kind seam and the session pool in Blood

This page covers the second batch of `blood/internal/run/engine`, the port of `engine.go` and `pool.go`: the engine's types, the seam a kind of step plugs into, a unit's hooks into the run, and the pool of the named agents' live sessions. [The run engine in Blood](blood-engine.md) covers the package, its batches and the first batch's types.

## The type map

| Go | Blood | File |
| -- | ----- | ---- |
| `Pending` and the other statuses, `Limited`, `Rejected`, `TimedOut` | `PENDING`, `LIMITED`, `REJECTED`, `TIMED_OUT`, each declared from `looprail.spec`'s | `engine.blood` |
| `ItemState`, `StepState`, `Spend`, `Retry`, `TotalTokens` | The same, `total_tokens`. A nil map or slice Go tells apart is an `Option`, and a time RFC 3339 text | `engine.blood` |
| `Event`, `MarshalJSON` | `Event`, `step_event` gives the protocol's `Step`, and `json` its text | `engine.blood` |
| `OutputLog`, `WritesOutputLog` | `OUTPUT_LOG`, `writes_output_log` | `engine.blood` |
| `Task` | `Task`, the unit's own values, beside the `Unit` it shares with the run | `engine.blood` |
| `Result` | `StepResult`: a `Result` would hide the prelude's in the whole namespace | `engine.blood` |
| `Engine` | `Engine`, the plain values; the interfaces are services, the shared pointers parameters | `engine.blood` |
| `HarnessAuth`, `Harness`, `MCPAuth` | Services `HarnessAuth` and `McpAuth`, with `NoHarnessAuth` and `NoMcpAuth` for Go's nil | `engine.blood` |
| `CommandError`, `loggedError`, `withLog`, `FailureOf` | `CommandError`, `StepError`, `with_log`, `failure_of` | `fault.blood` |
| `Question`, `Answer`, `BadAnswer`, `NobodyError`, `IsStop` | The same, `AskError` for what `Ask` returns, `is_stop` | `question.blood` |
| `Attention` | The service `Attention`, with `show_wait` for Go's `WaitShower`, `Nobody` for Go's nil, and `ask`, which drives it | `question.blood` |
| `FailureChoices`, `FinalChoices`, `Action*`, `About*`, `Operator*`, `Command*`, `Question*`, `SourceAgent` | `failure_actions()`, `final_actions()` and `str` consts | `question.blood` |
| `LiveKind`, `LiveOf`, `liveWriter` | `LIVE_*` consts, `live_of` gives a `LiveLine`, `LiveLines.feed` | `live.blood` |
| `Observer`, `LiveObserver`, `Engine.Output` with `lockedWriter` | Services `Observer` and `Output`, with `Unobserved` and `Discard` | `live.blood` |
| `Runner`, `FailoverRunner`, `Runners` | The service `Kinds`; `run_kind` and `fail_over` call it as Go's `do` and `failover` do | `kind.blood` |
| A `Task`'s funcs: `Spent`, `Changed`, `Waiting`, `LiveModel`, `CommandDone`, `CommandsReset`, `Slot`, `Thought`, `Message`, `Command`, `Tool`, `FileText`, `Output`, `Hear` | Methods of `Task` that take the `Unit`: notes in the run's `Inbox`, or lines to the `Observer` and `Output` | `kind.blood` |
| `run.msgs` of the hooks, `changer` | `Inbox`, `Note`, `take_notes`, `wait_inbox`, `end_inbox`, `inbox_ended`, `Task.ask_state`, `answer_state` | `kind.blood` |
| `scope`, `withEach`, `withState`, `Resolve` | `Scope`, a `looprail.spec.tmpl.Resolver` | `scope.blood` |
| `SessionSpec`, `Place`, `SessionKey`, `ItemPath`, `AgentScope`, `SessionRecord`, `Exhaustion` | The same, `session_key`, `item_path`, `agent_scope` | `pool.blood` |
| `Session`, `Talker`, `Recorder`, `Killer`, `SessionStore` | Services `Sessions` and `SessionStore`: the pool holds a session's id | `pool.blood` |
| `*Pool`, `NewPool`, `Define`, `Live`, `Waiting`, `Close`, `Kill`, `CloseItem`, `Persist` | `new_pool`, `define`, `pool_live`, `pool_waiting`, `close_pool`, `kill_pool`, `close_item`, `persist` | `pool.blood` |
| `Pool.lock` and its unlock func | `lock_key`, a linear `KeyLock`, `unlock_key` | `pool.blood` |
| `*Lease` and its methods | `Lease`, whose methods take the `Unit` | `lease.blood` |
| `(*run).lease`, `acquire`, `Pool.talk` | `lease_unit`, a linear `UnitLease`, `release_unit_lease`, `acquire_unit`, `talk` | `lease.blood` |
| `closeSessions`, `endSessions`, `ended`, `doneWith`, `mayRunAgain`, `settled`, `sessionKey`, `talkKeys`, `liveKey`, `namedAgent` | `close_ended`, `end_sessions`, `may_run_again`, `settled`, `step_session_key`, `talk_keys`, `live_key`, `named_agent`, over a `Graph` | `sessions.blood` |

## The seam a kind plugs into

Go's `run/kinds` hands the engine a map of `Runner` values. Blood has no interface value, and a trait cannot do I/O, so a kind of step is a branch of a layer of the shareable service `Kinds`, which the run needs.

- `runs` and `fails_over` say which kinds the layer runs and can take over, as Go's map lookup and type assertion do.
- `run` gets the unit's `Task` and its `Unit`, and gives back a `StepResult`. `failover` does the same with the failure.
- The `Task` holds what is the unit's own: its item, loop, scope, state hold, folders, retry, session lease, temp folders and log `Writer`.
- The `Unit` holds views of what the unit shares with the run: its step and the file, the run's log, slots, signals, pool and inbox. It is `Copy`, and lives as long as the unit runs.
- The unit's scope is its context. The run cancels the scope a unit runs in, and every wait of `std.tasks` then fails `Cancelled`, Go's `ctx.Err()`. `Unit.killed` is Go's `Killed(ctx)`.
- A deadline is the kind's own, read on `std.sys.Clock`, as a wait step's timeout is. The engine itself sets none on a unit.
- A slot the kind takes as it runs is `Unit.slot`, given back with `Unit.release_slot`. Its log is `Task.log`, written with `u.log`.
- Each hook is a method of `Task` that takes the `Unit`, as `t.spent(u, s)`. Spending, changes, waiting, the model, a session's renewal and the checkpoint's command records are `Note`s in the run's `Inbox`.
- Live lines go to the `Observer` from the unit's task, as Go's `LiveObserver` hears them, and output goes to `Output`, line by line to the observer first.
- A change to the state is `t.change_state(u, ops, cmd)`, which waits for the run's answer, as Go's `changer` does.
- A layer is called from many tasks at once, so it keeps any state behind a lock of its own. [What a unit's task may use](#what-a-units-task-may-use) says what else it may reach.

A trivial kind, written in `looprail.run.kinds` against the seam, says hello:

```blood
pub layer Registry: looprail.run.engine.Kinds needs { looprail.run.engine.Observer, looprail.run.engine.Output, std.tasks.Tasks } {
    fn runs(kind: str) -> bool { kind == looprail.spec.KIND_SHELL }
    fn fails_over(_kind: str) -> bool { false }
    fn run(t: looprail.run.engine.Task, u: looprail.run.engine.Unit) -> looprail.run.engine.StepResult { hello(t, u) }
    fn failover(t: looprail.run.engine.Task, u: looprail.run.engine.Unit, failure: looprail.run.engine.StepError) -> looprail.run.engine.StepResult {
        looprail.run.engine.StepResult { err: .Some(failure.clone()) }
    }
}

fn hello(t: looprail.run.engine.Task, u: looprail.run.engine.Unit) -> looprail.run.engine.StepResult
    needs { looprail.run.engine.Observer, looprail.run.engine.Output, std.tasks.Tasks } {
    let task = t.clone()
    task.command(u, "echo hello")
    task.output(u, std.bytes.of_str("hello\n").view_of())
    if (try std.tasks.sleep(std.time.nanos(0))).is_err() { return looprail.run.engine.failed_with("context canceled") }
    let outputs = Map.new<str, looprail.spec.schema.Value>()
    outputs.insert("said", .Str("hello"))
    looprail.run.engine.StepResult { outputs: .Some(outputs) }
}
```

`FakeKinds` in `fakes_tests.blood` is such a layer, and `kind_tests.blood` runs it on tasks under a scope, as the run's workers do.

## What a unit's task may use

The run forks each unit, and a forked task runs on a thread of the pool. Two checks of the compiler decide what a kind may call, and `blood build` holds both, as `blood test` does. The review of K1 found them on 2026-12-24, with binaries built for each service.

- A fork must not reach an `extern service` that is not `shareable`, or it is refused as `worker_violation`. The check follows the layer the root provides, even into a branch never taken. Of `std.sys.Host`, `SystemEnv` reads `getenv` and `Tty.Live` its own C calls: those two are refused. `Fs`, `Clock`, `Process`, `Net`, `Unix`, `Dns`, `Poll`, `Signals`, `Stdio`, `Random` and `TlsRoots` pass, as do `std.os.Libc` and `std.sys.ProcSys`.
- A layer of a `shareable service`, as `Kinds`, that needs `std.sys.Env`, `Unix`, `Signals` or `Tty` is refused as `layer_service_mismatch`: none of them is `shareable`. `std.tasks.Tasks` and the shareable services pass, so `Registry` needs those alone.
- A function that needs `std.sys.Host` needs `Tty` too, so no fork may call it. Name the services it uses instead.
- A function may provide a layer of its own, such as one of `std.sys.Env`, around what it calls, even in a fork. A host layer of std, as `std.sys.Env.Snapshot`, is provided only at a root.
- A plain `service Kinds` could need `std.sys.Env` too, with `std.sys.Env.Snapshot` provided at the root: a built binary did so. `Kinds` stays `shareable`, so no root of the engine must remember that layer, and no package outside `run/kinds` changes.

So a kind reads the environment through one layer, provided around each unit:

- `run_step` provides `looprail.run.kinds.UnitEnv` around the kind, built from `Options.environ()` at each step. It answers `var`, `var_bytes` and `vars_bytes` from those entries, and calls no C.
- So `procgroup.new` and `join`, `gostd.look_path`, `getwd` and `abs`, `scriptworker.start` and `run/rundir` keep their `needs { std.sys.Env }`, and look up `PATH` and `PWD` at each step, as Go does.
- `Options.env` is looprail's environment as its steps get it. The root fills it, less the variables Go unsets before a step runs: `LOOPRAIL_VIA` and `LOOPRAIL_KILL_AFTER`. `.None` reads the process's own through `std.sys.ProcSys`.
- What a kind shares with other tasks is in the `Unit` or a shareable service, whose layer locks a `std.sync.Mutex` in free functions.
- `agent/harness.start`, and `harnessauth`, need `std.sys.Host`: K5 names the services they use, `Env` among them, before the agent kind can start a harness from a unit.
- A root that ignored `SIGCHLD` when it started loses its children's exits to the kernel. Go's runtime catches `SIGCHLD` whatever it inherited, so the run's root sets it to its default first.

`blood/internal/run/kinds/kinds.blood` holds the layer. A binary built with `blood build`, its root providing `std.sys.Host` alone, ran a shell step through `run_kind` from a forked unit and gave Go's environment, folder, argv, umask, group and signal dispositions.

## What a real kind needs

Each way a kind of Go's `run/kinds`, or the looprail step's runner in `run/flow`, reaches the engine, and what carries it here. A row that says "to add" is a gap the named batch fills.

| Go | Blood |
| -- | ----- |
| `Runner.Run`, `FailoverRunner.Failover`, `Result` | `Kinds.run`, `Kinds.failover`, `StepResult`, through `run_kind` and `fail_over` |
| `t.Spent`, `Changed`, `Waiting`, `LiveModel`, `Lease.renewed` | A `Note` each, left with `t.spent(u, s)` and the others. Go's send waits for the loop; these queue |
| `t.CommandDone`, `CommandsReset`, which save the checkpoint at once | A `Note` each, kept past `end_inbox`, which EN3's loop hands the checkpoint |
| `t.State` and its round trip to the run, and the agent's state tools on another goroutine | `t.change_state` or `t.ask_state`, which wait for `answer_state` or `end_inbox`. Tools on another task share the hold with `share_state` |
| `t.Thought`, `Message`, `Command`, `Tool`, `FileText`, `Hear` | Methods of `Task` that call the `Observer` on the unit's task |
| `t.Output`, a `liveWriter` that one lock guards | `t.output(u, data)`: the bytes go to `Output` as they are, and only the live line is text. Its partial line is the `Task`'s own, so a kind that writes from two tasks, as a shell's stdout and stderr, keeps one `LiveLines` behind a lock of its own |
| `t.Slot` | `u.slot(key)` and `u.release_slot(lease)` |
| `t.Session`: `Session`, `Unseen`, `Keep`, `Drop`, `Renewed`, `Earlier`, `Continued` | `Lease`, whose methods take the `Unit` and `Task`. The pool keeps the session's id, and `Sessions` the session |
| `Talker.Talk`, and `FailureSession.Summarise` and `Fix` after `Run` returned | `Sessions.talk`. Summarise and fix are to add to `Sessions`, by EN3 and EN4 |
| `Pool.Exhausted`, `AgentScope` | `exhaust`, `exhausted`, `last_limited`, `agent_scope` |
| `t.Attention.Ask`, `ShowWait` | `ask`, and `Attention.show_wait` of each `WaitShow` |
| `t.Signals` | `u.signals`; a child run has `none_signals()`, as Go's has nil |
| `t.HarnessAuth`, `t.MCPAuth` | The services `HarnessAuth` and `McpAuth` |
| `ctx`, `Killed(ctx)`, a time limit, `SummaryWait` | The unit's scope, `u.killed()`, the kind's own clock and `std.tasks.with_timeout`, `t.summary_wait_ns` |
| `t.Retry`, `Resume`, `Done`, `Prefill`, `Tmpdirs`, `Within`, `Dir`, `Cwd`, `Log`, `Scope` | Fields of `Task` |
| A hook a goroutine calls after `Run` returned, as `ask_human`'s pending answer clears `Waiting` | None: Blood has no task that outlives `run`, so the kind joins it, or clears its waiting before it returns |
| The looprail step's child `Engine`, which shares the `Pool`, `Slots`, `KindSlots`, `Gate` and a `Tally` under the parent's | `u.pool` and `u.slots`. `KindSlots`, the `Tallies` with the unit's `Tally`, and EN4's gate are to add to `Unit` by EN3. The child's `prefixed` front ends are layers the kind provides around the child's run |
| `outside.go`'s `Task` of an operator's session, built outside a run | To add by EN4: a `Unit` of its own, whose inbox it drains |

`AgentKind` in `agent_kind_tests.blood` is a fake as demanding as the agent kind: it leases its session, streams, spends, changes the state, asks a person, is cancelled as it waits, and takes a failed step over in a new session, with the run's loop a task of its own.

## What the later batches find

- EN3's `work` forks each unit in a scope of its own, so a cancel of one unit cancels it alone: `std.tasks.Task.cancel` cancels the scope a task is in. Its run cancels every unit by cancelling their parent scope.
- EN3's `task` fills the `Task`, `abs_cwd` and `key` too, and its `do` calls `run_kind`, which checks the temp folders, between its started note and the slots' release.
- EN3's loop takes the notes with `take_notes`, waits with `wait_inbox` as it waits on its channel, answers each `Note.State` with `answer_state`, and calls `end_inbox` as the run ends. `end_inbox` answers every change not yet answered, so none waits forever, and keeps the checkpoint's records: the loop takes the notes once more after `inbox_ended`. `Note` takes EN3's own messages too: started, done and items.
- EN3's `lease` is `lease_unit`, its release func `release_unit_lease`. EN4's `Gate` adds its wait and its enter to `acquire_unit`, which holds the place Go's acquire gives them.
- EN3 implements `Graph` on its nodes for `close_ended` and `talk_keys`, and calls `end_sessions` with a `RunEnd`. It makes its owner number with `new_owner`, once per run.
- EN4's talk takes the step's state hold with its slots, as Go's slots func does: `talk` is the pool's half, with the slots alone.
- `checkpoint.go`'s `Checkpoint`, `CheckpointSaver`, `stepUnit` and `unitKey`, `gate.go`'s `Gate`, `fix.go`'s `FailedFix` and `operator.go`'s `Operator` and `Resolution` join `Engine` and `Question` with their batch.

## The Go tests left to EN3

Nine Go tests test `engine.go` and `pool.go` alone, and each has its Blood test, named in words: `TestNobodyErrorNamesTheQuestion`, `TestHearGivesAFailedToolCallsErrorWithItsSecretsHidden`, `TestFailureOfAPlainError`, `TestLastLimitedRowIsKeptPerLooprail`, `TestSessionKeysTakeNoLoopOrRetry`, `TestPoolRefusesAChildThatRedefinesAnAgent`, `TestItemPaths`, `TestPoolClosesTheSessionsOfAnItem` and `TestASessionServesAStepThatKeepsEveryTmpdirPath`. Each test below runs a looprail through `run.go`'s `Engine.Run`, or tests a function of `run.go`, so EN3 ports it with that code.

- `engine_test.go`, 23: `TestOrderFollowsNeeds`, `TestLimitCapsConcurrency`, `TestHumanTakesNoSlot`, `TestWhenSkips`, `TestOnFailLoopsUntilPass`, `TestMaxLoopsCapGoesToHuman`, `TestStopEndsTheRun`, `TestNoAttentionFails`, `TestForEach`, `TestForEachItemFailureFailsTheStep`, `TestAgentFailover`, `TestNobodyToAskStopsAFailureButNotAnAgentFailover`, `TestCancelStops`,
  `TestContinuePastAFailedGateKeepsItsOutputs`, `TestRejectionGoesAheadAndReturns`, `TestRejectionPastTheCapReachesTheHumanStep`, `TestAheadGateCrashGoesToFailover`, `TestFailedGateSaysWhetherItRejected`, `TestTokensAddUpOverLoopsAndShowWhileRunning`, `TestLiveObserverHearsCommandsLogsAndThoughts`, `TestStepListsItsFilesAndCommands`, `TestStepFilesStayWithinTheCap`,
  `TestAFailoverIsHeldToTheTmpdirLimits`.
- `log_test.go`, 3: `TestEachUnitWritesItsOwnProducer`, `TestARetryWritesToItsLoop`, `TestAnEngineWritesToTheLogItIsGiven`.
- `pool_test.go`, 17: `TestARunAgentIsUsedByOneStepAtATime`, `TestTheRunClosesEveryPooledSession`, `TestACancelledRunClosesItsSessions`, `TestAStepSessionLivesThroughTheGateQuestion`, `TestAStepSessionClosesOnceItsStepSettles`, `TestADifferentCwdStartsANewSession`, `TestADifferentEnvStartsANewSession`, `TestTheSameEnvKeepsTheSession`, `TestDifferentMCPServersStartANewSession`,
  `TestARetryKeepsTheSession`, `TestACancelledSlotWaitReleasesTheSessionKey`, `TestAnExitedHarnessStartsANewSession`, `TestAnIdleLiveSessionHoldsNoAgentSlot`, `TestAResumedSessionWaitsForAFreeSlot`, `TestPausedItemSessionsDoNotStarveTheItemsSteps`, `TestFinishedItemsCloseTheirSessions`, `TestAnItemSessionLivesUntilTheItemsLastStep`.
- `failure_test.go`, 18: `TestAFailureAsksWithItsErrorAndChoices`, `TestAnAgentFailureNamesItsLogFolder`, `TestAFailureAnswersByAction`, `TestAFailureAnswers`, `TestFailureChoices`, `TestARetryRunsTheStepAgainWithTheFeedback`, `TestRetriesAreCappedByMaxRetries`, `TestRetriesDoNotCountAsLoops`, `TestAGateWithALiveAgentTakesAsksAndFeedback`, `TestAnAskWithNoTextAsksAboutTheError`,
  `TestAPerItemGateOffersAskAndFeedback`, `TestATalkHoldsTheAgentsSlots`, `TestATalkWaitsForAFreeSlot`, `TestOnlyAGateWithALiveAgentOffersFeedbackAndAsk`, `TestFailedAskWording`, `TestReviewSortAndUnansweredSplitTheAuditsFindings`, `TestAScriptGatesErrorSkipsOnFail`, `TestAScriptGateSendsOnlyItsRejectionAhead`.

`TestFailureChoices` and `TestFailedAskWording` run no looprail: they test `failureChoices` and `FailedAsk`, pure functions of `run.go`, which EN3 ports with their tests. `pool_tests.blood` and `kind_tests.blood` already hold the pool's and the seam's side of most of the pool's 17, through `lease_unit`, `close_ended` and a fake graph. EN3 adds each as the whole run.

## How parity was checked

A throwaway Go test, added to the Go package with `go test -overlay`, wrote 16,300 generated cases and Go's answers. A throwaway Blood test in the package answered each, and a second Go test compared the answers, as JSON values.

| Cases | What they hold |
| ----- | -------------- |
| 2,000 | `SessionKey`, `ItemPath` and `AgentScope` of names with `/`, `%`, spaces and non-ASCII letters |
| 1,500 | `SessionSpec.differs` and `unseen` of random cwd, env, tmpdirs and MCP servers |
| 300 and 400 | Sequences of `Exhaustion` calls, and of `Define` on one pool |
| 1,500 | Errors built of `CommandError`s, plain errors, wraps and `withLog`, through `Error()` and `FailureOf` |
| 300 and 1,500 | `NobodyError`, and `LiveOf` of random records |
| 800 | Chunks written to a `liveWriter` |
| 1,500 | `IsStop`, `Answer.Value` and `Stops`, with Unicode spaces and `ſ` |
| 1,500 | `Event`'s JSON, of every kind, with times, tokens, changes and files |
| 3,000 | Random graphs, child looprails too: `mayRunAgain` of each step, and `ended` of each entry a lease makes |
| 2,000 | Sequences of leases, keeps, sessions, drops, releases, exits and closes on a shared pool, by two runs |

All 16,300 agreed. The concurrency of a unit's run, its cancel and the run's, a failure mid-fan, a unit that never returns and a capped key are held to Go's order by `kind_tests.blood` and `pool_tests.blood`, which ran 20 times under `--tsan`.

The review's check, of its own generator, on 2026-12-24: 14,000 cases, Go's answers written by a test added with `go test -overlay`, each answered by a throwaway Blood test.

- `SessionKey`, `ItemPath` and `AgentScope` 3,000, `differs` and `unseen` 2,000, `FailureOf` chains of plain errors, `CommandError`s, wraps and `withLog` 2,000, `NobodyError` 500, `liveWriter` chunks 2,000, `IsStop`, `Value` and `Stops` 1,500, `Event`'s JSON 2,000 and `SessionRecord` 1,000.
- All agreed but 277 live lines, each with a broken UTF-8 sequence, as below. Go read the 1,000 records Blood wrote, and Blood Go's.
- It did not cover `mayRunAgain` and `ended` on graphs, `Exhaustion` and `Define` sequences, or pool sequences of two runs: `pool_tests.blood` and `kind_tests.blood` hold those, and EN3's run tests hold them to Go's.

## Where it differs from Go

- A hook leaves its note and goes on, where Go's send waits for the loop. The loop takes the notes in the order they came, and one left after the run ended is dropped, as Go's. A `CommandDone` or `CommandsReset` note is never dropped, as Go saves it at once, but it reaches the checkpoint when the loop takes it: a looprail killed with `SIGKILL` in between runs that command again when it continues.
- A question is shown, its answers taken one at a time and ended, and `ask` runs its check on the asking task. Go's `Ask` keeps the `Check` and `Sent` funcs in the call. What a person sees is the same.
- `Question.hide` is a `looprail.run.logs.Hide`, where Go keeps a func. `FixFailed` joins with `fix.go`.
- A unit that takes a free key at once never counts as waiting, where Go counts it for the moment of its take.
- A session's harness is asked whether it exited outside the pool's lock, where Go asks with it held. Only the unit that holds the key changes its session.
- `close_ended` decides which entries end on a copy taken with the lock, where Go decides under it.
- `define` checks names in the order the map holds them, so its error names the first conflicting one in that order. Go's map order is random when several conflict.
- A live line of output that is no UTF-8 reads one U+FFFD for each broken sequence, as `std.text.from_utf8_lossy` reads it, where Go's string keeps the bytes and Go's JSON writes one U+FFFD for each byte: `E2 82` shows one where Go's `--std` shows two. Only the live line changes: the output itself, and its log, keep the bytes.
- An `Event`'s JSON is std.json's, which leaves `<`, `>` and `&` as they are, its members those of Go, in Go's order.
- `McpAuth` gives a token before each request and hears a refusal, where Go hands go-sdk an `OAuthHandler`, as [The MCP sign-in in Blood](blood-mcpauth.md) does.

## Traps this port met

- A struct named as a prelude type, as `Result`, hides it in the whole namespace, in the files of the first batch too.
- A `priv` function of one file clashes with one of the same name in another file of the package: `duplicate_definition`.
- Inside a method, a free function of the method's name is the method: call it by its full path, as `looprail.run.engine.release_slot`.
- A layer op whose body binds a `with` block's result and then goes on can be refused as `unsupported closure`. Make the op's body the `with` alone, and finish in a helper.
- A `?` inside a `scope` that holds linear tasks is `linear_not_consumed`: wait through a helper that answers a `bool`, and `assert` it.
- A layer that needs a service binds the provider around its own `provide`. Provide a fresh fake with the layers that need it, in one block.
- A struct of `view std.sync.Mutex` fields, built in the function a fork calls, can be handed to a service op. That is the `Unit`.
- `std.Vec.replace` refuses a linear element: rebuild the vector with `Vec.drain_with`.
- A trailing-brace closure in an `if` condition must be in parentheses, or its result bound to a `let`.
