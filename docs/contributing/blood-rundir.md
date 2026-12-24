# The run folder in Blood

This page covers `blood/internal/run/rundir`, the port of `looprail/internal/run/rundir`: the record of a run on disk, which every process and both builds read. [Porting a Go package to Blood](blood-porting.md) covers the rest of a port, and [Where Blood differs from Go](blood-differences.md) links here.

## The batches

The package is ported in two batches. R1 holds what rests only on packages already ported. R2 needs the parts of the engine that other batches port, and the runner's sign-in wiring.

| Batch | Go | Blood |
| ----- | -- | ----- |
| R1, ported | `rundir.go` but the questions, `lock.go`, `children.go`, `activity.go`, `status.go`, `question.go`, `title.go`, `signal.go`, the events and `moved.json` of `stream.go`, the operator folder's paths and `OperatorState` of `operator.go`, and `CheckpointFile`, `HasCheckpoint` and `RemoveCheckpoint` | `rundir.blood`, `lock.blood`, `children.blood`, `activity.blood`, `status.blood`, `question.blood`, `title.blood`, `signal.blood`, `stream.blood`, `operator.blood`, `checkpoint.blood` |
| R2, to come | `Record.Question`, `Answer`, `Closed`, `Revise`, `Resolution`, `NeededPerson`, `Operator` and `AppendOperator`, the rest of `checkpoint.go`, `sessions.go`, and `AppendReply`, `FollowReplies` and `deliverPasted` of `stream.go` | none yet |

R2 needs these, none of which is ported:

- `engine.Question`, whose `Hide` hides an answer's texts, `engine.Answer`, `NobodyError` and the context errors `closedWhy` names, all of `engine.go`.
- `engine.OperatorEvent` and `engine.Resolution` of `operator.go`, for `OperatorState.apply` and the operator's records.
- `engine.Checkpoint` and `StepCheckpoint` of `checkpoint.go`, which `Checkpoint` embeds, and `spec.Normalize`, which its reader applies.
- `engine.SessionRecord` of `pool.go`, for `sessions.json`.
- `engine.RelTo` of `run.go`, for the log folder a question records, and `spec.Sets` as `AgentSet`'s JSON.
- `harnessauth.Deliver` and `mcpauth.Deliver`, which `deliverPasted` calls for an `authorize` reply.

R2 ports these 29 Go tests, each of which calls a method or builds a type above:

| Go file | Tests |
| ------- | ----- |
| `rundir_test.go` | `TestQuestionsAndAnswersAreRecords`, `TestAQuestionRecordsItsLogFolderInsideTheRunFolder`, `TestAQuestionReadsBackAsItWasAsked`, `TestAClosedQuestionIsNotOpen` |
| `rundir_test.go` | `TestTheQuestionAnUnattendedRunStoppedAtIsRecordedAndShown`, `TestAPersonsTitleWinsOverTheOperators`, `TestWaitingShowsTheOperatorsCommandAndHowToAnswerIt` |
| `operator_test.go` | `TestAFreshRunArchivesTheOperatorFolder`, `TestOperatorEventsAreRecords`, `TestARunWithNoOperatorKeepsNoOperatorState`, `TestARevisedQuestionKeepsItsID`, `TestAnOperatorRecordJoinsAnEndedRun`, `TestAnAgentsQuestionAndItsAnswerAreRecords`, `TestTheLatestStatusIsInTheState` |
| `checkpoint_test.go` | `TestMismatchBriefs`, `TestMismatchSpecVersions`, `TestCheckpointWithoutSpecVersionsLoads`, `TestCheckpointRecordsSpecVersions`, `TestHeadRecordsEveryBrief`, `TestHeadRecordsNestedLooprails`, `TestBriefsMatchThroughASymlink`, `TestUnresolvedBriefKeysStillMatch` |
| `sessions_test.go`, `wire_test.go` | `TestSessionsKeepsTheRecordsARunContinuesWith`, `TestTheRecordsOfEveryFieldAreTheirGoldenBytes` |
| `stream_test.go` | `TestAppendedRepliesNeverInterleave`, `TestAppendReplyNeedsARunner`, `TestRepliesFollowerSkipsWhatWasThere`, `TestAPastedAddressGoesToItsRedirectAndNotToTheReplies`, `TestAnInputGoesToTheIntakeAndNotToTheReplies` |

## The engine surface

`engine_surface.blood` holds the engine's types the record holds, until EN2 and EN4 land: `StepState`, `ItemState`, `StatusUpdate`, the fields of `engine.Event` a step record holds as `StepEvent`, `PAUSING`, `PAUSED` and the `QUESTION_` kinds. Their JSON is Go's, member for member.

- EN2 brings `StepState`, `ItemState`, `Event` and the `QUESTION_` kinds. `StatusUpdate`, `PAUSING` and `PAUSED` stay here until EN4.
- EN2's `StepState` and `ItemState` derive no `std.Json`. They hold `spec/schema`'s `Value`, `Option` outputs and entries, and the fields Go marks `json:"-"`: `each`, `rejections`, `log`, `output_log` and `start_state`. So they cannot be written as `state.json` as they are.
- Keep this file's `StepState` and `ItemState` as private wire types of `state.json`, converting from and to EN2's, and `Record.changed` reads `each` from EN2's steps. The wire types' JSON is Go's.
- `StepEvent` becomes EN2's `Event`, whose fields are a superset of it. The step record keeps `step_data`'s `logs.StepData`, as Go's does, not `Event.step_event`.
- `front/content` reads the project through `read` now: its `rundir_surface.blood` is gone.

## The files

Every file keeps Go's name, place, format, mode and write discipline, so a run either build started is read, attached to and continued by the other.

| File | Written as | Read as |
| ---- | ---------- | ------- |
| `state.json` | Replaced whole through `fsx.replace`, flushed, at 0600: indented JSON and a newline, members in Go's order | Bounded, with no link followed at the file, into the same members |
| `run.lock` | `flock` exclusive and non-blocking on the open file, made 0644, with the PID written at 0 once emptied; emptied as the record finishes | Held when this process cannot take it, as Go's `held`; `owner` reads its PID only while it is held |
| `mcp.lock`, `keep` | As Go: a lock an MCP server holds, and an empty marker | The same |
| `events.jsonl`, `events-NNNN.jsonl` | One line per write through `O_APPEND`, a new file at 100,000 lines or 10 MiB, a half line cut on open | Line by line, never half a line, the next file once it exists, the end once no process owns the folder |
| `moved.json` | `{"dir", "skip"}` through `fsx.replace` at 0644 | The same |
| `title.txt`, `operator/title.txt` | The title and a newline through `fsx.replace` | Trimmed as Go's `strings.TrimSpace` |
| `signals/<place>.waiting`, `<place>.json` | An empty file at 0644, and the signal's JSON through `fsx.replace` at 0644 | The same, sorted by name |
| `previous/<start>` | A fresh run moves the record and what belongs with it there, as Go | The same |

- `default_dir` hashes the inputs as Go's `json.Marshal` writes them: keys sorted, Go's numbers, and `<`, `>` and `&` escaped. So both builds name the same folder for one invocation.
- A record Blood writes holds `{}` and `[]` where Go writes `null` for no inputs and no steps, and a map in the order it was given. Go reads either.

## What stays in the runs folder

- `find` takes a folder that holds a record, as Go's does. An id is one name under the runs folder, not `.`, `..` or empty, with no NUL, of a folder that is no link. Go's joins `..` and follows a link there.
- Every file the package opens is opened with `O_NOFOLLOW`: `state.json`, the titles, the kept signals, the events, the lock files and the files it makes. A link in their place is refused, where Go follows it.
- A FIFO in place of a file is refused, so no read waits on one. The lock's probe and the empty files it makes open with `O_NONBLOCK`, where Go's open of a FIFO waits forever. Reads are bounded: `state.json` at 256 MiB, an events file at 256 MiB, a title or a signal at 1 MiB.
- `nested_run` takes each step's name from the record and escapes it as Go's `url.PathEscape` does, as Go builds the path.

## Where it differs from Go

- A `Record` is a linear value its caller owns, and holds in a `std.sync.Mutex` when tasks share it. `finish` consumes it, and `leave` lets it go after `abandon`, leaving the lock to the process's death.
- Go keeps the folders this process claimed in a package variable. Blood has none, so `open_claimed` takes the `Claim`.
- `EventsReader.next` looks once and answers a line, `Idle` or `End`. `wait_next` looks every 50 ms, as Go's reader with no inotify does, and a cancelled scope ends the wait. Go's wakes on inotify.
- `shown_names` answers a `ShownNames` value, where Go returns a function. `abandon` answers an `Abandoned`, and `wait_ended` takes nanoseconds.
- `state.json` is read by `std.json`: a value nested past 128 levels, a repeated key or a `null` member other than `inputs` and `steps` fails the read, and keys match exactly. Go reads all of these, and matches keys in any case.
- Go's zero time reads as `0001-01-01 00:00:00` in `format`, where Go shows it in the local zone's offset of year 1, as `0000-12-31 18:42:28`.
- The JSON that `format`, `waiting` and a re-appended run event write is `std.json`'s: no `<` or ` ` escapes, and an object's members as held. Go's `json.Marshal` escapes them and sorts a map's keys.
- An error reads in the system's or `std.json`'s words where Go's names a call, such as `<path>: No such file or directory`, and the C library's text keeps its capital. Each text of the package's own is Go's.
- A step folder whose name unescapes to bytes that are not UTF-8 is skipped by `child_runs`, where Go keeps the bytes.
- `take_signal` fails when it cannot remove the file it read, where Go answers the signal and the error.
- A reader that holds a half line checks, before it reads on, that the file still holds it. When a writer that continued the run cut it off, the reader drops it and reads on from where it began. Go's reader joins it to the bytes of a later line, which can read as a valid event.
- `state.json`'s `started` is kept as its text, so a text that is no time reads, where Go's decoder fails. `archive` then names the folder by the time now.
- An input holding an infinity or NaN hashes as `spec/schema`'s `json_text` writes it, where Go's `json.Marshal` fails and Go hashes no inputs. Go then writes no `state.json` for the run, so no folder is shared.
- A command-line input that is not UTF-8 reaches `default_dir` with one U+FFFD for each bad sequence, as `std.os.args` decodes it, and Go's with one for each bad byte. The runner's port decides it.

## What is ours, and why

- `marshal_inputs` writes Go's bytes for the hash of `default_dir`, from `spec/schema`'s `json_text`, since the folder's name is the contract.
- The lock calls `std.os.Libc`'s `open` and `flock` directly, for `O_NOFOLLOW` and a non-blocking lock, as `run/engine`'s kind slots do. `std.sys.FsSys.getpid` gives the PID, and `std.sys.ProcSys.send_signal` stops the owner.
- `EventsReader` keeps its file open and a buffer of the line not ended, as Go's `lines`: std reads no growing file a line at a time.
- `by_number`, `atoi` and `shell_word` are Go's orders and texts, on `std.num.parse_i64`. `url.PathUnescape` is `gostd`'s `path_unescape`.
- `holdrun` is a binary of this package's own, which its tests build with `blood build`, as Go's tests run their own binary again to hold a record in a process of its own. The tests take turns on its build with `flock`, keyed by a hash of every source under `internal/` and `vendor/`, so none sleeps or waits on a deadline.

## What the engine's port must keep

Go's `Record` takes its own lock, from the engine, the slots, the gate, each wait step, the looprail steps, the title setter and the runner's shutdown. A Blood `Record` takes none, so EN3 must:

- Hold one `std.sync.Mutex` of the `Record` around each of those calls.
- Give `limits` a path that takes no such lock, such as a lock of its own that `write` reads. Go's `lmu` does this, so a slot never waits behind a flushed `state.json`.
- Let `abandon` run on the signal path while another task holds the record, and then end the process with `leave`.

## Open to the owner

`owner`, and so `stop` and `kill_owner`, can signal a PID left behind. A `held` probe of another process holds the lock for a moment after the run died. Go does the same. A review saw 3 stray signals in 2,000 tries against a probing loop, and 1 in Go. Checking that the PID holds the lock, in `/proc/locks`, would close it.

## How parity was checked

On 2026-12-24 the dev shell's Go `looprail` ran the demo looprails `foreach`, `state` and `wave` into a scratch runs folder, and a looprail of a wait on `until.signal`. A throwaway Go test, added with `go test -overlay`, wrote 150 random run folders through Go's `Record`, and a throwaway Blood test 150 through Blood's.

- Both answered every exported query of the 888 folders that hold a record, nested ones and `previous/` too: 22,462 answers. All agreed but 53, and each of those is a JSON escape in `format` or Go's zero time, as above.
- Both failed in the same 5,547 places, with the same text in 4,447. The other 1,100 differ only in the JSON decoder's words.
- 21 calls of `default_dir` named the same folder in both, inputs with HTML characters, U+2028, nested lists and large integers among them.
- A live Go run was read live by Blood, with its PID, and its folder was the same bytes after Blood's reads, a refused signal and a refused title. Blood's `stop` stopped it, which kept its waits.
- Blood kept signals for the stopped run and titled it. Go read both, and `looprail runs resume` applied the kept signals and kept the title. Blood's `kill_owner` killed the resumed run, and both read it dead and interrupted.
- Two Blood `holdrun` records were read live by Go, with their PIDs. Go's `Stop` finished one with exit 130, and its `KillOwner` killed the other. Both builds read the first finished and the second dead.

A review on the same day repeated this with runs of its own. Both builds read 162 Go folders alike, and 1,200 racing claims had one winner each. 300 SIGKILLed writers of `state.json` and events left no torn read. 6,002 generated inputs and 1,600 `default_dir` calls named the same folder in both.

## Traps this port met

- `assert a && finish_ok(move rec, …)` is refused as `linear_not_consumed`: `&&` may skip the call. Finish the record on a line of its own first.
- A test that tries several things between `open` and `finish` uses helpers that answer a value, as `read_or_empty` does: a `?` between them leaves the record unconsumed.
- Inside `provide { std.sys.Env.Test }`, `std.sys.Env.var` reads the test's table: read a real variable before the block.
- `std.json` refuses `null` for a member that is no `Option`, which Go writes for a nil map or slice. A private wire struct with `Option` members reads it, as `Wire` does.
- `std.time.Timestamp` holds no year before 1677, so Go's zero time cannot be parsed: keep a time as its text.
- A fork's result in a tuple from a `scope` is `t.join_ok()`.
