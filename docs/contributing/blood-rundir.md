# The run folder in Blood

This page covers `blood/internal/run/rundir`, the port of `looprail/internal/run/rundir`: the record of a run on disk, which every process and both builds read. [Porting a Go package to Blood](blood-porting.md) covers the rest of a port, and [Where Blood differs from Go](blood-differences.md) links here.

## The batches

The package was ported in two batches. Both are in: R1 rests only on packages that were ported then, and R2 on the engine's types of EN2 and the sign-in packages.

| Batch | Go | Blood |
| ----- | -- | ----- |
| R1 | `rundir.go` but the questions, `lock.go`, `children.go`, `activity.go`, `status.go`, `question.go`, `title.go`, `signal.go`, the events and `moved.json` of `stream.go`, the operator folder's paths and `OperatorState` of `operator.go` | `rundir.blood`, `lock.blood`, `children.blood`, `activity.blood`, `status.blood`, `question.blood`, `title.blood`, `signal.blood`, `stream.blood`, `operator.blood` |
| R2 | The questions of `rundir.go`, the rest of `operator.go`, `checkpoint.go`, `sessions.go`, and `AppendReply`, `FollowReplies` and `deliverPasted` of `stream.go` | `questions.blood`, `operator.blood`, `checkpoint.blood`, `sessions.blood`, `replies.blood`, and `wire.blood` for `state.json`'s steps and sets |

R2 ported its 29 Go tests one for one, in `question_record_tests.blood`, `operator_tests.blood`, `checkpoint_tests.blood`, `sessions_tests.blood`, `wire_tests.blood` and `replies_tests.blood`. Four more test what Blood adds: `a closed question says why`, `a cancel ends the wait for the next reply`, `a fifo or a folder in place of the replies is refused at once` and `a number json cannot hold writes no checkpoint and no state`.

`front/attach`'s `surface_tests.blood` holds `append_reply` and `Record.operator` to Go's on 487 replies and 7 runs of titles, and holds that a reply refuses a link at `replies.jsonl`.

## The engine surface

`engine_surface.blood` holds what the record needs of the engine's EN3 and EN4 batches, which are not ported yet. Each keeps Go's fields, and the records it writes Go's JSON.

| Name | Go | Swap for |
| ---- | -- | -------- |
| `rel_to` | `engine.RelTo` of `run.go` | EN3's port of it |
| `OperatorEvent` and the `OPERATOR_EVENT_` kinds | `engine.OperatorEvent` and `engine.Operator*` of `operator.go` | EN4's |
| `StatusUpdate`, `Resolution` | `engine.StatusUpdate`, `engine.Resolution` | EN4's |
| `EngineCheckpoint`, `StepCheckpoint`, `UnitProgress` | `engine.Checkpoint` and its parts, of `checkpoint.go` | EN4's, which `Checkpoint.checkpoint` then holds |
| `PAUSING`, `PAUSED` | `engine.Pausing`, `engine.Paused` of `gate.go` | EN4's |

- The engine's own types are used wherever EN2 has them: `Record.changed` takes `engine.Event` and `engine.StepState`, a question is an `engine.Question`, an answer an `engine.Answer`, and `sessions.json` holds `engine.SessionRecord`s.
- EN2's `StepState` and `ItemState` derive no `std.Json` and hold fields Go marks `json:"-"`. `state.json` writes and reads them through the private `StepWire` and `ItemWire` of `wire.blood`, whose JSON is Go's. `checkpoint.json` writes its steps the same way, through `StepCheckpointWire`.
- If EN4's types derive no `std.Json` either, keep the wire types of `checkpoint.blood` and convert.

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
| `checkpoint.json` | Replaced whole through `fsx.replace`, flushed, at 0600: Go's members in Go's order, each map's keys sorted, `briefs` and `inputs` as `null` when unset | Bounded at 256 MiB, with no link followed, its values made as Go's `spec.Normalize` makes them |
| `sessions.json` | Replaced whole as `checkpoint.json` is, its keys sorted | Bounded at 64 MiB, with no link followed; none when it is not there or holds `null` |
| `replies.jsonl` | One line per reply, under the file's `flock`, through `O_APPEND` and `O_NOFOLLOW`, again into a new file when the one opened was renamed away | Followed from where the file ended, found under a shared `flock`, or from its start once it is made |
| `logs/<session>/looprail/` | The question, answer, closed, resolution and operator records, through `run/logs` | As `run/logs` reads them |

- `default_dir` hashes the inputs as Go's `json.Marshal` writes them: keys sorted, Go's numbers, and `<`, `>` and `&` escaped. So both builds name the same folder for one invocation.
- A record Blood writes holds `{}` and `[]` where Go writes `null` for no inputs and no steps, and a map in the order it was given. Go reads either.
- A question record's data is Go's member for member, its schema compacted and the operator's proposal written as Go writes the `any` it holds. `wire_tests.blood` holds it to Go's `testdata/records.golden`, byte for byte.
- A run's `--set`s are written as Go writes a `spec.Sets`: each `AgentSet` by its Go field names, `Command` to `Config`, with `null` for what is unset.

## What stays in the runs folder

- `find` takes a folder that holds a record, as Go's does. An id is one name under the runs folder, not `.`, `..` or empty, with no NUL, of a folder that is no link. Go's joins `..` and follows a link there.
- Every file the package opens is opened with `O_NOFOLLOW`: `state.json`, the titles, the kept signals, the events, the lock files and the files it makes. A link in their place is refused, where Go follows it.
- A FIFO in place of a file is refused, so no read waits on one. The lock's probe, the empty files it makes and the append of a reply open with `O_NONBLOCK`, where Go's open of a FIFO waits forever. A reply is refused with `<path>: not a regular file`. Reads are bounded: `state.json`, `checkpoint.json` and an events file at 256 MiB, `sessions.json` at 64 MiB, a title or a signal at 1 MiB.
- `checkpoint.json`, `sessions.json` and `replies.jsonl` are opened with `O_NOFOLLOW` too, where Go follows a link.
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
- `finish` consumes the record, so nothing records through it after: Go's answers `false` to an operator event, an error to a title, and writes nothing for a question.
- `revise` answers an `Option`, where Go answers an id and a `bool`. `closed` takes a `CloseCause`, the four kinds of error Go's `closedWhy` tells apart.
- A question hides with a `run/logs` `Hide`, as `redact.exact` makes it, where Go's carries a func. It also hides the escaped forms of each secret, as [Where Blood differs from Go](blood-differences.md) says for `redact`.
- `checkpoint.json` and `sessions.json` are read by `std.json`, as `state.json` is: past 128 levels, a repeated key, a key in another case or a `null` struct fails the read, and an error reads in `std.json`'s words.
- The numbers of `state.json`'s steps read as floats, as Go's `json.Unmarshal` reads an `any`. A float that is NaN or infinite fails the write of `state.json` and `checkpoint.json`, as Go's encoder fails, so no file holds a `null` in its place.
- A resolution's times are RFC 3339 text. One `std.time` cannot read, as Go's zero time, is written as it is and counts as 0 in the spans, where Go's subtracts year 1.
- The data of a record is `std.json`'s, as [The run logs in Blood](blood-logs.md) says: a float field writes `42.0`, and `<`, `>`, `&`, U+2028 and U+2029 stay as they are. Go reads either.
- A reply must be text, which Go's `[]byte` need not be, and is checked as one JSON value 10,000 levels deep, as an event is. An `authorize` member's keys match in any case, as Go's. One `std.json` cannot read, nested past 128 levels or with a repeated key, refuses the reply, where Go's delivers it, so no pasted address is ever kept in the replies. `follow_replies` looks every 50 ms, where Go's wakes on inotify.

## What is ours, and why

- `marshal_inputs` writes Go's bytes for the hash of `default_dir`, from `spec/schema`'s `json_text`, since the folder's name is the contract.
- The lock calls `std.os.Libc`'s `open` and `flock` directly, for `O_NOFOLLOW` and a non-blocking lock, as `run/engine`'s kind slots do. `std.sys.FsSys.getpid` gives the PID, and `std.sys.ProcSys.send_signal` stops the owner.
- `EventsReader` keeps its file open and a buffer of the line not ended, as Go's `lines`: std reads no growing file a line at a time.
- `by_number`, `atoi` and `shell_word` are Go's orders and texts, on `std.num.parse_i64`. `url.PathUnescape` is `gostd`'s `path_unescape`.
- `wire.blood` carries values between the engine's `spec/schema` values and `std.json`'s with stacks of its own, keys sorted as Go writes a map, and `hidden_json` runs a `Hide` over strings and keys, as Go's `hideIn`, sorting by the hidden keys.
- `replies.blood`'s `compact` is Go's `json.Compact`, which `std.json` does not give: the line must be one line. Its members are read with `std.json.Doc`. `choice_of` matches an `authorize` member's keys as Go's decoder does, with `gostd`'s `equal_fold_ascii`.
- `holdrun` is a binary of this package's own, which its tests build with `blood build`, as Go's tests run their own binary again to hold a record, or to append replies, in a process of its own. The tests take turns on its build with `flock`, keyed by a hash of every source under `internal/` and `vendor/`, so none sleeps or waits on a deadline.

## What the engine's port must keep

Go's `Record` takes its own lock, from the engine, the slots, the gate, each wait step, the looprail steps, the title setter and the runner's shutdown. A Blood `Record` takes none, so EN3 must:

- Hold one `std.sync.Mutex` of the `Record` around each of those calls.
- Give `limits` a path that takes no such lock, such as a lock of its own that `write` reads. Go's `lmu` does this, so a slot never waits behind a flushed `state.json`.
- Let `abandon` run on the signal path while another task holds the record, and then end the process with `leave`.
- Hold the same lock around `question`, `answer`, `closed`, `revise`, `resolution`, `needed_person` and `operator`, which keep the open questions and the operator's state in the record.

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

### R2

On the same day R2 was held to Go both ways. A script wrote 300 random scenarios of a run's records: questions with every field, answers with values, files and a hidden secret, closes for each cause, revisions, resolutions, unattended stops, operator events, titles, step changes, checkpoints, sessions, ends and deaths, and operator records after them. A throwaway Go test, added with `go test -overlay`, played each through Go's package, and a throwaway Blood binary through Blood's, each death a process that exits with the record open.

- The 2,891 results of the calls agreed: every id, every revision taken or refused, every `append_operator` taken or refused.
- Both builds read all 600 folders, each build's own and the other's: the record, the open questions, nested ones too, `format`, `waiting`, the checkpoint, its finished steps, `mismatch` against six heads, the sessions and the title. Of 7,800 answers all agreed but 70 texts of `format` and `waiting`, each a JSON escape, as above.
- Go read the Go and the Blood folders of each scenario alike, in all 3,900 answers. Of 1,730 records' data, 993 were Go's bytes, and the rest differ only in a float's `.0` or an HTML escape. 70 checkpoints and 113 sessions were Go's bytes, and 36 checkpoints differ only so.

The dev shell's Go `looprail` ran a looprail of a shell step, a `for_each` step, a human step and a step that fails until a flag file exists, with `--std`.

- `looprail runs answer` answered the human step. Blood read the live run, and both builds gave the same answers to it, its checkpoint and its open question.
- Blood appended two answers to the failed step's question, stop and then skip. The Go runner took stop and refused skip, `not waiting`, as the first answer wins. The run ended failed and kept its checkpoint.
- Blood read that checkpoint and wrote it again, Go's bytes. `looprail runs resume` continued from it with no `--force`: the steps that had passed did not run again, and the run passed. A fresh run took a Blood reply as the human step's answer.
- A Go and a Blood process appended 200 replies of 16 KiB each to one file at once, under a Blood record. No line was torn, each process's stayed in order, and a Go and a Blood follower read the same 400 lines.
- A half line a killed writer left was joined to the next reply by both followers alike, and the line before they began was skipped by both.
- The follower keeps that join, unlike the events reader: the file is shared with Go's runner, and no appender cuts a half line off. The joined line is a valid reply only when the next reply's first key starts with `,`, `:`, `}` or `]`, which no looprail writer sends.

A review on the same day repeated R2 with runs of its own.

- A Go run of integer and float inputs, state, outputs and `for_each` outputs failed at a step, Blood read and wrote its checkpoint and `state.json` again, Go's bytes, and `looprail runs resume` went on with no `--force`. Every rendered value was the one a Go-only resume rendered.
- 2,300 generated pairs of checkpoints gave the same `mismatch` and finished steps in both builds but 15. Those held one brief by two paths to it, where Go's answer changes with its map's order, and Blood's was one of Go's. Then Go's `Mismatch` found none between 1,500 checkpoints and Blood's rewrite of each. Blood's rewrite was Go's member for member and number for number, only string escapes differing.
- 327 replies, among them white space, repeated keys, escaped keys, control bytes, 10 MiB strings, 10,001 levels and `authorize` members, were taken or refused alike, with Go's bytes or error text. A Go and a Blood appender wrote 400 replies of 16 KiB at once with no torn line.

## Traps this port met

- `assert a && finish_ok(move rec, …)` is refused as `linear_not_consumed`: `&&` may skip the call. Finish the record on a line of its own first.
- A test that tries several things between `open` and `finish` uses helpers that answer a value, as `read_or_empty` does: a `?` between them leaves the record unconsumed.
- Inside `provide { std.sys.Env.Test }`, `std.sys.Env.var` reads the test's table: read a real variable before the block.
- `std.json` refuses `null` for a member that is no `Option`, which Go writes for a nil map or slice. A private wire struct with `Option` members reads it, as `Wire` does.
- `std.time.Timestamp` holds no year before 1677, so Go's zero time cannot be parsed: keep a time as its text.
- A fork's result in a tuple from a `scope` is `t.join_ok()`.
- A `match` over a linear `Option`, as a `Record` held in one, needs `match move`: `if x is .Some(r)` borrows it, and `x = .Some(…)` over it leaves the old one unconsumed. Swap with `std.mem.replace` and consume what comes out.
- A `fn` with neither `pub` nor `priv` is reachable from another package, as `state_bytes` is from a tool, so it is API in all but name.
- A test that runs a server of the vendored `http` counts what reaches it in `std.sync.Atomic`s, which a layer may take: a layer cannot take a `Mutex` to keep what it saw.
- `std.json` writes `.Some(false)` of an `Option<bool>`, where Go's `omitempty` leaves a false out: a value read from JSON keeps a false Go would drop.
