# Telemetry in Blood

This page covers `blood/internal/telemetry` and `blood/internal/telemetry/telemetrytest`, the ports of `looprail/internal/telemetry` and its fake collector. It lists every rule that keeps telemetry off, what is sent and how, the files on disk, and each difference from Go. [Where Blood differs from Go](blood-differences.md) links here, and [Porting a Go package to Blood](blood-porting.md) covers the rest of the port.

## How a caller runs it

Go keeps one client in a package variable and sends in a goroutine. Blood has neither, so the root holds a `Client`, an options struct, and a `std.sync.Mutex<Sends>` for the whole process.

- `for_process(version)` builds the process's client: the environment, the pid and the built-in collector. Only a root calls it.
- `record` queues one event and never touches the network. `start` and `flush` send before they return, so the root runs them in a fork of its own.
- At exit the root cancels that fork. Cancelling the task that waits on the collector ends the request, as a process that exits drops Go's goroutine.
- `Sends` holds what Go's client mutex guards: whether `start` ran, whether a send runs, and whether a flush came meanwhile. A process runs one send at a time, and a flush during one makes it send once more, as Go's `kick` does.
- `notice(terminal)` returns the notice's text, or `""`, for the caller to write. Nothing in the package writes to a stream, which a test holds by scanning its sources.
- The root provides `looprail.httpclient`'s `Guard` over `http.Client.Reactor`, and not `http.Client.Redirects`: a redirect is an answer that is no 2xx, as Go's `http.ErrUseLastResponse` makes it.

## Every condition under which nothing is sent

They are checked in Go's order in `Client.settings`, and the first that holds turns telemetry off. Each line is in `looprail/internal/telemetry/config.go` unless named.

| Condition | Switch | Go's line |
| --------- | ------ | --------- |
| The version is empty, `dev`, a `-dev` build, or a `-dev` build of a `-dirty` tree | `version` | 91, with `feature.Release` at `feature/feature.go:35` |
| `LOOPRAIL_TELEMETRY` is `off`, `0` or `false`, in any case | `LOOPRAIL_TELEMETRY` | 94, with `feature.EnvOff` at `feature/feature.go:18` |
| `DO_NOT_TRACK` is `1` or `true`, even with `LOOPRAIL_TELEMETRY=on` | `DO_NOT_TRACK` | 97, with `feature.DoNotTrack` at `feature/feature.go:27` |
| `HOME` is unset or empty, or is no folder | `home` | 101 |
| `~/.looprail/config.toml` cannot be used: unreadable, open to other users, in a folder others can write, not parsed, or holding a key or value Go's `userconfig` refuses | `config` | 106 to 108 |
| `config.toml` sets `[telemetry] enabled = false` | `config` | 110 and 111 |
| The older `telemetry/config.json` holds `off` not marked `migrated`, cannot be read, or does not parse | `config` | `userconfig/legacy.go:62` and 65, `userconfig/file.go:212` |
| The collector asked this version to stop: `config.json`'s `disabled_version` is the version | `disabled_version` | 113 and 114 |
| `LOOPRAIL_TELEMETRY_URL` is empty and the binary is a test | `test_binary` | 118 and 119 |

- Go has no CI detection, so neither has Blood: a CI run sends when no switch above holds.
- `record` (`telemetry.go:151`), `start` (173), `flush` (187), the send (`sender.go:18`) and the notice (`notice.go:26`) each check the switches first.
- The config file and the older `telemetry/config.json` are read by `looprail.userconfig`'s `load`, as Go's telemetry reads them through `userconfig.Load`. [The config file in Blood](blood-userconfig.md) says how it reads both, and where it is stricter than Go.
- Where Blood cannot tell, nothing is sent: a config file `userconfig` cannot read keeps telemetry off with `config`.
- `config.json` is read to at most 64 MiB, `userconfig`'s bound on the same file, and `id` to 1 MiB. A larger file, or no regular file, cannot be read. For the switches above that is `config`.
- `config.json` is read as Go's `json.Unmarshal` reads it into a struct: names matched ignoring case, U+017F as `s` and U+212A as `k`, the last member winning. A test holds 27 of Go's answers.
- A `config.json` nested 9,999 deep, which Go reads, is refused by `std.json`, so telemetry is off. A FIFO there hangs Go's `os.ReadFile`, and is `config` in Blood.
- Neither build waits for the first-run notice. Go's record and `Start` never read `notice_shown`, so a command whose stderr is no terminal sends without the notice ever being shown. Case `on` of `switches` holds Blood to this.
- `switches` holds each condition of the table, every spelling Go's `EnvOff` and `DoNotTrack` take, Unicode spaces around them included, and a config file, `config.json` and home of each kind.

## How tests never reach the collector

Go's test binary sends nothing unless `LOOPRAIL_TELEMETRY_URL` names a collector: `testing.Testing()` turns telemetry off, and each `TestMain` sets `LOOPRAIL_TELEMETRY=off`. Blood cannot tell a test binary, so the built-in collector is `Client.builtin`, which is `""` unless `for_process` made the client.

- A `Client` a test builds has no address but its `vars.url`, so with none it is off with `test_binary`, as in Go.
- `no test reaches the built-in collector` fails when a test file of the workspace names `for_process`, the endpoint, the collector's host, or sets `builtin`.
- The same test fails when a file other than `telemetry.blood` names the endpoint or the collector's path, or sets `builtin`, which closes an alias in a helper. Only a root under `cmd/` may call `for_process`.
- A test that names telemetry, or sits beside code that does, provides `http.LiteralLookup`, never `http.DnsLookup`. It resolves no host name, so even past the scan it reaches nothing off this machine.
- A test that reaches telemetry only through another package is not seen by the scan: it must provide no resolver either.
- `the tests send only to this machine` fails when a test file of these packages names an address that is not `127.0.0.1`.
- `Guard` refuses plain HTTP off this machine before a byte is sent, and HTTPS is verified TLS. `telemetrytest.on` points a client at its loopback collector.
- The throwaway Go programs of the parity runs call `Start` once, against a listener of their own on loopback.

## What is sent

The members are exactly Go's. `every kind of event serialises as Go's` holds each kind, with every field set, with strings to clean and with nothing set, to the names and values Go 1.27 queued for the same events.

- Each event's members, then the envelope: `v`, `id`, `at`, `version`, `os`, `arch` and `event`. Strings that are no name the product defines become `invalid`, as Go's `clean` does, and enums that are not valid too.
- `os` is Go's `GOOS` name of the target. Blood names no target processor, so `arch` is uname's machine: `x86_64` is `amd64`, `aarch64` or `arm64` is `arm64`, and any other is `other`.
- Each batch is Umami's form: `type`, then `payload` with `website`, `hostname`, `url`, `name` and `data`, the event flattened as Go flattens it.
- Counts whose keys clean to one name are summed, and the sum wraps as Go's `int` does, so no count stops the command.
- The send has a two-second timeout on each phase and on the whole, as Go's `http.Client.Timeout`. `set send timeout bounds a hang` holds a collector that never answers, one that drips a byte every 50 ms, and a listener that never accepts. Each ends at the timeout with the event queued again.
- Each of those collectors holds out until the test ends, so the send ending at all shows the timeout. No test times an upper bound.
- `a hanging collector never delays the exit` cancels a send whose timeout is an hour. The claim it leaves goes back to the queue once stale on the client's injectable clock, and the next send delivers it exactly once.
- A collector that read a request before the client gave up has it twice once the claim is sent again, as in Go.

## On the wire

Go's request for one batch, captured on loopback on 2026-12-24, and Blood's, from the collector's raw bytes:

| Go 1.27 | Blood |
| ------- | ----- |
| `POST /t/v1 HTTP/1.1` | `POST /t/v1 HTTP/1.1` |
| `Host` | `Host` |
| `User-Agent: looprail/<version>` | `User-Agent: blood`, from `pkg/http` |
| `Content-Length` | `Accept: */*`, from `pkg/http` |
| `Content-Type: application/json` | `Connection: keep-alive` |
| `X-Looprail-Telemetry: <key>` | `Content-Type: application/json` |
| `Accept-Encoding: gzip` | `User-Agent: looprail/<version>` |
| | `X-Looprail-Telemetry: <key>`, then `Content-Length` |

- A collector that reads the first `User-Agent` reads `blood`. The events carry the version, so nothing is lost, and nothing is added but `pkg/http`'s two lines.
- `the request on the wire` holds Blood's head to this, line for line.
- A root provides no `http.Client.Redirects` under telemetry, as Go's `http.ErrUseLastResponse` follows none. `a redirect carries the batch nowhere` answers 307 to a second collector, which gets no connection, and the event stays queued.
- That rule is the root's to keep, as for `systemone` and `update`. A root that provided `Redirects` would post the batch to where a 307 names.

## The files on disk

Both builds read and write `~/.looprail/telemetry` in Go's format, so either drains the other's queue. Blood's own queue fed to Go's `Batch` gave Blood's batch, item for item.

| File | Holds |
| ---- | ----- |
| `queue.jsonl` | One event a line, its keys sorted, at most 2,000 lines and 256 KiB: a new line drops the oldest |
| `queue.<pid>.sending` | A sender's claim; one of this pid, or older than five minutes, goes back to the queue |
| `lock` | An exclusive flock every writer holds, at most 250 ms waited for |
| `config.json` | `off`, `migrated`, `disabled_version` and `notice_shown`, as Go's `json.MarshalIndent` writes them |
| `id` | The install's version 4 UUID and a newline, published by a link |

- A queue or temp file untouched for 30 days is removed, and a queued event older than that is dropped.
- A hostile queue causes nothing but its own discard: `a hostile queue is only discarded` holds a FIFO, a folder, a file over 16 MiB, bytes that are no UTF-8, a line nested 20,000 deep and a link.
- A queue or claim is never read through a link, and a queue that is a link is removed at the next claim, its times untouched. The link of that test names a file of valid events: none is sent, and the file is unchanged.
- `two writers at once corrupt nothing` appends from two tasks, each with its own lock file open: every line is one whole event, and none is written twice.

## The older `telemetry/config.json`

`config.json` is both telemetry's state file and the older place of the switch, as in Go. The two packages share it as Go's do.

| Package | Reads | Writes |
| ------- | ----- | ------ |
| `looprail.userconfig` | `off` and `migrated`, in `load`: an `off` not yet `migrated` beats `telemetry.enabled = true` | In `open`, the move: `telemetry.enabled = false` into the config file, then `off` and `migrated` into `config.json`. In `update` of `telemetry.enabled`, the same two members |
| `looprail.telemetry` | `disabled_version` and `notice_shown`, and `off` and `migrated` only to keep them | `disabled_version` and `notice_shown`, under `userconfig`'s lock, keeping `off` and `migrated` |

- Telemetry never moves the file: it calls `load`, which writes nothing, and never `open`.
- An `off` kept only in the older file holds at each point the move can stop at: before it, once the config file says `false`, and once the file is marked `migrated`. `an older opt-out holds through the move` holds each, a whole move, and a write of telemetry's that keeps `off` and `migrated` in a file over 1 MiB.

## Where Blood differs from Go

- Blood reads a queued line strictly. A line with text after its object, which Go's decoder reads the first of, is dropped, as is an `at` outside the form `2026-01-02T15:04:05Z` with an optional fraction and `+hh:mm` offset, or past 2262. Blood sends less, never more.
- A record appends only to a regular file, never through a link (`O_NOFOLLOW`), where Go appends to what a link names. A queue file over 16 MiB, or no regular file, cannot be read, and the next claim replaces it; Go reads it whole, and a FIFO hangs Go.
- Go reads a queue through a link and sends the valid events of the file it names, and touches that file's times. Blood reads no queue or claim through a link, and removes a queue that is one.
- Go's `queueMu` makes the process's own writers wait for each other. Blood's are excluded by the flock alone, since two open files of one process exclude each other, so one waits at most 250 ms and then drops its event.
- Where two members flatten to one name, Go's map order picks one at random. Blood takes the members in name order and a map's entries as written, the later winning.
- The batch's size cap counts Blood's bytes, which write `<` and `>` as they are, where Go escapes them as `\u003c` and `\u003e`. Each body stays under 256 KiB; the line a batch splits at can differ.
- The fake collector's `Reset` ends the connection without an answer, where Go's resets it with `SO_LINGER` 0, which `std.sys.Net` cannot set. Both fail the send.
- Go's `WaitForTest`, `ResetForTest`, `SetSendTimeoutForTest` and `SetTerminalForTest` have no counterpart: a test builds the `Client` it wants, and the notice takes whether its stream is a terminal.
- `LR_TEST_TELEMETRY_SEND_TIMEOUT` carries whole milliseconds, such as `500ms`, which `env_of` writes and `apply_env` reads. Go's carries any Go duration, but only a Blood test sets it for a Blood binary.

## The code of its own it keeps

- `go_fields`: Go's `json.Unmarshal` of a struct's names, for `config.json` and the collector's `disable`, since `std.json`'s typed decoder matches names exactly.
- `parse_at`: the strict subset of Go's RFC 3339 that decides which lines are sent, with `std.time.parse_rfc3339` for the instant.
- Both readers decide what is sent or kept off, so they are looprail's own logic. `std.json`'s typed decoder matches names exactly, which would send where Go's folded match is off.
- `telemetrytest`'s raw-socket collector, since `pkg/http`'s server counts no connections, writes no bytes that are not HTTP, and cannot drip an answer.
- `parse_duration`, a copy of Go's `time.ParseDuration`, is gone: `std.num.parse_u64` reads the timeout's milliseconds.

## Traps

- Blood names no target processor: std has `std.os.target()` for the system alone. Read uname's machine through `std.os.UnameSys`, which a caller `needs` and a root provides: a `provide` of it inside a plain function is refused.
- `std.sys.FsSys`, which holds `getpid` and `link`, is not in `std.sys.Host`: a test provides it beside.
- `pkg/http`'s client sends `Connection: keep-alive` and its own `User-Agent: blood` before the caller's headers, and keeps a header set with `with_header` after them.
- A test that scans the workspace's test files for a name must not hold that name itself, even in a comment: build it from parts.
- A test of telemetry provides `http.LiteralLookup` as its `http.HostLookup`: `http.DnsLookup` there fails the scan.

## How parity was checked

On 2026-12-24 a throwaway Go program outside the checkout wrote 1,815 cases with Go's answers: 400 random queues, 400 strings to clean, 990 pairs of `config.json` and `config.toml` with two modes, and 25 durations. A temporary Blood test read them.

- 1,746 gave Go's answer. 69 were stricter: 33 queues where Blood dropped a line with text after its object, and 36 config files the stand-in for `userconfig` refused, which were off in Blood.
- None sent more than Go, or anything Go does not: a first run found Go's last value of a repeated name inside a map, which `flatten` now keeps.

The review on 2026-12-24 ran its own throwaway Go program, with its own generator and seeds 7 and 1234.

- 18,000 homes of random settings: versions, both variables in Unicode spaces, homes of each kind, and mutated `config.toml` and `config.json` of each file type and mode. None sent in Blood where Go did not. 210 were off in Blood and on in Go, from the stand-in for `userconfig` and the depth limit above.
- 3,000 random events with paths, user and host names, credentials in URLs, control characters and long strings. Blood's lines and bodies equal Go's, and Go's `Batch` of Blood's lines equals its own. The only differences are two members that flatten to one name, which Go picks at random.
- It found that a count could overflow and stop the command, and that a queue link sent the events of the file it named. Both are fixed, with a test each.

## After the merge with `looprail.userconfig`

The port first read the config file through a stand-in that refused every table and key but `[telemetry] enabled`. On 2026-12-24 it was swapped for `looprail.userconfig`'s `load`, `update` and `lock`, and the review's switches differential ran again on its 18,000 homes, seeds 7 and 1234.

- The first run found 26 homes that sent in Blood where Go did not: a `config.json` of `{"off":true,"off":null}`, which `userconfig` read as on. Go's `json.Unmarshal` leaves a field as it was on a `null`, and fails on any member of the wrong kind, even one a later member replaces. `userconfig` now does both, and `an older telemetry file is decoded as Go decodes it` holds 13 of Go's answers.
- The second run: 17,856 gave Go's answer, and none sends in Blood where Go does not. 140 are off in Blood and on in Go, each where `userconfig` is stricter than Go.
- Those 140 are 54 `config.json` nested deeper than `std.json` reads, 31 config files that start with a byte order mark, 31 `config.json` that are no UTF-8, and 25 config files that set `telemetry.enabled` with a dotted key, then open `[telemetry]` again. One home has both of the last two.
- 4 more are off in both, with `config` in Blood and `disabled_version` in Go: a config file of those kinds beside a `config.json` that names the version.
