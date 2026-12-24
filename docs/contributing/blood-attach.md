# Following a run in Blood

This page covers `blood/internal/front/attach` and `blood/internal/front/follow`, the ports of the Go packages through which a front end follows a run another process runs. [Porting a Go package to Blood](blood-porting.md) covers the rest of a port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## The type map

Go's `Attach` hands each event to a `Front`, an interface whose methods do I/O, and runs until the run ends. Blood's traits are pure and a closure cannot be stored, so the front end pulls a `Follower` instead.

| Go | Blood |
| -- | ----- |
| `Attach(ctx, dir, front, opts...)` | `attach(dir, mode)`, or `attach_until(dir, mode, deadline)` for a context with a deadline, which gives a linear `Follower` |
| `Front.Event(raw, line, err)` | `Follower.wait_next` gives `Step.Event { raw, decoded }`, `decoded` a `Result` of the line or its `DecodeError` |
| The `Caught(f)` option | `Step.Caught`, given once, at the first wait or before `End` |
| `Attach` returning nil | `Step.End` |
| The `moved` callback inside `Attach` | `Step.Moved { dir }`; the follower's replies and reader move with it |
| `Front.Attached(reply, reader)` | `Follower.reply(reply)` and `Follower.reader()`, a view of the `content.Reader` |
| `Front.Mode()` | the `mode` given to `attach`, `Follower.mode()` |
| The inotify waker | `Follower.next` looks once and may give `Step.Idle`; `wait_next` sleeps `POLL_NS`, 50 ms, between looks |
| `PassThrough` | `pass_through(mut f, fd)`, which writes each line and a newline to an open file |
| `Viewer`, `Adapter`, `Adapt`, `Read` | `adapt()`, `Adapter.event(decoded)`, which gives the `model.Change` or `None`, and `Adapter.run()` |
| `ErrNoEvents`, `ErrGone`, a context's error | `Error { text, kind }`, kind `NoEvents`, `Gone` or `Deadline`, and the `std.tasks.Cancelled` failure |
| `NewID`, `Await`, `Waiting` | `new_id`, `await_reply<T>(dir, mode, reply, deadline, outcome)`, whose `outcome` gives `Option<T>`, and `waiting` |
| `Signal`, `SignalAnswered` | `signal(dir, mode, target, failure, message, deadline)` and `signal_answered`, which gives an `Option` |
| `Refused`, `SignalPlace`, `SignalText`, `SignalName`, `SignalKeepers` | `refused`, `signal_place`, `signal_text`, `signal_name`, `signal_keepers` |
| `follow.Attach(ctx, command, dir, front, wrap, opts...)` | `follow.attach(command, dir, mode)`, which gives a `Followed`: the command's name beside the follower |

A `deadline` is a time of `std.sys.Clock.now`, and 0 is none.

## The surface

`rundir_surface.blood` stands in for what the package needs of two batches not on its base. Each item has Go's behaviour and Go's bytes, and `surface_tests.blood` holds it to Go's own through a test laid into Go's `rundir` with `go test -overlay`.

| Item | Stands for | Swap when it lands |
| ---- | ---------- | ------------------ |
| `append_reply`, with `compact`, `append_locked`, `is_special`, `is_regular`, `same_path`, `deliver_pasted` and `open_form` | Go's `rundir.AppendReply`, of the run folder's second batch, R2 | Call `looprail.run.rundir.append_reply` in `Follower.reply`, and delete these eight. R2's needs `Net`, `Poll`, `Random`, `TlsRoots`, `Clock`, `Tasks`, `http.HostLookup` and `http.Client` besides, so `reply`, `await_reply` and `signal` need them too |
| `OperatorEvent`, `OPERATOR_TITLE`, `apply_operator` | `engine.OperatorEvent` and `OperatorTitle` of EN4, and `Record.Operator` of R2 | Once R2 lands, the title test calls `rec.operator(..)` on the open record with R2's `OperatorEvent` and `OPERATOR_EVENT_TITLE`, which EN4 moves to the engine, and these three go |

- R2's `append_locked` opens without `O_NONBLOCK` and does not check for a regular file, so a FIFO at `replies.jsonl` hangs it, as it hangs Go's. Port this check into it before the swap.
- `append_reply` writes Go's line: the reply as `json.Compact` leaves it, then `"from":{"pid":N,"mode":M}` with the mode as `json.Marshal` escapes it, and a newline. It appends under `flock`, to a new file when the old one was renamed away.
- It refuses what Go's refuses, in Go's words: a reply that is no JSON object, one with a `from` of its own, and a folder no runner holds.
- An authorize reply that pastes an address or types an input is checked as Go's is, its form found in the events, and then refused. R2's version hands it to the sign-in that waits for it, through `harnessauth` and `mcpauth`.
- `apply_operator` sets the operator's title, and makes it the title in force unless a person's stands, as Go's `applyOperator` does. It writes no log entry, which no front reads through this package.

## What differs from Go

- A front end pulls each step, so nothing runs in a goroutine of the package. Go's `PassThrough.Reply` waits for `Attach` to begin; a Blood follower exists only once it began.
- A new line reaches a Blood front up to 50 ms after it is written, as `run/rundir`'s reader polls. Go's wakes on inotify. An idle follower took no CPU tick in 10 seconds of a waiting run.
- An event's `raw` is a `str`, with U+FFFD for each byte that is not UTF-8, as `run/rundir`'s reader gives lines. Go hands the bytes.
- A context's cancel is the scope's: a wait fails `std.tasks.Cancelled`, where Go returns `context canceled`. A deadline is a parameter, and fails with kind `Deadline` and Go's text, `context deadline exceeded`.
- `signal` writes the signal reply with `std.json`, which leaves `<`, `>` and `&` as they are where Go's `json.Marshal` escapes them. The runner reads both the same.
- `new_id` is `r-` and 26 letters of base32, as Go's, from 16 random bytes: 128 bits, where Go's draws 130. When the system's random source fails, it traps, as Go's `crypto/rand` crashes.
- `signal_keepers` copies its list: Blood's `run/rundir` gives the protocol's `SignalKeeper` already, which Go's converts its own to.
- `follow` has no `Wrap`: a test sees what each command's front end receives by pulling the steps itself, and tells the commands apart by `Followed.command`.
- `append_reply` opens `replies.jsonl` with `O_NOFOLLOW` and `O_NONBLOCK`, as `run/rundir` opens its files, and refuses anything there that is no regular file, as `<path>: not a regular file`. Go follows a link, and waits on a FIFO for a reader. An error of the system there is in the C library's words, such as `open <path>: Permission denied`.
- An authorize reply that would deliver a pasted address or an input fails, until R2 lands, as the surface says.
- `std.json` reads an authorize member's fields by their exact names and 128 levels deep. So an authorize reply that spells `url` as `URL`, or holds a member nested deeper, is no paste in Blood, and is appended with its address. Go's reads names in any case and 10,000 levels deep, and delivers or refuses it. R2's `deliver_pasted` decodes the same way.

## What is ours, and why

- `compact` drops the white space between a reply's tokens, as Go's `json.Compact` does: `std.json` writes a value again, with its own escapes and spellings, where Go keeps the reply's.
- `same_path` compares the device and inode of the open file with the file at the path, as Go's `os.SameFile` does: std has no such call.
- `is_file` stats with links followed, as Go's `os.Stat` does in `hasEvents`.

## What the front ends will need

The terminal UI, the web page and the MCP server attach through this package. A follower may run in a `fork`, so one process follows many runs at once while its first task serves.

- `blood build` refuses a fork that reaches `std.sys.Env`, with `worker_violation`: `std.sys.SystemEnv` reads `getenv`, an `extern service` not declared `shareable`. `blood test` takes such a fork. `std.os.Libc`, `Fs`, `Clock` and `Random` are `shareable`.
- A follower needs `Env` only to make a relative run folder absolute, through `front/content`. A fork provides a layer of its own for `std.sys.Env`, which answers `PWD` as the first task read it and nothing else, around the code that attaches. It then reaches no `getenv`.
- `pkg/http`'s server stays on the task that provides `http.Exchange`, so it serves on the first task. Each follower writes what its front end shows into a `shareable service`, whose layer holds `Atomic`s or a `std.sync.Mutex` locked in free functions. The handlers read it there, and append replies with `append_reply` to the follower's folder.

On 2026-12-24 a binary built with `blood build` did this: two forks followed two runs of the dev shell's Go `looprail`, from their starting folders, one named relative to the working folder. Meanwhile its first task served HTTP, whose GET gave each follower's count and last event and whose POST appended answers. Each fork saw its run's 29 lines, each once and in order, through `moved.json`. Go took both answers and both signals, the server stopped once both forks ended, and the process exited 0.

| Front end | Needs |
| --------- | ----- |
| `front/tui` | Calls `Follower.next` from its own loop, between keys, and waits `POLL_NS` on `Idle`. It applies each event through an `Adapter`, replies with `Follower.reply`, and reads content through `Follower.reader()`, again after each `Moved` |
| `front/web` | Follows in a fork, as above, and publishes each change for the server's handlers, or to an `SseHub`. A POST appends through `append_reply` to the folder the follower reads now |
| `front/mcpserver` | Follows each run it reports in a fork, as above. Calls `waiting`, `await_reply` and `signal` per tool call, with a deadline from the call's wait. Its sign-in tools need R2's `append_reply`, which hands a pasted address on |

All three need `Step.Moved` to move any state of their own that names the folder. Two followers of one run each see every event, and two answers to one question are the runner's to settle: the first wins, and the second gets `not waiting`.

## How parity was checked

On 2026-12-24, in folders under a scratch `HOME` and `LOOPRAIL_RUN_DIR`, with every harness variable unset and telemetry off. The dev shell's Go `looprail` ran a shell-only looprail: a shell step, a `human` step, a `wait` step on `until.signal` and a shell step. A throwaway Blood binary of a scratch copy of the workspace followed it, answered and signalled.

- Two Blood followers attached to the runner's starting folder and followed it into the run folder through `moved.json`. Each saw the 30 lines of `events.jsonl`, each once and in order, then `End` as the run ended.
- Both answered the question. Go's runner took the first, `closed` naming its reply id, and refused the second as `not waiting`. The step's output was the first's text.
- The second's signal released the wait, and `signal_text` read `step gate took the release`. The first's title reply showed in the events and as the heading of `looprail runs status`.
- A follower of a run whose runner was killed with `SIGKILL` ended 47 to 51 ms later. `waiting` gave the question it left. A follower that attached to the dead run read its 14 lines and ended.
- After `looprail runs resume`, a follower of the run folder from its first line saw all 40 lines of both sessions. One of the new starting folder saw the 26 of the new session alone, and its answer and the other's signal ended the run.
- A follower of a run waiting on its signal used no CPU tick in 10 seconds. A scope cancel ended a follower's wait 2 ms after it. A `SIGINT` to the runner, which cancels the run, ended its follower 26 ms later.
- Blood's signals to the stopped run were kept, Go's and Blood's texts alike, `kept` then `replaced`, and the resumed run applied the last and passed.
- A folder of a `state.json` and no `events.jsonl` was refused at once with Go's text.
- 20 Blood processes and 20 of Go's `AppendReply` appended 400 replies of 300 KB each to one live run at once: each of the 800 lines read as one JSON reply.
- A reply of 10 MB and one nested 200,000 deep were held to Go's as the surface test holds the rest. A FIFO at `replies.jsonl` was refused at once, where Go's open waited.

`surface_tests.blood` holds the surface to Go's on each run of the tests: 84 written replies and 400 generated ones, and 7 runs of title events. They hold white space, escapes, repeated keys, broken JSON and numbers, raw NUL, CR and newlines, a second line, authorize choices, a reply of 1 MB, and nesting about Go's limit of 10,000 and at 200,000. Go's and Blood's `replies.jsonl` were the same bytes, but for the PIDs, and every error text the same.

## Traps this port met

- A `priv` method of a `priv` struct is private to its file: the other files of the package cannot call it. Leave both bare, as `Stream` is.
- `blood build` refuses a fork that reaches `std.sys.Env`, as `worker_violation` names an `extern service` not declared `shareable`, though `blood test` takes one. Provide a layer of your own for `Env` inside the fork, as [What the front ends will need](#what-the-front-ends-will-need) says.
- `with_timeout` runs its body as a worker, which may not change a value it captures, such as a follower. To cancel a follower from outside, fork a task that cancels `std.tasks.scope_token()`.
- `std.json.Value.Object` holds `buf`s, which a `Vec` does not fill: compare two values by their members' text instead.
- An inline closure's write to a captured local is seen after the call, so a test can count what the closure did.
