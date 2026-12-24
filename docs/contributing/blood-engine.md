# The run engine in Blood

This page covers `blood/internal/run/engine`, the port of `looprail/internal/run/engine`, which is ported in four batches. It maps each Go type of the first batch to its Blood type, says what the later batches find and must not redo, and lists each Go mechanism the port replaced. [The kind seam and the session pool in Blood](blood-engine-kinds.md) covers the second. [Porting a Go package to Blood](blood-porting.md) covers the rest of a port, and [Where Blood differs from Go](blood-differences.md) links here.

## The batches

| Batch | Go files | State |
| ----- | -------- | ----- |
| EN1 | `state.go`, `signal.go`, `wire.go`, `slots.go`, `kindslots.go`, `changes.go`, `describe.go`, `summary.go`, `wait.go` | Ported |
| EN2 | `engine.go`, `pool.go` | Ported: [The kind seam and the session pool in Blood](blood-engine-kinds.md) |
| EN3 | `run.go` | To come |
| EN4 | `fix.go`, `checkpoint.go`, `operator.go`, `gate.go`, `propose.go`, `investigate.go` | To come |

## The type map

| Go | Blood | File |
| -- | ----- | ---- |
| `Tokens`, `Changes`, `Files`, `Option`, `Attachment`, `Proposal`, `CommandAsk`, `Failure`, `OperatorResponse`, `Recommendation`, `FixProposal`, `AccessRequest`, `ETA` of `wire.go` | The types of `looprail.protocol.events`, named there: Blood has no plain type alias | none |
| `StateChange` | `looprail.protocol.events.StateChange`, whose fields are Go's, its `At` RFC 3339 text | none |
| `StateObserver` | none: `change_state` and `updated_changes` return the changes, which EN3 hands the observer | `state.blood` |
| `*State`, nil for none | `State`, `State.none()`, made by `State.of(view, writable, writer)` | `state.blood` |
| `State.Set`, `Append`, `Change`, `CommandDone` | `State.apply` with `set_op`, `append_op`, any ops, and a `RanCommand` | `state.blood` |
| A `*State` its unit's goroutines share, and its `mu` | `SharedState` from `share_state`: `shared_apply`, `shared_hold`, `close_shared_state` | `state.blood` |
| `StateOp`, `ranCommand`, `stateApplied` | `StateOp`, `RanCommand`, `Applied { n, err }` | `state.blood` |
| `stateChange` | `StateChangeAsk`, with no reply channel | `state.blood` |
| `(*run).changeState` | `change_state(f, mut state, step, ask) -> RunChange` | `state.blood` |
| `unitOutputs`, `updated`, `(*run).update` | `UnitOutputs`, `Updated`, `update`, `updated_changes`, `log_updated` | `state.blood` |
| `initialState`, `itemErr`, `stateEntry`, `changes` | `initial_state(f, kept)`, `item_err`, `state_entry`, `changes_state(kind)` | `state.blood` |
| `writeStartState`, `StartStateFile`, `ErrStateReadOnly` | `write_start_state`, `START_STATE_FILE`, `STATE_READ_ONLY` | `state.blood` |
| `Signal`, `SignalAnswer` | The same, `fail` and `early` an `Option<bool>` as Go's `omitempty` | `signal.blood` |
| `SignalOutcome`, `SignalState` | `SIGNAL_TAKEN` and the other `str` consts, and an enum | `signal.blood` |
| `*Signals`, nil for none | `std.sync.Mutex<Signals>` from `new_signals`, `none_signals` | `signal.blood` |
| `Open`, `End`, `Send`, `Await`, `Mark` | `open_signals`, `end_signals`, `send_signal`, `await_signal`, `mark_signal` | `signal.blood` |
| `*SignalWait`, `C`, `Close` | `SignalWait`: `wait` blocks, `received` does not, `close`, and `reachable` for a non-nil `C` | `signal.blood` |
| `ParseSignal`, `SignalPlace`, `SignalTarget`, `RefuseSignal`, `EarlySignal` | `parse_signal`, `signal_place`, `signal_target`, `refuse_signal`, `early_signal` | `signal.blood` |
| `*Slots`, `Usage` | `std.sync.Mutex<Slots>` from `new_slots`, and the protocol's `Limit`, whose fields and JSON are Go's `Usage`'s, made by `usage_of` | `slots.blood` |
| `Acquire` and the release func | `acquire_slot` and `release_slot(s, move lease)` of a linear `SlotLease` | `slots.blood` |
| `Observe`, `Usage()` | `observe_slots`, then `observed_slots`, the latest usage since the last take, and `slots_usage` | `slots.blood` |
| `*KindSlots`, nil for none | `KindSlots`, passed as an `Option` | `kindslots.blood` |
| `KindSlots.Acquire`, `Running` | `acquire_kind_slot`, which gives a linear `KindLease`, `release_kind_slot`, `KindSlots.running` | `kindslots.blood` |
| `*Tally`, `NewTally`, `Add`, `Total` | `Tally`, an index into `std.sync.Mutex<Tallies>`: `new_tally`, `tally_add`, `tally_total` | `changes.blood` |
| `Latest`, `Change`, `FilesCap`, `capList` | `latest`, `Change`, `FILES_CAP`, `cap_list`. `Change` copies `agent/harness`'s, as Go's does, under Go's debt #1561 | `changes.blood` |
| `summaryLine`, `describe`, `summarize`, `scriptInput`, `runtimeOf` | `summary_line`, `describe -> Described`, `summarize(entries, outputs)`, `script_input`, `runtime_of` | `describe.blood` |
| `DefaultSummaryWait`, `FailureSummaryFile`, `NoSummary`, `LimitedSummary`, `errNoSession` | `DEFAULT_SUMMARY_WAIT_NS`, `FAILURE_SUMMARY_FILE`, `NO_SUMMARY`, `LIMITED_SUMMARY`, `NO_SESSION` | `summary.blood` |
| `isAgent`, `upstreamAgent`, `WriteFailureSummary` | `is_agent(kind)`, `upstream_agent(f, name)`, `write_failure_summary` | `summary.blood` |
| `Wait`, `WaitAPI`, `Wait.Clone` | `Wait`, its times RFC 3339 text, the protocol's `WaitAPI`, whose JSON is Go's, and Blood's own `clone` | `wait.blood` |
| `WaitShown`, `WaitShower`, `ShowWait` | `WaitShow`: `Show`, `Update` and `End`, which a unit hands its Attention in order | `wait.blood` |

A value Go holds in an `any`, of the state, an op or an output, is a `looprail.spec.schema.Value`, the type spec checks it in. `imports.toml` lets the package use `internal/spec/schema` for it.

## What the later batches find

- EN2 defined `StepState`, `StepResult`, `Task`, `Event`, `Attention` and `Engine`. `summarize` takes a step's entry count and outputs, and `describe` a step, so `StepState` is built from them. `Task.state` is a `State`, and the run's `std.sync.Mutex<Signals>` is on the `Unit` beside it.
- `Attention.show_wait` takes the `WaitShow` events in place of `ShowWait`. `proposing.ShowWait` passes them on.
- EN3's `stateFor` and `hold` are `State.of` of the scope's view, writable when `changes_state` says so. The closure that `State.apply` takes sends a `StateChangeAsk` to the engine's loop and returns the `Applied` it answers.
- A hold that more than one task reaches, as the agent's state tools and its live turns do, is a `SharedState`. Never wrap a `State` in a lock of your own and call `apply` on a copy: two changes would plan on the same view, and the one settled last would drop the other's.
Go holds the hold's lock across the round trip, and `shared_apply` keeps that order: a second change waits until the first has settled, then plans on the view it left. For example, two tool calls that each append to `errors`:

```blood
let h = share_state(State.of(view, true, writer))
// In each task of the session's tools:
let a = shared_apply(h, f, log, [append_op("errors", entries)], .None) { held, cmd =>
    ask_the_loop(held, cmd)
}?
let shown = shared_hold(h).get("errors")
```

- EN3's loop calls `change_state` and `update`, then tells the observer of each change they return, writes the records with `log_updated`, and keeps the state in the checkpoint. `RunChange.command` is the command to record, set only when every op held. It handles one ask at a time, so the run applies the asks in the order they come.
- EN3's `startStateOf` is `InRunDir` of the `START_STATE_FILE` in the unit's folder. `InRunDir` and `RelTo` belong to `run.go`, so EN3 ports them and their test.
- EN3's `acquire` is EN2's `acquire_unit`, which takes a `SlotLease`, then a `KindLease`, and gives both back. Both are linear, so a path that drops one does not compile: give a `SlotLease` back with `release_slot` on the failure path too, before the `?` of the kind slot. A cancelled scope fails either wait with `std.tasks.Cancelled`, which stands for Go's context error.
- Go's `Slots.Observe` calls its func on every change. `observed_slots` hands on only the latest usage, which is all its two observers keep, so it never grows. The observer is a task of EN3's that loops until the run ends, then takes once more:

```blood
observe_slots(slots)
loop {
    let seen = slots_generation(slots)
    if observed_slots(slots) is .Some(usage) { tell(usage) }
    if run_ended() { break }
    wait_slots_change(slots, seen)?
}
if observed_slots(slots) is .Some(usage) { tell(usage) }
```

- `Limit` is Go's `Usage`, with `waiting` `.None` at 0. `front/std`'s limits event writes `waiting` for every capped key, 0 too, as Go's does: it sets `waiting` to `.Some(n)` when `max` is set.
- EN3's `summaryWait`, `asks`, `failureSummary`, `summarise`, `failureTask` and `inPlace` need the node graph and the pool. `upstream_agent` is their walk, over the file's needs.
- EN3 and EN4 keep `keepsOutputs`, `updateFailed` and `endsWithOutputs`, which need `Result`. `item_err` is the text those use.
- `rundir` keeps a signal for a stopped run in the `keep` closure that `send_signal` takes, and reads Go's `<place>.json`, which `Signal` decodes.
- `kinds`' wait on until.signal calls `await_signal`, then `SignalWait.wait` in place of a receive from `C`, and `close` as its attempt ends. Close every wait: a signal it took and never handed on stays in the `Signals` until then, where Go's garbage collector drops the channel.
- Go's state, summary, wait and `RelTo` tests that run the engine have no test here yet: `TestStepsChangeAndReadTheState` and 14 more of `state_test.go`, all six of `summary_test.go`, `TestAWaitStepIsSavedInFlightAsItBegins` and `TestRelTo`. The batch that ports the code they run ports them.

## What Blood replaced

| Go | Blood, and why |
| -- | -------------- |
| A `sync.Mutex` inside `Signals`, `Slots`, `Tally` and `State` | A linear struct behind a `std.sync.Mutex` the constructor returns, which free functions take: a struct that holds a lock cannot be shared with a fork. `State` holds no lock: its caller locks |
| A goroutine blocked on a channel or a buffered channel used as a semaphore | A `Bell` in the locked state: a `std.sync.WaitFlag` that each change sets and replaces, which waiters park on |
| Go's semaphore hands a freed slot to the waiter that came first | A ticket queue per key: a release hands the slot to the first ticket, and a newcomer cannot take it |
| A `context.Context` | The calling scope's cancellation, which fails a wait `std.tasks.Cancelled` |
| A release func with `sync.Once` | A linear `SlotLease` and `KindLease`, each given back exactly once, which the compiler holds |
| `Slots.Observe(fn)` | A mailbox of one: each change leaves its copy in place of the one before, which `observed_slots` takes |
| A `State`'s `mu`, held across the round trip to the run | `SharedState`'s `busy` mark, which a second change waits on with the `Bell` |
| `Signals.Open(f, keep)` | `open_signals(s, f, keeps)` and a `keep` closure that `send_signal` takes |
| `State.change`, a closure | The `run` closure that `State.apply` takes, or `plan` and `settle` |
| `Tally.parent`, a pointer | An index into one tree of tallies under one lock, so an add reaches a child and its parents at once |
| `KindSlots.Poll` and a timer | `poll_ns` and `std.tasks.sleep`, which a cancelled scope ends |


## The files

- `start-state.json` holds the state on one line with its keys sorted, as Go's `json.Marshal` writes a map, and a newline. Strings keep `<`, `>` and `&`, which Go escapes, so both read either file.
- `failure-summary.md` holds the same bytes: the text, its trailing newlines cut to one.
- `Signal`, `SignalAnswer`, `Limit` and `WaitAPI` read and write Go's JSON, members in Go's order, a `std.json` map's in the order it holds them.
- A kind slot is an exclusive `flock` on `<dir>/<kind>/slot-<n>.lock`, as Go's, made `0644` in a folder made `0755`. A Go and a Blood run of one home share the slots. The lock goes with its process, so a run killed with `SIGKILL` gives its slot back, and no count is kept anywhere else.
- A lock file is opened with `O_NOFOLLOW`. Go follows a symbolic link there, and would lock and make a file outside the folder.

## How parity was checked

The coder's check:

A throwaway Go test, added to the Go package with `go test -overlay`, wrote 21,056 generated cases and Go's answers. A throwaway Blood test answered each, and the Go test compared the answers.

- The cases cover `ParseSignal`, `summaryLine`, `summarize`, `Tally`, `Latest`, random sequences of `Signals` calls, of `Slots` acquires and releases with their observed usage, of a unit's `State` changes against the run, `stateEntry`, `initialState`, `update`, `upstreamAgent` and `describe`.
- Go read back what Blood wrote: the wire JSON of 2,000 signals, answers, usages and waits, and 800 `start-state.json` files.
- All agreed but 13 state cases, where spec's error quotes an appended value otherwise, as below.
- A Go process held a kind slot while a Blood test counted and tried it, then the reverse: each saw the other's lock.

The review's check, of its own generator, on 2026-12-24: 20,163 cases, Go's answers written by a test added with `go test -overlay`, each answered by a throwaway Blood test.

- `ParseSignal` 4,022, `summaryLine` 3,000, `summarize` 2,000, `Latest` 1,000, `Tally` 800, `Signals` sequences 1,500, `Slots` sequences 1,500, `initialState` 841, a unit's `State` against the run 2,500, `update` 1,500, and `describe` and `upstreamAgent` over 1,500 generated files.
- Values Go holds in an `any` crossed tagged, so an `int64`, a `float64` and a `json.Number` stayed apart, with `MaxInt64`, `2^53 + 1`, `1e21`, `-0.0`, `null` and nested values.
- All agreed but 12. Two are an index too large, as below. Ten are `spec`'s quoting below, and none is the engine's.
- Go read back 1,000 of Blood's signals, answers, usages, waits' requests and start states, and a start state nested 9,990 deep.
- A Go process and a Blood test each held a kind slot while the other counted and tried, and each was killed with `SIGKILL`, which freed the slot.

## Where it differs from Go

- `parse_signal` of an index too large for an `i64` says `its index is out of range`, where Go adds `strconv.Atoi`'s own text.
- A second signal to keep for a stopped run waits for the first's keep, as Go's does under its lock, but outside the lock.
- `spec`'s `change_state` quotes the value in `append takes a list of the entries to add, not <value>` with its JSON writer. Go's `show` quotes a string with `strconv.Quote`, so `"\x7f"` and `"\u00a0"`, and writes anything else with `json.Marshal`, which escapes `<`, `>` and `&`. An author sees it in a state tool's error. It is spec's to change, in `state.blood`'s `.List(entries) = given else` branch: show a `.Str` with `looprail.gostd.quote`, `.Null` as `null`, and the rest as `json_text` with `<`, `>` and `&` written `\u003c`, `\u003e` and `\u0026`.
- A state record's text, `<op> <name> <value>`, writes `<`, `>` and `&` as they are, where Go's `json.Marshal` escapes them. A person reads it in the step's log.
- A kind slot's error reads `open <path>: <the C library's text>`, such as `Permission denied`, where Go's is lower case.
- Go's `Mark` of `SignalWaiting` makes a place with no channel, which a signal then blocks on. Nothing marks a place waiting, and `mark_signal` takes it into the place's inbox, never blocking.

## Traps this port met

- `std.tasks.Task.cancel` cancels the scope the task is in, so its siblings too. Give the task to cancel a `scope` of its own.
- A closure parameter cannot be called inside a `Mutex.with` block: decide with the lock held and call it outside.
- `fail` is a word of Blood: a parameter named `fail` breaks the parse at `if fail {`.
- ThreadSanitizer reports a race when a `std.sync.Shared<WaitFlag>` is freed by the last task to release it. `Bell` keeps every flag until it reads a count of one, with acquire order, and frees it then. That load reads the waiters' release decrements, which ThreadSanitizer models, so it sees the order the fence gives.
- A waiter takes its flag with the lock held, and every change rings with the lock held. A `WaitFlag` stays set once notified, so a ring between the unlock and the park still ends the park: no wake is lost.
- `WaitFlag.wait_cancel` returns at once in a cancelled scope. A wait that must outlast a cancel, as a signal waiting for another's keep, parks with `park_through`, or it spins.
- A literal `[a, b]` passed as a `Vec` argument can be typed as an array: bind it to a `let` with a `Vec` type.
- `looprail.spec.schema.Value` has no `Eq`: compare two through `json_text`.
