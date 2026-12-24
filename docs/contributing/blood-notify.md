# The notifier in Blood

This page covers `blood/internal/notify`, the port of `looprail/internal/notify`: how a caller runs it, the desktop sink that Blood cannot reach yet, what differs from Go and the code of its own it keeps. [Where Blood differs from Go](blood-differences.md) links here.

## Running it

Go's `Start` returns a notifier whose goroutines outlive it. A Blood task cannot, so the caller runs `Notifier.run` in a task of its own while it writes, and frees the notifier once that task ended:

```blood
let n = looprail.notify.start(cfg)
scope {
    let t = fork { n.run() }
    let _ = n.write(line)
    n.close()
    std.tasks.Task.join_ok(move t)
}
looprail.notify.free(move n)
```

- `start` reads the environment for the desktop's sink: a task cannot, as `std.sys.Env` is no shareable service. A notifier whose settings notify nothing is off, Go's nil one, and its `write`, `run` and `close` do nothing.
- `run` runs the classifier, the dispatcher, one task for each sink and one for each notify command, with `std.tasks.run_workers`.
- `close` returns once the sinks are done or the wait passed, as Go's does. The caller's join still waits for `run`, where Go's process leaves its goroutines. Each sink bounds its wait, so `run` ends at most the command's timeout after `close`, once the command that runs is killed.
- The log lines Go hands a `Log` func wait in the notifier, and `take_log` gives them to the runner.

## The desktop sink on Linux

Blood 0.0.20 has no D-Bus client. Its `pkg.sig` names none, `pkg/ui` links `libdbus-1` from C for accessibility alone, and `ui.desktop`'s notifications are a stub on Linux. `dbus.blood` therefore holds a stand-in.

- It makes Go's checks first: a sandbox, `disabled:`, `DBUS_SESSION_BUS_ADDRESS` and the socket in `$XDG_RUNTIME_DIR`. With no bus it fails `no session bus`, as Go's.
- With a bus it fails `connecting to the session bus: looprail's Blood build has no D-Bus client yet`. The notifier logs that line once and goes on with the notify command, Go's order when the bus does not answer.
- `probe` and `send_test` fail the same way, so a caller that reports the server names the reason.
- What Go's sink sends is ported for the client that replaces the stand-in, with tests: `notify_call` builds each `Notify` call, `icon_files` writes the run icons, and `Links` maps a click to the page `browser` opens.

A client calls `Hello`, `AddMatch`, `GetCapabilities`, `GetServerInformation`, `Notify` and `CloseNotification`. The owner chooses one of these:

| Option | What it takes | What it costs |
| ------ | ------------- | ------------- |
| A client of ours over the bus's Unix socket | SASL `AUTH EXTERNAL` with the hex uid, then `BEGIN`; little-endian framing, 8-byte aligned; writing `y u i s o g as a{sv} v` and reading `u`, `as` and `ssss` replies; the signals `ActionInvoked (us)` and `NotificationClosed (uu)` | About 700 lines and their tests, which need a `dbus-daemon` in the dev shell and a fake server that owns the name with `RequestName`. It is protocol code of our own to keep, read from a local peer only |
| `gdbus` or `notify-send` as a child for each call | `gdbus call --session` gives `Notify` with its id, replacing and `CloseNotification`; a `gdbus monitor` child hears the clicks. `notify-send` alone has no close, and replaces and clicks only in recent libnotify | A process for each notification, text replies to parse, and programs that many machines and the static binary lack: without them the sink is off. With `notify-send` alone a click opens nothing and a closed question stays |
| The Go worker process, as jq and Starlark | A Go helper beside `looprail-scriptworker`, holding godbus, that reads calls and writes replies and signals as JSON lines | A Go binary shipped beside the Blood one, which the single static binary loses, and a process for the run. It keeps Go's behaviour exactly, with no protocol code in Blood |

## Where it differs from Go

- A sink is a `SinkSpec` the notifier opens in the sink's task, since a Blood trait does no I/O. The tests' fake is the `Memory` spec, whose calls the `Hub` records as a queue the test drains.
- Go bounds each sink call with a timer and leaves a call that hangs to its goroutine. Blood bounds what a sink waits on: the `Memory` sink's block. A write of the test sink's file is not bounded, and the notify command's send only queues, in both.
- The notify command runs in a process group of its own from `std.sys.spawn_io`, killed once it exits, at its timeout or at the run's end, as Go's is. Its event is written a pipe's worth at a time beside those waits, as Go copies stdin in a goroutine, so a command that never reads a long event is still killed.
- A task cannot start a process through `procgroup`, whose spawn reads `std.sys.Env`, so the command has no guard. When looprail is killed with `SIGKILL`, Go's guard kills the command's group. Blood's command runs to its own end: its stdin ends and a write to its stderr fails, but one that hangs stays. Providing `std.sys.Env.Fixed` with the environment `start` read would let the task use `procgroup`.
- A command that cannot start fails `fork/exec <program>: <reason>`, and a test sink's file that cannot be opened `open <path>: <reason>`, each reason in std's words. A command killed by a signal names it as Go does on Linux for signals 1 to 31, and `signal <n>` beyond. `std.sys.Exit` does not say whether a core was dumped, so Go's ` (core dumped)` is never added.
- `resolve`, `send_test`, `probe` and `Config.test_binary` take whether this is a test binary, which Go's `testing.Testing` tells. The runner opens `Settings.test_sink`'s file whenever it is set, since only a test binary's `resolve` sets it.
- `Settings` writes `detail` and `explicit` when false, where Go leaves them out. Each reads the other's. `std.json` refuses a member that is null and one given twice, which Go reads; neither side writes them.
- An event line that is not UTF-8 is dropped, where Go's decoder reads it with U+FFFD in place of the bad bytes. The runner writes its lines with a JSON encoder, so none reaches the notifier.
- `Supported` is `supported()`, `BusAvailable` is `bus_available`, which answers the failure or None, and `Replaces` is `replaces_id`.

## The files both read

| File | Written by | Read by |
| ---- | ---------- | ------- |
| The test sink's JSON lines, `Record` | The file sink, when `LOOPRAIL_NOTIFY_TEST_SINK` names a file | The tests of a whole run, such as `internal/cli/notify_test.go` |
| The notify command's stdin, `HookEvent` version 1 | The command sink | The person's command, as `site/mds/notifications.md` says |
| `Settings` in the runner's options | The process that starts the runner | The runner |

Each keeps Go's member names and presence rules, but for the two booleans of `Settings`, so a run folder or a runner of one implementation reads the other's. Their bytes are `std.json`'s.

## Code of its own

| Code | Why |
| ---- | --- |
| `quote.blood` | Go's `%q` of a word `parse_list` refuses. A copy of `packfs`'s, with the same tables |
| `trim_space` and `fields` | Go's `unicode.IsSpace`, which `std.text.trim` does not take beyond ASCII, for the lists and the command's stderr |
| `base` and `ext` | Go's `filepath.Base` and `Ext`, for the run's id and the looprail's name |
| `go_duration` | Go's `Duration.String`, for `no answer in 2s` and `no exit in 10s, killed` |
| `signal_name` | Go's names of the signals a command can die of |

## Traps

- A `linear struct` cannot be read from a fork, even one that holds only channels and flags, and neither can a struct that holds a lock. A plain struct of channels, atomics and flags can, so `Notifier` and `Hub` are plain.
- `std.sys.Env` is no shareable service: a fork or a `run_workers` body cannot read the environment. Read it before, as `start` does.
- A `with_timeout` body runs as a worker and can only read what it captures, so a call that changes its sink cannot run inside one.
- `fork` in a loop over a `Vec` is refused. `std.tasks.run_workers(n) { i => ... }` runs one task for each index of a `Vec.new_linear`.
- `std.time.format_rfc3339` writes the fraction of a second, which Go's `time.RFC3339` layout leaves out: cut the timestamp to its second first.
