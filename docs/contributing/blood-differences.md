# Where Blood differs from Go

This page lists what the Blood packages under `blood/` do differently from the Go packages they port. [Porting a Go package to Blood](blood-porting.md) says how to port one, and each area's own page holds its detail.

- On 2026-12-23 the owner chose Blood's deterministic level-9 gzip for `packfs`. Go packs the two files of `blood/internal/packfs/testdata/go.pack` in 325 bytes, and Blood in 323. Both packs unpack to the same records. Compare compressed bytes only between runs of the same implementation.
- `packfs` reads a broken pack as Go does, with Go's error texts. Cut at a few points, Go's decoder hands over a few more or fewer bytes than Blood's, and the two name a different record: 7 of the 8,013 cuts of an 8 KB pack. A name that is not UTF-8 is written with U+FFFD in `packfs: <name>: unexpected EOF`, and a record longer than the pack fails where Go panics.
- `packfs.FS` reads one at a time, behind a `std.sync.Mutex`: Blood has no `sync.OnceValues`.
- `spec/rules` keeps its rules in a `Registry` value, since Blood has no package variable, and `new` fails with the text Go panics with. A `%d` of an error reads `%!d(error=<text>)`, where Go names the error's type.
- `httpx.no_redirects` returns `Redirect.UseLastResponse`. The `systemone` client passes it to the transport with every POST.
- `browser` names a signal as Go does on Linux, and leaves out Go's ` (core dumped)`.
- `spec/tmpl` takes a `Value`, the kinds TOML and JSON decoding give, where Go takes any value. A Go type outside them, such as a named string type or a `[]string`, is no single value and equals nothing in Go: a Blood caller converts it to a `Value` first.
- `spec/tmpl`'s `Expr` is a flat list of `Node`s, and its parser and `eval` walk it with stacks of their own. A `Value` nested about 100,000 deep still overflows the stack, since Blood clones and drops a recursive enum by recursion: 10,000, the depth Go's JSON decoder reads, fits.
- Overflow traps in Blood, so a sum of token counts, `protocol/events`' `Tokens.add` and `agent/harness`' `Usage.add`, stays at the largest `i64` where Go's wraps. A time from a file or a server saturates as Go's `time.Sub` does: a date before 1678 is old, and an SSE `retry:` past 30 seconds waits 30 seconds.
- `nixshell.Error.MissingNix` keeps the text of the lookup's error, where Go wraps the error for `errors.Is`. Its test of a relative folder names it by its path from the tests' folder: Blood 0.0.20 has no chdir.
- `lrp` decodes its pack on every call that reads the embedded set: Blood has no package variable to keep it in. `load` takes a `packfs.FS`, and fails with no set, where Go's `Load` takes any `fs.FS` and returns the set it read beside its error.
- `lrp` reads a file that is not UTF-8 with U+FFFD in place of each part that is not, where Go keeps the bytes, and an error quotes such a value with U+FFFD where Go writes `\xHH`. Every embedded file is UTF-8, as a test holds them, so no reader sees it. Go's `Proposal.Type` is `Proposal.kind`, since `type` is a word of Blood.
- `tsbuild.fresh` finds the module only from the folder the test runs in, so run outside the checkout it checks nothing. Go's also finds it from the path its source was compiled at, so its test still fails on stale scripts from a folder outside the checkout. Blood's test holds `fresh_in` to checking nothing there instead.
- `stamp` writes the same `ts_gen.go` as Go, and a `scripts.pack` of the same records in other bytes. It takes its folder from `std.sys.cwd`, the real path, where Go's `os.Getwd` keeps `$PWD` when it names the same folder.
- `internal/front/tui` is a rewrite on Blood's `tui`, by the owner's decision of 2026-12-24, not a port of bubbletea and lipgloss. It keeps what a person can do and see, not Go's bytes: [The terminal UI on pkg/tui](blood-tui.md) lists each difference, and [The Markdown walker](blood-tui-markdown.md) those of its Markdown.
- `scriptworker` gives every text of the worker as a `str`, each part that is no UTF-8 as U+FFFD, such as a printed line cut inside a character, where Go keeps the bytes. Its ops never start the worker, as Blood refuses a fork that starts a process through `procgroup`: they fail `Stopped`, and the task that forks them calls `start`. The spec loader's check is the `Check` service, as Blood's traits are pure.
- `scriptworker`'s calls can fail on their own, where Go's cannot: a worker that dies fails every call in flight `Died`, and each later one `Stopped` until `start`. A call not answered within the grace after its cancel or deadline kills the worker, failing every call in flight `Hung`, where Go waits. `check` gives such a failure as the one problem, after `start_ns` and the grace at most.
- A looprail reads as Blood's `toml` and `std.json` read it, by the owner's decision of 2026-12-24, and no code imitates BurntSushi/toml. [Blood's TOML and JSON beside Go's](blood-toml.md) lists every document and value that reads otherwise, for the LRP that must come before the cutover.
- `internal/spec/catalog` lists the same looprails in the same order, with the same names, clashes and logins. A FIFO in a scope fails to load where Go waits on it, and a file whose name is not UTF-8 is not listed. [The catalog in Blood](blood-catalog.md) lists each difference, and how parity was proven.
- `internal/spec/migrate` makes Go's edits for every migration of every file both read, and finds each key's place through the vendored `toml`'s lossless tree. It refuses a TOML file with a byte order mark and an edit that would extend an inline table, which Go writes, so it names an agent inside an inline `agents`. Blood's libraries write each value. [looprail migrate in Blood](blood-migrate.md) lists each difference, and how parity was proven.
- `internal/spec` owns its parts where Go's File points at them, holds the file's values as `toml.Value`, and matches keys exactly. [Where Blood's spec differs from Go's](blood-spec-differences.md) lists each difference, and [Blood's spec beside Go's](blood-spec.md) describes the package.
- `internal/front/ui` takes Blood's libraries for widths, escapes, colour depth and styles, where Go's lipgloss, termenv and uniseg differ. [Blood's terminal output beside Go's](blood-ui.md) lists each difference, and what stays ours.
- A package's embedded files are generated Blood consts and packs, not `go:embed`, as [Embedded files](blood-embed.md) says. A pack is base64 text decoded on each call, and a package that packs a folder, or holds files to theirs in a test, uses `packfs` where Go's imports only `embed`. Every const and pack record equals Go's, checked against the files, `lrp`'s `docs.pack` and both `scripts.pack` files on 2026-12-24. `render`'s `assets/*.*` is its three files by name, and a test fails when the glob matches another.
- `internal/agent/harness` reads the harness within its calls, takes Go's func fields as a pure `Hooks` trait and Go's context as a `Ctx`. `acptest`'s fake is a binary its tests build. [Blood's harness beside Go's](blood-harness.md) lists each difference.
- `internal/agent/harness` reads the harness within its calls. A turn is `begin_prompt`, then `next`, which hands each event Go's hooks hear for the caller to act on. Go's context is a `Ctx`, and `acptest`'s fake is a binary its tests build. [Blood's harness beside Go's](blood-harness.md) lists each difference.
- `gittest.isolate` sets one command's environment, the one it would have had less git's locating variables. Go's `Isolate` unsets them in the test process until the test ends, and Blood cannot change its own environment.
- `ptytest.open` fails with `Failed.skip` set where Go's `Open` skips the test, and its `Terminal` is closed by the test, not at cleanup. A test passes on such a failure when `ptytest.skipped` says so, which it never does with `CI` set. `read_until` reads a descriptor that it is given the name of, and turns each byte that starts no character into U+FFFD.
- A failure of `ptytest` quotes what was read as `std.text.push_quoted` does, not as Go's `%q`, and names an errno in the C library's words, such as `Input/output error`.
- `install/pi` holds the extension in `embed_gen.blood`, which `looprail-dev gen` writes, as `docs/contributing/blood-embed.md` says. `embedded_names` and `embedded` stand for Go's `fs.FS`, and `files` gives each file with its text.
- `install/pi`'s test of a large log's tail holds `logTail` to reading one `LOG_READ`, where Go's times it. Its test of the log time compares it with the newest file's time, where Go's compares it with the clock.
- `internal/run/operator` writes the operator folder in Go's layout and formats, and the two ports read each other's folders. It holds a `Hide` where Go holds a hide function, and Go's context is a `Call`. [The operator folder in Blood](blood-operator.md) lists each difference.
- `internal/run/logs` writes and reads Go's files, and its Writers take their Log, its hide is a value and its timed flush waits for `tick` or the next piece. [The run folder's logs in Blood](blood-logs.md) lists each difference and how parity was checked.
- `internal/run/rundir` writes and reads Go's run folder, its questions, checkpoint, sessions and replies too. A `Record` is a linear value, a claim is passed to `open_claimed`, the events and replies readers poll, and paths are stricter than Go's. [The run folder in Blood](blood-rundir.md) lists each difference, the engine types it holds until EN3 and EN4 land, and how parity was checked.
- `internal/run/rundir` writes and reads Go's run folder, and its first batch is ported. A `Record` is a linear value, a claim is passed to `open_claimed`, the events reader polls, and paths are stricter than Go's. [The run folder in Blood](blood-rundir.md) lists each difference, the batch still to come and how parity was checked.
- `internal/run/kinds` gives a unit's kind `std.sys.Env` through `UnitEnv`, a layer over looprail's environment as `Options` holds it, as a unit's task cannot reach `getenv`. A live line, an output record and a step's error read U+FFFD for bytes that start no character. [The shell kinds in Blood](blood-kinds-shell.md) lists each difference, and [The kinds of step in Blood](blood-kinds.md) plans the package.
- `procgroup` starts a child with the signal dispositions Go's child gets: a signal looprail inherited as ignored, but for `SIGHUP`, `SIGINT` and the job control signals, is at its default.
- `redact.exact` hides each secret in the forms Go's `Exact` does, so text a Go binary wrote is hidden as Go hides it. It also hides std.json's form, which writes `<`, `>`, `&`, U+2028 and U+2029 as they are where Go escapes them, and each JSON form escaped once more, as JSON text held in a JSON string has it.
- So `exact` hides more than Go, and its longest text can be longer. On 20,000 cases generated in Go on 2026-12-24, Go's `Exact` and `exact` gave the same text but in 2, where `exact` hid std.json's form of a secret too.
- `redact.looks` hides what Go's `Looks` does in the same text. A value of fewer than 8 bytes as written stays, so std.json's `"token=a&b&c&d"` shows. Go's encoder writes it as `"token=a&b&c&d"`, long enough to hide.
- `lrinfo` builds the spec's pages on each call, or once into a `Spec`, and its `MD` is `looprail.mdx`, which draws no link a browser opens on another host and no `javascript:` a link closure returns. Its `outline` matches keys exactly, as the loader does, and its JSON is `std.json`'s. [Blood's lrinfo beside Go's](blood-lrinfo.md) lists each difference, and how parity was checked.
- `internal/front/render` writes its pages on `http.HtmlBuf`, not `html/template`. A browser reads its pages as Go's; Go's `#ZgotmplZ` for a refused address is no `href`. [The pages in Blood](blood-render.md) lists each difference, how parity was checked and the browser tests left to decide.
- `internal/front/icons`' `svg` gives the generated const as an `Option<str>`, where Go's `SVG` gives the file's bytes or nil.
- `internal/front/confirm`'s `Draft` holds a copy of the confirm event, where Go's points at it. A field with no entry in `Text` reads as Go's zero value, and a reset or a set adds the entry, as Go's map assignment does.
- `internal/docgen/specdoc` builds its model from `internal/spec`'s field table, where Go reflects over the spec's structs, and writes the same JSON Schema bytes and the same pages as Go. Its pages run their templates' actions in Blood code, with no template engine, and show the Blood loader's error for three examples. [Blood's specdoc beside Go's](blood-specdoc.md) lists each difference, and how parity was proven.
- `confirm.value_text` writes an array or an object as `std.json` does: its members in the order the event holds them, where Go sorts them, and HTML characters as they are. An error that quotes such a text quotes Blood's.
- That text differs from Go's only in its bytes, so a person's unedited text reads back as the same value. It reaches the run as a string only when the event's value breaks its own schema or holds a null, which no run sends.
- A reply's input values are `std.json`'s: an object's members come sorted, as `spec/schema`'s check gives them, and a float is written as `std.json` writes one. Each is held to Go's by value and by whole number or float, as the run reads them.
- An input whose `pattern` Blood's regex refuses, such as `^\Q.\E$`, fails the confirmation with `its schema cannot be checked:` and the load problem, which quotes the pattern. Go reads the pattern and checks the text. An empty field still takes its default, as Go's does.
- An input whose value holds a number past a float's range, such as `1e999`, fails the confirmation with `holds a number too large to send`. Go's check takes it, and its reply then fails to encode, where `std.json` would write null.
- `internal/front/design` walks the looprails a file runs with a stack, and its events are Go's bytes. A default or a schema holding NaN or an infinity is left out of the event, where Go's encoder fails the whole event. [The design event in Blood](blood-design.md) lists each difference and how parity was checked.
- `internal/front/attach` gives a `Follower` that the front end pulls, where Go's `Attach` hands events to a `Front` until the run ends. It polls every 50 ms where Go wakes on inotify, and a context is a scope's cancel or a deadline. A link, a FIFO or a folder at `replies.jsonl` is refused, where Go follows a link and waits on a FIFO. `internal/front/follow` carries the command's name where Go takes a `Wrap`. [Following a run in Blood](blood-attach.md) lists each difference and how parity was checked.
- `internal/notify` runs in a task its caller gives it, opens its sinks from a `SinkSpec`, and has a stand-in for the D-Bus sink, as Blood has no D-Bus client. [The notifier in Blood](blood-notify.md) lists each difference and the options for the desktop sink.
- Markdown is read by Blood's `md`, and `internal/mdx` renders its events as `lrinfo.MD` does, with `anchor.slug`'s heading ids. [Blood's Markdown beside Go's](blood-markdown.md) lists what a reader sees otherwise, and the code that stays ours.
- `internal/front/content` and `internal/front/live` read what either build wrote. A link in the run folder, a FIFO and a device are refused, where Go follows a link out and waits on a FIFO. A follow runs on the task that made it, an error is a value with a kind, and `start_state` hands over JSON text. [A run's content and live lines in Blood](blood-content.md) lists each difference and how parity was checked.
- `internal/front/gen` checks a report with Go's texts in Go's order, and reads JSON as Go's decoder does. It writes a report and an outline with `std.json`, Go's members in Go's order. It takes each step's log as a map, and resolves references against a snapshot each call takes. [The Gen view's report in Blood](blood-gen.md) lists each difference.
- `internal/front/model` is a plain value that `apply` changes and every query reads, with no lock and no stored closure. Its lookups lend views that end at the next event, and it keeps each time as its event's text. [The run's model in Blood](blood-model.md) says what each front end does instead of each Go mechanism, and lists each difference.
- `internal/front/progress` and `internal/front/term` draw Go's numbers and text from the same model, but for `std.json`'s spelling of a value and the padding of a table cell that holds an escape sequence, a keycap or another sequence `ui.width` measures otherwise. A `Tree` names its parts by index, and a `Snapshot` holds views. [The progress view and the terminal text in Blood](blood-progress.md) lists each difference, and what Go leaves raw on a terminal.
- MCP is `internal/agent/mcp`, on the JSON-RPC connection `internal/agent/rpc` that ACP shares, in place of go-sdk. A session is a loop its caller runs. [The MCP layer in Blood](blood-mcp.md) lists what it covers of go-sdk and each difference.
- MCP is `internal/agent/mcp`, on the JSON-RPC connection `internal/agent/rpc` that ACP shares, in place of go-sdk. A session is a loop its caller runs, and streamable HTTP is a pump in a task of the caller's. [The MCP layer in Blood](blood-mcp.md) lists what it covers of go-sdk and each difference.
- `internal/telemetry` keeps Go's switches, members and files, and fails closed where it cannot tell. It reads a queue more strictly than Go and never through a link, and sends `pkg/http`'s `User-Agent: blood` before its own. It reads the config file through `userconfig`, as Go's does. [Telemetry in Blood](blood-telemetry.md) lists each difference.

### Signing in to MCP servers

[Signing in to MCP servers in Blood](blood-mcpauth.md) lists each check go-sdk makes that `mcpauth` ports, and the code that is ours. What differs:

- The `Asker` is a service whose answers the sign-in polls, the `Context` a service that says when to stop, and a `Session` a value its caller passes as `mut`. Go takes callbacks, a `context.Context` and a session its steps share.
- A step asks `Session.token` and calls `Session.refused`, where Go hands go-sdk's transport an `OAuthHandler`. A form's id holds a random number, where Go counts the forms of a process.
- The listener binds a loopback IPv4 address alone, takes `GET` on its one path, and is bound only while a link is out. Go listens wherever the redirect address names, takes any method, and holds the address from before the first look.
- Every request goes through `Guard`, which `mcpauth` provides itself. An address with userinfo, of another scheme or of none, or one pkg/http's reader refuses, such as a port past 65535, fails go-sdk's address check here, where go-sdk takes it. None passes here that fails in Go.
- A JSON answer of a server must be one whole document of at most 1 MiB and 128 levels, its members matched by case. A body that may hold a new client secret is left out of a failure, where Go adds it.
- A path with an escaped slash is kept as written in a metadata address, where Go decodes it. Scopes are asked in the order the file and the server name them, where go-sdk's union of them comes in a random order.
- A failure names a token endpoint's status with pkg/http's reason phrase, where Go names the server's. The grant file keeps Go's format: Blood writes an expiry in UTC, and `&`, `<` and `>` unescaped.

### Signing in to agent harnesses

[Signing in to agent harnesses in Blood](blood-harnessauth.md) says how `harnessauth` was checked against Go. What differs:

- The `Asker` is `mcpauth`'s polled service, Go's context the harness's `Ctx`, and a `Session` a value its caller passes as `mut`. Go's `With` is `with_file`, under the Asker the caller provides.
- `check` checks the harnesses one after another, where Go checks them at once, as a fork cannot start a harness. A run of hanging harnesses waits a minute for each.
- An agent method's stderr goes to a file beside the browser shim, read to its first MiB, where Go keeps its first MiB in memory. A fork cuts the file back to that MiB every 5 ms while the harness runs.
- A pasted address, an intake or a redirect is read by pkg/http's parser. One with a space, userinfo, a port out of range, `<`, `>` or a byte past ASCII is refused, where Go's `url.Parse` takes it. None passes here that fails in Go. pkg/http writes a host in lower case, so the host is also read as written: an intake at `LOCALHOST` is refused, as is a paste whose host is spelled other than the redirect's, as in Go.
- `to_redirect` refuses a redirect off this machine itself, where Go trusts its caller. The shim quotes a `'` in the temp folder's name, where Go's script breaks on one.
- `logout` gives whether the harness offered logout and its failure as a pair, and `Store.opened` the state and its failure. A form's id holds a random number, where Go counts the forms of a process.
- `harness.Spec.new` was added to `internal/agent/harness`, since a `priv` field keeps any other package from writing a `Spec` literal.

### The temp folders and the update check

[The temp folders and the update check in Blood](blood-run-files.md) says which files each leaves, how both builds read them, and what code is ours. What differs:

- `tmpdirs`' `Set.none()` stands for Go's nil `*Set`, and `open` takes it as a top run's parent. A folder's eviction holds a `flock` on the folder, where Go holds a `sync.Mutex`, so it also keeps out another process. Go's test swaps `measure`, and Blood's passes a watch to `check_watched`.
- `tmpdirs` opens a folder and each path inside it without following any symlink, where Go's `os.OpenRoot` follows a link in the folder's place and `os.Root` one that stays inside. Neither walk lists a file through a link, so the two differ only when a step swaps a folder for a link while eviction runs: Blood leaves that folder's files to the next check.
- `tmpdirs` makes a folder writable through `fchmod` of the opened folder, as `std.os` binds no `chmod` by path. A folder it cannot read, such as one of mode `0300`, keeps its mode, and its files stay, where Go reaches them.
- `tmpdirs` and `userconfig` compare an owner with the effective user, where Go compares the real one. They differ only in a set-uid program.
- A removal that fails names the run's folder, where Go names the entry that failed. Each errno reads as the C library's text with a lower case start.
- `tmpdirs`' test of a killed run lets go of its lock's descriptor, as the kernel does for a dead process. Go runs its own test binary as the run and kills it, and Blood cannot tell a test binary from looprail.
- `update` keeps no package variable. The caller holds a `Client`, whose fields stand for Go's `SetVersion`, its test hooks and the variables `vars()` reads once. `start` returns a `Pending` for the caller to run in a fork, and `notice` returns the line to write.
- `update`'s `Client.latest_url` is the address Go uses outside tests. A test sets it to `""`, which turns the background check off as Go's test binary does.
- `update` drops Go's in-process `checking` guard. `start` writes the asking entry before it returns, which holds off every other start for a minute.
- `update` asks through `pkg/http`, which reads no proxy variable and dials IPv4 alone, where Go's transport honours `HTTPS_PROXY`. `pkg/http` sends `User-Agent: blood` before `looprail-update-check`.
- A failed request reads `Get "<url>": ` and `pkg/http`'s cause. A Location in an error is quoted by `std.text.push_quoted`, not Go's `%q`.
- `update` reads a time with `std.time`, which takes a lower case `t` or `z` and refuses a one-digit hour, a `+24:00` offset and a year outside 1678 to 2261, each the other way from Go. Of 1,000 generated times, 12 differ, all of those kinds. Neither build writes any of them.
- A `latest.json` member must match its name's case, and `"ok": null` empties the entry, where Go folds case and leaves `ok` false.
- `update` reads the config file's `update.check` through `userconfig`, as Go's does.
- `update` reads `latest.json` and `notice` only as a regular file it opened, of at most 1 MiB each. A FIFO in a file's place cannot hang a command, where Go's `os.ReadFile` of the cache waits on one.

### The config file

[The config file in Blood](blood-userconfig.md) says how `userconfig` reads and writes it, and how it was checked against Go.

- A config file that starts with a UTF-8 byte order mark is refused, in plain words, where Go reads it. So is one that sets a key with a dotted key, such as `update.check`, then opens its table again with `[update]`. Both are Blood's `toml`, as [Blood's TOML and JSON beside Go's](blood-toml.md) lists.
- A TOML syntax error gives Blood's `toml` message, line and column, not BurntSushi's.
- `userconfig` keeps the keys in a `Schema` value, takes the environment as a map, and takes a list of `Change` where Go's `Update` takes a func. `Schema.feature` fails where Go's `Feature` panics in a test binary.
- `load` fails with the error alone, where Go also gives the `File`. The error names the file.
- The config file is read to at most 16 MiB. A larger one counts as unreadable, which keeps telemetry, the update check and notifications off, where Go reads it whole.
- An older telemetry or notify file is read only when it is a regular file, of at most 64 MiB, and so is telemetry's file before `telemetry.enabled` is mirrored into it. Go reads any size, and waits on a FIFO in telemetry's place.
- An older file that is not UTF-8 counts as unreadable, which keeps its setting off, where Go reads each bad byte as U+FFFD.
- A string `config set` writes into the config file escapes a backspace and a form feed as `\b` and `\f`, as the vendored `toml` writes them, where Go writes `\u0008` and `\u000C`.
- `telemetry/config.json` is written by `std.json`. A number or an escape in a member looprail keeps may be spelt otherwise than Go's `json.MarshalIndent` spells it.
- An error that a system call gave reads as the C library's text, in lower case at its start, after Go's operation and path, such as `open <path>: permission denied`.
- `Key` and `Setting` carry no JSON form: the CLI that prints them is not ported yet.
- Go's tests time `start` against a server that never answers, and keep the first run's request waiting. Blood's `start` sends nothing, so its tests assert what it recorded, and leave the first request unsent, as a process that exits leaves it.
- Of 2,000 generated sizes, 2,000 versions and 1,500 Locations, `parse_size`, `release` and `latest_of` give Go's answer for each.

### The install

[The install in Blood](blood-install.md) says how each config is written, what code is ours and how parity was checked. What differs:

- goose's `config.yaml` is held until the owner chooses how to edit YAML. A global install reports it failed with `GOOSE_NOT_PORTED` and leaves it as it was, and `check` finds it outdated or missing.
- A Codex, Grok or `tombi.toml` file is read by the vendored `toml`, with its byte order mark cut for the reader alone. One whose inline table a dotted key extends, which Go reads and Codex refuses, is reported failed and left as it was, where Go edits it.
- A file install reads that is a FIFO, a device or a socket, or over 256 MiB, is refused and left as it is, where Go's read waits or reads without end.
- A skill or extension file the manifest lists is deleted only at a clean absolute path whose folder is reached through no link, where Go deletes one at any path, as [What install deletes](blood-install.md#what-install-deletes) says.
- A JSON file that is not UTF-8 is still edited, but a looprail folder's file whose name is not UTF-8 is never deleted: `std.sys.Fs.list` leaves it out.
- A refusal's text after `it is not valid JSON:` or `it is not valid TOML:` is the reader's own: JSON's names a byte offset, and TOML's a line and column.
- `tombi.toml`'s `schemas`, `path` and `include`, and the manifest's members, are matched in their case, where Go's decoders fold it.
- A date or time in a Codex entry's `command` or `args` is hashed as its text, where Go hashes the `time.Time` it decodes. Neither is an entry install writes.
- Go's `Getenv` func is `Options.env`, and its `Harnesses` variable the function `harnesses()`. A relative `CODEX_HOME` is made absolute from the working folder with its links followed, where Go's `filepath.Abs` keeps them.
- `Report.json`, the manifest, `config.json` and `notice.json` are written by `std.json`, so `<`, `>` and `&` stay as they are, where Go escapes them. Each build reads the other's files, which 200 cases checked both ways. `Report.text` returns the text Go's `WriteText` writes.

### System One

- `systemone.Transport` supplies a single POST, and `HttpClient` sends it through `looprail.httpclient`, Blood's `pkg/http` client with its unaudited TLS, which the owner chose on 2026-12-24. Plain HTTP goes to this machine alone. [HTTP in Blood](blood-http.md) lists what that client lacks beside Go's, such as proxies and IPv6.
- A network failure reads `Post "<url>": ` and `pkg/http`'s cause, such as `connect: …`, where Go's names the dial, as in `dial tcp 127.0.0.1:1: connect: connection refused`.
- The six live tests make no live call. They ask Go's questions of the fake on each preset's path and in its format, and check Go's answers, so they prove nothing of a provider, its key or its endpoint. With `LOOPRAIL_HARNESS_TESTS=1`, which asks for live calls, they fail.
- `systemonetest.with_server` lends the server and client to a callback, which runs in a fork while `pkg/http` serves on the test's task. A held call is a pulled response that waits for its release, and the server looks again every 5 ms. Go's `httptest.Server` serves each connection in its own goroutine and closes at test cleanup.
- The fake reads a body of up to 64 MiB and records its first 32 MiB, as Go's `MaxBytesReader` does. A bigger body gets `pkg/http`'s own 413, and no call is recorded.
- `decide_with_wait` takes the wait at the call because Blood cannot store a closure. A task token supplies cancellation, and `Failure.Cancelled` stands for Go's wrapped `context.Canceled`. A deadline set with `with_timeout` reads `context canceled`, where Go's reads `context deadline exceeded`. A network cause keeps its scrubbed text, without Go's error identity.
- A message hides the key again after the bytes that start no character are dropped. Go hides it only before, so a key split by such a byte shows in Go's message and not in Blood's.
- Go reads the questions of a request in a random order, so with several invalid answers it names any one of them. Blood names the first in the order the request's questions were added.
- An endpoint that Go's `url.Parse` refuses for something other than a control character fails in `HttpClient` as a network error. Go's fails before the call, as an error of no `Kind`. The endpoints come from the presets, which parse.
- `Answer.legend` holds each value as the JSON Go writes of it, where Go holds the decoded value.
- `askhuman` checks form patterns through `spec/schema`, with the [regular expression differences](#regular-expressions) below. Its paths and upload names must be UTF-8. Blood's `Denied` reports “permission denied” even for a file operation Go reports as “operation not permitted”.
- `askhuman` reads the host's Unix MIME tables on each lookup. Go loads them once and can register more types at run time. In place of the mailcap file in Nix Go's store, `types.blood` holds Go 1.27's lookups with mailcap 2.1.54, which it reads even on a host without that store path. On this repo's Nix shell all 4,153 extensions tried give Go's type. Refresh the table when Go or mailcap changes.
- `askhuman.decode_request`, `encode_request` and their kin give Go's `encoding/json` results and error texts. The `std.Json` codec, for a record inside another, reads the same way but fails with a `std.json.Bad`, and writes `null` where Go's `json.Marshal` fails.
- Go's `ParseForm` panics when a property repeats and the first copy's object item lists other column names than the last. `askhuman` lists those columns by name instead.

### The --std protocol's events

`internal/protocol/events` uses Blood's `std.json` with `@derive(std.Json)`, by the owner's decision of 2026-12-24. Its lines keep Go's member names, nesting, value kinds and presence rules, and decode then encode each golden example and each line of the bench fixture to the same JSON value. What differs:

- A map's members come in the order the map holds them, where Go sorts them. A struct's come in Go's order.
- A float64 field writes a whole number with `.0`, as `3.0`. HTML characters, U+2028 and U+2029 are written as they are, where Go escapes them as `\u003c` and the like.
- A Go `omitempty` integer or boolean is an `Option`: `omit_empty` refuses a plain one. A producer writes `.None` for Go's zero, since `.Some(0)` and `.Some(false)` are written. A line read with such a member at 0 or false writes it back, where Go drops it.
- A slice or map Go always writes is an `Option`, so `.None` writes Go's `null` and `.Some([])` writes `[]`. So is the value of a run event's `inputs`, which Go writes as `null` for a run with no values.
- A time is its RFC 3339 text, unchecked and written back as read, where Go refuses one it cannot parse and writes `.000000000Z` as `Z`. Go's zero time is `ZERO_TIME`.
- A decode refuses `null` for a string, number, boolean, list or map field that is no `Option`, which Go leaves as it was. It refuses a repeated member and matches names by case, where Go keeps the last and folds case. Its errors are std.json's. No client of the repo sends such a reply. Only `optools`' progress test writes one such event, a design with `"limits":null`, which Go never writes.
- A line nests at most 128 levels, its own object counted, where Go reads 10,000. A deeper one fails as not a JSON object.
- A new line's type is a new `LineValue` variant and a branch of `decode_like` and `type_schema_of`: Blood has no reflection to decode a type an entry holds.
- `table` builds the table on each call, since Blood has no package variable or init. Each line's type derives `TypeSchema` at compile time, where Go reflects it: [The --std protocol's schema](blood-protocol.md) says how, and what differs.
- [The --std protocol's schema in Blood](blood-protocol.md) says how the JSON Schema and `protocol` are derived, and where they differ.
- `new_scanner` reads a line of exactly `MAX_LINE_BYTES`, where Go's `bufio.Scanner` takes at most one byte less, and two less before `\r\n`.
- `internal/structure` asks `blood` about the workspace, where Go's reads Go's syntax and types: it groups copies by `blood show`'s hash, and works a constant's value out from its source. [The Blood structure gates](blood-structure-gates.md#where-the-gates-differ-from-gos) lists each difference.
- `internal/run/engine` holds its shared state behind locks its constructors return, takes a closure where Go keeps one, and reads and writes Go's signal, usage, wait and start-state files. It refuses a kind slot's lock file that is a symbolic link, which Go follows. [The run engine in Blood](blood-engine.md) maps each type and lists each difference. A kind of step is a branch of the `Kinds` service, a unit's hooks leave notes the run takes in order, and the pool holds a session's id: [The kind seam and the session pool in Blood](blood-engine-kinds.md) lists what differs.

### Regular expressions

LRP-0031 makes `pattern` and the names of `patternProperties` RE2, which Go's `regexp` reads. `internal/spec/schema` reads them with the vendored `regex` instead, by the owner's decision of 2026-12-23, so a pattern can load, match and fail otherwise than in Go. The LRP that specifies this change must come before the cutover.

- `regex.Matcher.compile` reads each pattern with `CompileOptions { budget: .Runtime }`: Unicode mode, ASCII POSIX classes and Blood's UCD 16.0.0 tables. Go 1.27's tables are Unicode 17.0.0.
- A check asks only whether a pattern matches somewhere in the string, with `regex.is_match`, as Go's `MatchString` does. Leftmost-first and leftmost-longest pick other spans, never another answer, so no difference comes from them.
- A refusal reads `"<re>" is not a regular expression looprail reads: <why>: \`<span>\``, where Go's reads `<code>: \`<expr>\``. Blood's span is the part of the pattern its refusal names, and is left out when it names none.

| Difference | Listed in |
| ---------- | --------- |
| Patterns one reads and the other refuses, and how the lists were made | [Blood's regex beside Go's RE2](blood-regex.md) |
| Patterns both refuse, each with Go's why and Blood's | [Patterns Go and Blood refuse in other words](blood-regex-errors.md) |
| Patterns both read that match other subjects, and the scalars Unicode 17.0.0 changed | [Patterns Go and Blood read alike and match otherwise](blood-regex-matches.md) |
