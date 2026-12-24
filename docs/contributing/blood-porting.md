# Porting a Go package to Blood

This page says how to port one package of `looprail/` to its Blood package under `blood/`, and lists what Blood does differently from Go. [The Blood rewrite](blood.md) covers the layout, the toolchain and the commands.

## The steps

1. Read the Go package, its doc comment and its tests. The Blood package does what the Go one does: the same results, the same error texts and the same order of output.
2. Read Blood's own guide before writing: `blood guide`, `blood guide std` and `blood guide list`. `blood show <symbol> --sig` prints a signature, and `blood map` the workspace.
3. Write the package at the same path under `blood/`, and one Blood `test` for each Go test. A Go table of cases stays one test.
4. Read the Go package's `testdata/` where it is. Never copy it: both ports then read the same bytes.
5. Run `looprail-dev check blood-check`, `blood-lint`, `blood-build` and `blood-test`, then `looprail-dev test blood-tsan <package>`.
6. Run `looprail-dev blood parity`, which rewrites `blood/PARITY.md`. The Blood count of the package is at least its Go count.
7. Leave the Go package as it is. It stays the shipped code until the cutover.

## What stays in Go

- jq filters and Starlark scripts stay on their Go interpreters, behind a worker process. Port the code that calls `internal/jq` and `internal/scripting` to call `looprail.scriptworker`, and never port an interpreter. [The script worker](blood-scriptworker.md) defines its protocol.
- A change to the looprail file format still needs an LRP first, as `AGENTS.md` says. A port changes no behaviour an author can observe.

## Where Blood differs from Go

- On 2026-12-23 the owner chose Blood's deterministic level-9 gzip for `packfs`. Go packs the two files of `blood/internal/packfs/testdata/go.pack` in 325 bytes, and Blood in 323. Both packs unpack to the same records. Compare compressed bytes only between runs of the same implementation.
- `packfs` reads a broken pack as Go does, with Go's error texts. Cut at a few points, Go's decoder hands over a few more or fewer bytes than Blood's, and the two name a different record: 7 of the 8,013 cuts of an 8 KB pack. A name that is not UTF-8 is written with U+FFFD in `packfs: <name>: unexpected EOF`, and a record longer than the pack fails where Go panics.
- `packfs.FS` reads one at a time, behind a `std.sync.Mutex`: Blood has no `sync.OnceValues`.
- `spec/rules` keeps its rules in a `Registry` value, since Blood has no package variable, and `new` fails with the text Go panics with. A `%d` of an error reads `%!d(error=<text>)`, where Go names the error's type.
- `httpx.no_redirects` returns `Redirect.UseLastResponse`. The `systemone` client passes it to the transport with every POST.
- `browser` names a signal as Go does on Linux, and leaves out Go's ` (core dumped)`.
- `spec/tmpl` takes a `Value`, the kinds TOML and JSON decoding give, where Go takes any value. A Go type outside them, such as a named string type or a `[]string`, is no single value and equals nothing in Go: a Blood caller converts it to a `Value` first.
- `spec/tmpl`'s `Expr` is a flat list of `Node`s, and its parser and `eval` walk it with stacks of their own. A `Value` nested about 100,000 deep still overflows the stack, since Blood clones and drops a recursive enum by recursion: 10,000, the depth Go's JSON decoder reads, fits.
- `nixshell.Error.MissingNix` keeps the text of the lookup's error, where Go wraps the error for `errors.Is`. Its test of a relative folder names it by its path from the tests' folder: Blood 0.0.20 has no chdir.
- `lrp` decodes its pack on every call that reads the embedded set: Blood has no package variable to keep it in. `load` takes a `packfs.FS`, and fails with no set, where Go's `Load` takes any `fs.FS` and returns the set it read beside its error.
- `lrp` reads a file that is not UTF-8 with U+FFFD in place of each part that is not, where Go keeps the bytes, and an error quotes such a value with U+FFFD where Go writes `\xHH`. Every embedded file is UTF-8, as a test holds them, so no reader sees it. Go's `Proposal.Type` is `Proposal.kind`, since `type` is a word of Blood.
- `tsbuild.fresh` finds the module only from the folder the test runs in, so run outside the checkout it checks nothing. Go's also finds it from the path its source was compiled at, so its test still fails on stale scripts from a folder outside the checkout. Blood's test holds `fresh_in` to checking nothing there instead.
- `stamp` writes the same `ts_gen.go` as Go, and a `scripts.pack` of the same records in other bytes. It takes its folder from `std.sys.cwd`, the real path, where Go's `os.Getwd` keeps `$PWD` when it names the same folder.
- `internal/front/tui` is a rewrite on Blood's `tui`, by the owner's decision of 2026-12-24, not a port of bubbletea and lipgloss. It keeps what a person can do and see, not Go's bytes: [The terminal UI on pkg/tui](blood-tui.md) lists each difference.
- `scriptworker` gives every text of the worker as a `str`, each part that is no UTF-8 as U+FFFD, such as a printed line cut inside a character, where Go keeps the bytes. Its ops never start the worker, as Blood refuses a fork that starts a process through `procgroup`: they fail `Stopped`, and the task that forks them calls `start`. The spec loader's check is the `Check` service, as Blood's traits are pure.
- `scriptworker`'s calls can fail on their own, where Go's cannot: a worker that dies fails every call in flight `Died`, and each later one `Stopped` until `start`. A call not answered within the grace after its cancel or deadline kills the worker, failing every call in flight `Hung`, where Go waits. `check` gives such a failure as the one problem, after `start_ns` and the grace at most.
- A looprail reads as Blood's `toml` and `std.json` read it, by the owner's decision of 2026-12-24, and no code imitates BurntSushi/toml. [Blood's TOML and JSON beside Go's](blood-toml.md) lists every document and value that reads otherwise, for the LRP that must come before the cutover.
- `internal/spec` owns its parts where Go's File points at them, holds the file's values as `toml.Value`, and matches keys exactly. [Blood's spec beside Go's](blood-spec.md) lists each difference, and which batch owns which file.
- `internal/front/ui` takes Blood's libraries for widths, escapes, colour depth and styles, where Go's lipgloss, termenv and uniseg differ. [Blood's terminal output beside Go's](blood-ui.md) lists each difference, and what stays ours.
- A package's embedded files are generated Blood consts and packs, not `go:embed`, as [Embedded files](blood-embed.md) says. A pack is base64 text decoded on each call, and a package that packs a folder, or holds files to theirs in a test, uses `packfs` where Go's imports only `embed`. Every const and pack record equals Go's, checked against the files, `lrp`'s `docs.pack` and both `scripts.pack` files on 2026-12-24. `render`'s `assets/*.*` is its three files by name, and a test fails when the glob matches another.
- `internal/agent/harness` reads the harness within its calls, takes Go's func fields as a pure `Hooks` trait and Go's context as a `Ctx`. `acptest`'s fake is a binary its tests build. [Blood's harness beside Go's](blood-harness.md) lists each difference.
- `internal/agent/harness` reads the harness within its calls. A turn is `begin_prompt`, then `next`, which hands each event Go's hooks hear for the caller to act on. Go's context is a `Ctx`, and `acptest`'s fake is a binary its tests build. [Blood's harness beside Go's](blood-harness.md) lists each difference.
- `gittest.isolate` sets one command's environment, the one it would have had less git's locating variables. Go's `Isolate` unsets them in the test process until the test ends, and Blood cannot change its own environment.
- `ptytest.open` fails with `Failed.skip` set where Go's `Open` skips the test, and its `Terminal` is closed by the test, not at cleanup. A test passes on such a failure when `ptytest.skipped` says so, which it never does with `CI` set. `read_until` reads a descriptor that it is given the name of, and turns each byte that starts no character into U+FFFD.
- A failure of `ptytest` quotes what was read as `std.text.push_quoted` does, not as Go's `%q`, and names an errno in the C library's words, such as `Input/output error`.
- `install/pi` holds the extension in `embed_gen.blood`, which `looprail-dev gen` writes, as `docs/contributing/blood-embed.md` says. `embedded_names` and `embedded` stand for Go's `fs.FS`, and `files` gives each file with its text.
- `install/pi`'s test of a large log's tail holds `logTail` to reading one `LOG_READ`, where Go's times it. Its test of the log time compares it with the newest file's time, where Go's compares it with the clock.

### System One

- HTTPS is not implemented, so the Blood client reaches no provider. `systemone.Transport` supplies a single POST, and the production HTTPS transport goes behind it once the owner chooses one, since Blood's TLS is unaudited. `PlainHttp`, its one implementation, refuses every endpoint but `http://127.0.0.1` before it sends a byte.
- `PlainHttp` and the fake speak HTTP/1.1 with a content length and one request per connection, with no chunked transfer, compression or connection pool. A response with no content length reads as empty.
- The six live tests make no live call. They ask Go's questions of the fake on each preset's path and in its format, and check Go's answers, so they prove nothing of a provider, its key or its endpoint. With `LOOPRAIL_HARNESS_TESTS=1`, which asks for live calls, they fail.
- `systemonetest.with_server` lends the server and client to a callback. One task reads requests in turn and keeps held calls in flight together. A stalled sender can delay another request. Go's `httptest.Server` serves each connection in its own goroutine and closes at test cleanup.
- `decide_with_wait` takes the wait at the call because Blood cannot store a closure. A task token supplies cancellation, and `Failure.Cancelled` stands for Go's wrapped `context.Canceled`. A deadline set with `with_timeout` reads `context canceled`, where Go's reads `context deadline exceeded`. A network cause keeps its scrubbed text, without Go's error identity.
- A message hides the key again after the bytes that start no character are dropped. Go hides it only before, so a key split by such a byte shows in Go's message and not in Blood's.
- Go reads the questions of a request in a random order, so with several invalid answers it names any one of them. Blood names the first in the order the request's questions were added.
- An endpoint that Go's `url.Parse` refuses for something other than a control character fails in `PlainHttp` as a network error. Go's fails before the call, as an error of no `Kind`. The endpoints come from the presets, which parse.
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
- A new line's type is a new `LineValue` variant and a branch of `decode_as`: Blood has no reflection to decode a type an entry holds.
- `table` builds the table on each call, since Blood has no package variable or init. The walk of each type's fields, `Protocol` and the JSON Schema are left for the second batch.
- `new_scanner` reads a line of exactly `MAX_LINE_BYTES`, where Go's `bufio.Scanner` takes at most one byte less, and two less before `\r\n`.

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

## Ownership and resources

| Go | Blood |
| -- | ----- |
| A file, a child process or a signal watcher is closed with `defer` when you remember to | Each is a linear type: the compiler refuses a path that drops one. Add `defer close` on the normal path and `errdefer` before any `?` that follows |
| `fmt.Println(x)` to look at a value | `dbg(x)` moves `x`: write `let x = dbg(x)` |
| A slice of a string is a string | A slice of a borrowed `str` is a view that cannot be returned: `.clone()` makes it owned. On a `let x: view str`, use `.to_owned()` |
| Slicing bytes in the middle of a character | It traps. Compare bytes with `s.byte(i)`, and use `std.text.is_char_boundary`, `decode_char` and `char_count` |
| A `func` value in a variable or a field | A closure cannot be stored in a local. Take it as a parameter, and make a nil func a second function |
| `x - 1` on an unsigned counter | Overflow traps, with the file and line. Use `fetch_sub` on an atomic, not `fetch_add(0 - 1)` |
| Recursion over a tree as deep as its input, such as a JSON value nested 10000 deep, which Go's decoder reads | The stack does not grow, and a few thousand calls overflow it: the test crashes with `SIGSEGV`, `possible stack overflow`. Walk the tree with stacks of your own, as `tree.blood` and `decode_json` of `internal/spec/schema` do |

- `"$$"` in a string is one `$`, so `s.replace("$", "$$")` changes nothing: write `s.replace("$$", "$$$$")`.
- `std.os.args()` leaves out the program's name: Go's `len(os.Args) < 3` is `args.len() < 2`.
- `std.Malformed.at` from `std.text.from_utf8_slice` is the first byte that does not fit, which can be the one after a bad lead byte. Step with `std.bytes.utf8_step` to find each byte Go's `%q` writes as `\x`.
- `std.bytes.utf8_step(b, i)` answers the length of the character at `i`, not the index after it. A `[u8]` has no `.slice`: write `b[i..j]`.
- `@std.Json(rename: "tailMs")` names a field's JSON key: the attribute takes `key: value`, never `key = value`.
- A fallible call inside `if … is` needs `(try f()) is .Ok(x)`, and `match try f() { … }` does not parse: bind the `try` to a `let` first.
- A `Mutex.with` block in generic code is refused with `block_expand` once it calls anything on a `K` or `V`, and a struct that holds a `Mutex` cannot be shared with a `fork`. Lock a concrete state in free functions that take the `std.sync.Mutex<State>`, as `internal/memo` does.
- `std.sync` has no read-write lock, and `type T = U` needs a `where` rule: there is no plain alias.
- `internal/memo` therefore keeps `str` keys and values under one `std.sync.Mutex`, so a get waits on another get. Go's `Cache[K, V]` is generic, and its gets share a read lock. The owner accepted both losses on 2026-12-23, until Blood offers a read-write lock.
- A `Map.for_each` callback returns `()`: write `let _ = set.insert(x)`.
- A Go interface becomes a `pub trait`, as `spec/tmpl`'s `Resolver` is: `fn resolve(r: Self, reference: Ref) -> Option<Value> from {} fails { E }`, an `impl Resolver for T`, and `fn f<R: Resolver>(r: R)`, which calls `r.resolve(x)`.
- A package with rules of its own, as `spec/tmpl`, has a `register(mut registry)` for the spec's registry. It builds each error from a rule of the same id in a registry of its own, which `rules.of` finds equal.
- `x ?? fallback` takes a fallback of the value's own type: `stack.pop() ?? .None` is refused on a `Vec<T>`. Test `is_empty()` first.
- An inline closure may write a local it captures, as a test's lookup records that it ran.
- `blood lint` refuses a closure parameter that is never read: name it `_tool`. It also advises `@derive(Copy)` on a struct of copyable fields.
- A value `get_view` gives is a `view T`: `.to_owned()` copies it, and `.clone()` keeps the view. A value bound by `x is .V(y)` is a plain `T`: `.clone()` copies it, and `.to_owned()` is refused.
- A `try` of a call that names two failures, such as `std.num.parse_i64`, is refused: write `let n: Option<i64> = try f()`.
- `$name` in a string interpolates, in a key such as `"$ref"` too: write `$$` for a `$`. A raw string, `r#"…"#`, interpolates nothing.
- A trait method cannot declare `needs`: traits are pure. Make variants that need I/O one struct or enum, as `internal/agent/acp`'s `Transport` is, and keep a trait for pure decisions, as `harness.Hooks`. A Go callback that does I/O becomes an event the caller is handed, as `harness.Session.next` hands each.
- A `priv` item is private to its file, not its package: a `fn` with neither `pub` nor `priv` is reachable from the package's other files, and is public API. A `priv` method is refused from another file with `no method`.
- A trait method cannot declare `needs`: traits are pure. Make variants that need I/O one struct or enum, as `internal/agent/acp`'s `Transport` is, and keep a trait for pure decisions, as `harness.Hooks`.
- A `Dep` on a package whose `package.blood` names `caps`, such as the vendored `terminal`'s `.Env`, grants them in the `Dep` too, `caps: [.Env]`, or `blood test` refuses the request.
- A `priv` item is private to its file, not its package: a `fn` with neither `pub` nor `priv` is reachable from the package's other files, and is public API.
- Matching a field of an enum through a `mut` borrow gives a read-only binding: an enum whose variants must change in place is better a struct with a mode field.
- A `match` arm that destructures a tuple holding a linear value is refused as `linear_copy`. Return the linear value alone, and other results through a `mut` parameter.
- A closure passed to a helper that runs it beside a `fork` is refused once it needs `std.sys.Signals`, which `std.sys.Host` holds. Write the `scope` inline in the test.
- A fork shares no `std.os.Fd`: pass its raw descriptor and rebuild it with `std.os.from_raw`, then `std.os.into_raw` it back unclosed.
- A test case times out after 30 seconds, and 60 under `--tsan`: give a slow one `@timeout(secs: N)`.
- A derived `Eq` of a recursive enum recurses: `==` on a value nested about 5,000 deep overflows the stack, where its clone and drop still fit. Compare deep values through a writer that walks with a stack.
- `match` is a word of Blood and cannot name a field: write `r#match`. `type`, `in`, `default`, `when` and `needs` can.
- `blood lint` refuses a `fails` that a stub never raises. Have the stub fail on an input it cannot take yet, such as an empty reference.
- `blood lint` refuses `let _ = try f()`: write `let _ = (try f()).is_ok()`, or use the result. It also flags `Vec.remove(0)` in a loop, where `v.slice(1, v.len())` passes.
- `blood lint` refuses a discarded `try` and a `catch` arm that gives `()`. To drop a failure as Go does, return a `bool` that says whether it worked, and `let _ =` it.
- `unicode.IsSpace` has no equal in std: `trim` trims ASCII white space alone, and `split_whitespace` may too. `internal/text` and `internal/spec` hold ports of it.
- `std.text.is_alphabetic` is not Go's `unicode.IsLetter`: it adds `Nl` and `Other_Alphabetic`. `internal/procpty` holds Go's letters and digits as a table.
- Go strings hold any bytes and a Blood `str` only UTF-8. Keep bytes that may not be text, such as a line a backspace cut, in a `Vec<u8>`, and turn each byte that is no character into U+FFFD, as Go's `range` does, where it becomes text.
- `std.sys.cwd` needs `std.sys.FsSys`, which `std.sys.Host` does not provide. `internal/procgroup` ports Go's `os.Getwd` on `Fs` and `Env`.
- `std.sys.write_text` and `std.sys.Fs.write` replace the file through a rename: a symlink becomes a plain file, and the file loses its mode. Go's `os.WriteFile` writes through the link and keeps the mode: open with `O_TRUNC`, as `harness`'s `write_text_file` does.
- `std.sys.Fs.stat` is `lstat`: a link answers `Symlink`. Go's `os.Stat` follows links, as `std.sys.Fs.stat_follow_os(std.path.OsPath.from_str(path))` does.
- `std.text.lower` and `upper` map case as Go's `strings.ToLower` and `ToUpper` do.
- `std.text.push_quoted` is not Go's `%q`. `internal/feature` holds a port of `strconv.Quote`, with Go's `IsPrint` tables, and `internal/spec/schema` a copy, since it may use no other package of looprail.
- `blood lint` refuses `std.text.push_byte` of a byte it cannot prove ASCII: test `b < 128` in the same `if`.
- A slice `[str]` has no `.contains`: take a `Vec<str>`. `Vec.pop` fails with `NotFound`, so `let _ = v.pop()` is refused: use `v.truncate(v.len() - 1)`.
- A `.Some(i)` given to `break` in a `for … else` has no type to name its owner: return it from a helper function instead.
- `v.push(f(x).field)` is refused as `convention_mismatch`: bind `f(x).field` to a `let` first.
- `move` is a word of Blood: a method named `move` is a `syntax_error`. A fill such as `std.text.push_pad_end`'s takes a `std.text.Char`: a bare `' '` is a `u32`, so name it in a `const` of that type.
- A member that uses the vendored `tui` names it in a `Dep` with `caps: [.Env]` and `allow_ffi: true`. Without the caps the test run is refused.
- `blood lint` calls a function of eight `str` parameters `swappable_str_params`: pass them in a struct.
- `std.json.Value`'s variants are matched by name, as `.Object { keys, values }`, and their `buf` fields are walked by index: `for` refuses a `buf`.
- A closure passed to a function is written `{ a, b => ... }` or `|a, b| ...`; `std.ord` does not exist, and `a.cmp(b)` compares.
- `internal/spec/schema`'s `parse` overflows the stack on a schema nested about 1,400 levels deep, and `check` recurses over a schema too, where Go's walk any depth. A schema from TOML nests at most 64 levels, as the vendored `toml` caps a document.

## Processes, signals and terminals

- On POSIX, `std.sys.IoChild.detach()` leaves a zombie if the parent outlives the child. Reap it with `waitpid`, as `internal/browser` does.
- Spawn with `std.sys.spawn_io` and `SpawnOptions.piped()`. Command builders are free functions, such as `std.sys.arg(mut cmd, ..)`, not methods.
- `own_group = true` gives the child its own process group, and `IoChild.abort()` kills the group.
- `std.sys.Process.kill` refuses a pid of zero or less: signal a group with `std.sys.ProcSys.send_signal(0 - pgid, sig)`.
- `std.sys.spawn_io` cannot start a child in a group that exists. `internal/procgroup`'s `join` does, through `std.sys.ProcSys`'s posix_spawn calls.
- Those calls answer their errno as their result, as posix_spawn does: their `fails { std.os.Errno }` catches a negative result only. Read what `spawn_attrs` answers, or a program that is missing starts with no error.
- Blood has no task that outlives the function that starts it. A Go type that reads in goroutines of its own becomes one its caller reads, as `internal/procpty`'s `Proc.read` is. A closure passed to `waitfor.wait_for` may call it on a local it captures.
- Go's `os/exec` looks a program up in looprail's `PATH`, adds `PWD` and drops repeated keys of the environment, and has error texts of its own. `internal/procgroup` holds a port of those rules.
- Never use `scope(max_concurrency = N)` for a limit read at run time: it takes only a literal, and one slow child stalls the next launch. Use a plain `scope` with a `std.sync.Semaphore`.
- Read a PTY to its end before closing it. Closing first races the hangup, and the exit status is lost.
- A struct passed as `mut` to an extern function needs `@repr(C)`. Without it the compiler says `[lower] unsupported effects` at an unrelated line.
- A plain `str` cannot cross into your own FFI. Pass a `std.ffi.CStr`.
- `std.sys.ProcSys.send_signal(pid, 0)` takes any pid and fails with the errno, as Go's `syscall.Kill` does. Its caller `needs { std.sys.ProcSys }`, which a root provides, in a package with `ffi: Ffi {}`.
- Blood has no build tags. Port a Go function split across `_linux.go` and `//go:build !linux` files as one function that branches on `std.os.linux()`, which says what the build targets, so each system keeps its Go result.
- An `IoError` keeps a kind, not the errno: `Denied` stands for `EPERM` and `EACCES` both, and `TimedOut` reads as `Operation timed out` where Linux says `Connection timed out`. For Go's text, map the kind back to its errno and read `Errno.message`, as `internal/procpty` does.
- `pkg/pty`'s child resets every signal to its default. Go's child keeps `SIGHUP` and `SIGINT` ignored when looprail started with them ignored, as under `nohup`, so a terminal's hangup ends a Blood child where it leaves a Go one.
- `pkg/pty`'s `ExitStatus` does not say whether a signal dumped core, which Go's error does. Peek with `std.sys.ProcSys.waitid` and `WNOWAIT`, which leaves the child unreaped, before `try_wait` reaps it, as `internal/procpty` does.
- A Go type that serves a peer in goroutines, as acp-go-sdk does, becomes one loop that reads the peer's lines with `std.os.Libc.poll`, as `internal/agent/acp`'s `Transport` does. It handles each message in order, and tracks its own deadlines.
- `std.sys.IoChild.read_stdout_within` fails `TimedOut` when nothing came in time: catch that kind and read again.
- A blocking write to a peer that writes back can deadlock: the peer stops reading once its own output fills the pipe. Read while you write, as `internal/agent/acp`'s `Transport.send` does with `poll`.
- A test can build a binary of the workspace with `blood build` and run it, as `acptest.command` does. Serialize the builds with a lock file, as several tests run at once. `scriptworker`'s tests build the Go worker with `go build` into `TMPDIR` the same way. Under looprail-dev's `HOME` the first build downloads Go's modules.
- A fork may not reach `procgroup.new` or `join`: `worker_violation` names an `extern service` not declared `shareable`. Start a process before forking, as `scriptworker.start` is.
- A layer whose state is a `view`, or that needs `std.sys.Env`, cannot implement a `shareable service`, and a fork cannot reach a layer of a plain service that holds state. Pass a provider as an enum value in an options struct instead, as `scriptworker.Locator` is.
- `std.sys.Stat.mode` is the whole `st_mode`, file type bits too. `IoKind.message` and `Errno.message` are the C library's texts, and Go's are the same in lower case at their start.
- `std.os.Libc.open` takes a mode after the flags, and std names no `O_NOCTTY`: it is `0o400` on Linux. `std.sys.Stdio.is_tty(raw)` is Go's `isatty`.
- A child on a pseudo-terminal that it controls, as Go's `Setsid` and `Setctty` give it, comes from `posix_spawn` with `SPAWN_SETSID` and an `actions_open` of the terminal on fd 0 with no `O_NOCTTY`, as `internal/ptytest`'s tests do.
- `std.sys.FsSys.getpid` is not in `std.sys.Host`. A test finds its own pid from `std.sys.Fs.resolve("/proc/self")`, as `install/pi`'s does.

## Formats

Blood 0.0.20 embeds no file, as [Embedded files](blood-embed.md) says. `looprail-dev gen` writes each package's `embed_gen.blood` in its place, from the table that page lists.

| Need | Use |
| ---- | --- |
| A typed JSON codec | `@derive(std.Json)`, with `rename`, `omit_empty`, `default`, `flatten`, `tag` and `deny_unknown_fields` |
| Go's `omitempty`, `null` and member names with `std.json` | `@std.Json(omit_empty)` on a `str`, `Vec`, `Map` or `Option`, and `@std.Json(rename: "to_version")` with a colon. `r#continue` writes `continue`. `flatten` refuses a field default. `std.json.Value` holds a Go `any`, as `internal/protocol/events` does |
| Go's `omitempty` for a boolean or integer | `omit_empty` refuses a plain `bool` or `i64`. Use an `Option` or write the member conditionally. Keep a typed answer of `false` even when the same value omits an option's `selected`, as `internal/askhuman` does |
| `json.RawMessage` | `@std.Json(raw)` on a `str` field checks depth even when writing. Beyond 128 levels a read fails and a write emits `null`. For deeper values, use explicit stacks to read and write, as `internal/askhuman` does |
| Go's `strconv.ParseFloat` on list items | `std.num.parse_f64` misses digit separators and hexadecimal floats. See `list_number` in `internal/askhuman` for both, including rounding a subnormal |
| Go's JSON nesting limit | `std.json.Doc.parse_with` with `std.json.ParseOptions { max_depth: 10_000 }`. Walk the flat document as `bgtask` does. The default limit for `std.json.Value.parse` and `std.json.Pull` is 128 |
| A `std.json.Doc` returned from a function | A `Doc` borrows the text it parses, so it cannot outlive a local string. Return the text and parse it in the caller, as `systemone`'s `checked` and `document` split it |
| Go's `json.Unmarshal` errors and its fill of repeated fields | `check_types` in `systemone`'s `json.blood` checks a value against a table of Go types in the order written, with Go 1.27's texts and paths. `field`, `set_field` and the `merged_*` helpers fill as Go does |
| An explicit stack of JSON children | A `DocNode` from `it.next(parent)` borrows the local parent, even after `.clone()`. For a walk that keeps children past that iteration, stack token indices into the validated bytes, as `systemone` does in `json.blood` |
| A `map[string]any` that Go encodes | `std.json.Value` keeps an object's members in the order written, duplicates included. `json.Marshal` sorts a map's keys at every level, and `json.Unmarshal` keeps the last duplicate. Rebuild each object in that form, as `as_go_map` in `bgtask` does |
| Go's `json.Unmarshal` into a struct, with its error texts | Check the whole text first, then fill the fields in document order and stop at the first value of the wrong kind. A repeated list decodes into the elements the earlier one left. See `gojson.blood` in `internal/askhuman` |
| Dispatch on a key before decoding | `std.json.Cursor` |
| TOML into a typed model | `toml.json_into`, then `std.json.decode<T>`, or walk the `toml.Value` tree by hand |
| The line of a TOML key for an error | `internal/spec/tomldoc`'s `Doc.keys` and `Doc.position`, which it maps from the lossless tree of `toml.parse_cst_bytes_with` |
| Unknown TOML keys | `tomldoc`'s `Doc.unknown`, in document order and matched exactly. Nothing equals `MetaData.Undecoded`, and Go's matching that ignores case is not kept |
| A JSON looprail as a TOML tree | `tomldoc.from_json`, on `std.json.Value`. [Blood's TOML and JSON beside Go's](blood-toml.md) lists what reads otherwise |
| A Go regular expression | The vendored `regex`, which is not RE2: [Where Blood differs from Go](#where-blood-differs-from-go). Its captures are leftmost-first as Go's are. Plain `regex.find` is leftmost-longest: `a\|ab` on `ab` gives `ab` |
| A float as Go's `strconv` `'g'` or `encoding/json` writes it | `std.text.push_f64_shortest` gives the shortest digits in a layout of its own, such as `1e21`, `123456789.0` and `9.223372036854776e18`. `internal/spec/schema` lays them out as Go does |
| `json.Decoder` with `UseNumber`, or `encoding/json`'s text of a value | `internal/spec/schema` holds both for its `Value`, with Go's rules: a lone surrogate reads as U+FFFD, and the writer escapes U+2028 and U+2029 and leaves HTML alone |
| A fixed regular expression whose results must be Go's | Match it by hand, as `internal/redact` does, and compare it with Go's over random inputs. `(?i)` folds `k` to U+212A and `s` to U+017F |
| Go's `json.Unmarshal` errors | Go 1.27 builds `encoding/json` on `encoding/json/v2`, whose texts differ from older Go's, such as ``invalid escape sequence `\x` in string`` and `cannot unmarshal number into .include.0`. `internal/front/ts/tsbuild`'s `json.blood` holds them for its one struct |
| Go's `filepath.Clean`, `Join` and `Rel` | `std.path.normalize` and `relative` are not proven equal. `internal/front/ts/tsbuild`'s `path.blood` holds ports. `Rel` cleans what it builds, so `Rel("a", ".")` is `..` |
| A template | No template engine exists. `http.HtmlBuf` builds escaped HTML |
| Bytes in source | `b"a\x00c"` is a `[u8; 3]` literal. A `str` const of 200 KB builds, where a byte array over about 128 KiB does not. `std.enc.base64_decode_vec` reads base64 back |
| Go 1.27's `json.Marshal` | It runs on `encoding/json/v2`: a bad `json.Number` fails with `json: error calling MarshalJSONTo for type *json.Number: cannot parse "x" as JSON number: invalid syntax`, and `""` writes `0`. `spec/tmpl` writes Go's text |
| Go's `strconv.ParseFloat` | `spec/tmpl`'s `parse_float` reads Go's forms, hexadecimal, underscores, `inf` and `nan` too, and fails where Go's range error does. It hands `std.num.parse_f64` only decimal digits and an exponent |
| Go's `gzip.NewReader` | `std.compress.gzip.decompress` takes zero bytes after the last member, refuses header flags Go ignores, and keeps none of what it decoded before a failure. `internal/packfs` reads the header and the end as Go does, and decodes a broken stream again with `Decoder` |
| Go's `unicode` tables, which `regexp` and `strings` read too | Go 1.27's are Unicode 17.0.0, and Blood's, in `std` and the vendored `regex`, 16.0.0: a scalar 17.0.0 assigned or recategorised has another property, as [Unicode 16.0.0 and 17.0.0](blood-regex-matches.md#unicode-1600-and-1700) lists |

## Tests

- Run Blood checks and tests in sequence in one checkout. A second command using the same store can cancel a test before it executes, with `superseded K2 test run`.
- A callback passed to a function that forks can be refused for capturing `std.test.Asserts`, even when the callback runs on the parent. Return the result for the test to assert, as `systemonetest.with_server` does.
- A test that uses `std.sync.WaitFlag.wait_cancel` with `std.tasks.PoolTasks` can still run on the VM and fail with `op MonotonicNs` on a real clock. Fork the wait in a scope and join it, as `bgtask` does.
- A `fork` body may raise at most one error type. Return a result or catch the failures in the body.
- Blood 0.0.20 cannot tell whether a binary runs tests as Go's `testing.Testing()` does. Each package that loads a pack calls `packfs.fresh` in a test, never at load. It always checks the pack.
- A test that reads files needs `provide { std.sys.Host }`.
- A test that scans sources for `looprail.` also finds it inside a string literal. Build such a string from parts, as `namespace_of` in `internal/packfs/pack` does.
- A source scan for names ending in `.blood` also finds the `.blood` directory that `blood show` can leave in the package. Skip that directory before reading the files.
- `std.sys.MemFs` refuses `chmod`, so `fsx.replace` fails in it. A test that writes through `fsx` uses `std.r#test.TempDir`.
- Use `std.test.TempDir` for a temporary folder, and `std.test.expect(got, "...")` for an inline snapshot, which `blood test --update` rewrites.
- A package with no test fails `blood test`, so every package has at least one.
- `std.text.show` of an enum writes `Type.Case { field: .. }`: cut at the first `.` to compare a case's name.
- A scratch workspace outside the checkout refuses a member that is a symbolic link: copy the package in.
- A test's name in `blood test --json` is `<namespace>.<title>`, so a test named as a function of its namespace, such as `test "strip"` beside `fn strip`, is refused as `duplicate_definition`.
- A linear value a test makes, such as a group or a `TempDir`, goes in a `defer` right after it: a close at the end leaves the path of each `?` before it with the value unconsumed.
- `blood lint` sees no `assert` inside a helper, and calls the test `assertless_test`. Have the helper return a `bool`, and `assert` it in the test.
- An apostrophe in the name of a nushell test of looprail-dev breaks its runner.
- `tui.TestApp.feed_bytes` holds a lone Esc, waiting for a sequence that may follow it: a test builds the `terminal.Event.Key` for Esc instead.

## The spec's ground truth

`internal/spec` is ported in batches, and each batch is held to what Go gives for the same files, case by case. One command writes Go's answers into a folder outside the checkout, in about ten seconds:

```sh
cd looprail && go run ./internal/spec/testdata/specdump "$TMPDIR/specdump"
```

It runs `TestSpecDumpInputs` of `internal/docgen/specdoc`, then `TestSpecDump` of `internal/spec`, which a plain test run skips. The dumps come to about 11 MB and change with any rule or text of the loader, so they are made on demand and never committed.

| File | Holds |
| ---- | ----- |
| `cases.jsonl` | One line per case: its `id`, its `corpus`, its `input`, and the `errors` or the `model` that loading it gives |
| `toml.jsonl` | One line per text: for JSON the TOML that `fromJSON` writes, then the keys `md.Keys()` lists with their types and the keys `md.Undecoded()` lists, or the decoder's error with its text and line |
| `fields.json` | Each table of the raw file, each TOML key with its shape, `removed` flag and `since`, and `Places`, `SinceTable` and the key lists beside them |

- The corpora are the spec's examples, each TOML block of each LRP, `TestValidation`'s cases, read from its source, the files the spec's tests declare at package level, and a few probes. The repo's looprails join them: `.agents/looprails`, `docs/examples`, the page's and the demo's test data, the migrations' test data and the bench fixture.
- `input.load` says how to load a case. `parse` parses `text` at `path` in an empty folder that holds `files`, then loads the looprails it runs from that folder. `missing` loads `path` there, and `repo` loads the repo's file in place, its looprails named from `base`.
- An error has `field`, `rule`, `msg`, `looprail` and `nested`, in Go's order. A model is keyed by each exported field's name in snake case, its lists in Go's order, and an unset pointer is `null`.
- `<case>` stands for the case's folder and `<repo>` for the repo's root. A system's error reads `<the system's error>`, and one of `encoding/json` reads `<the JSON decoder's error>`.
- Each case is loaded 100 times, or `LOOPRAIL_SPEC_DUMP_TRIES` times. A case whose answers differ has `unstable`, a `cause` and its sorted `variants`, and is compared by membership. Every other line is the same on every run.

A batch's Blood test runs `go -C ../looprail run ./internal/spec/testdata/specdump <folder>` from `blood/`, with an absolute folder in its `TMPDIR`, as `internal/spec/rules` runs a Go helper, and reads the files. For each case its rules reach, it loads `input` as `load` says, writes its answer in the same form and compares the two. The tests of `tomldoc` read `toml.jsonl`, and hold each TOML text to Go's verdict and `md.Keys()`, and each JSON text to Go's reader's verdict; those of the field table read `fields.json`.

## When the compiler misleads

| It says | The cause |
| ------- | --------- |
| `[lower] rejected emit: cannot link native test` | The link failed. Run `blood build`, which gives the reason |
| `[lower] rejected emit: link exit 1` with `undefined symbol` of a vendored package | The member names no `Dep` with `allow_ffi: true` for it, as [Vendored packages](blood.md#vendored-packages) says |
| `native link failed` with `undefined symbol: looprail_reap` in `blood build` of a binary | A member with `c_sources` of its own, such as `internal/browser`, is linked only into a binary whose package names it in a `Dep` with `.Path` and `allow_ffi: true` |
| `undefined symbol: __memcpy_chk` or `__isoc23_strtol` in a `-musl` build | nixpkgs' wrapped clang compiled the C sources against glibc. Use the unwrapped one, as [The Nix build](blood.md#the-nix-build) says |
| `unsupported construct: provide` | A layer the `provide` block names does not exist |
| `invalid_const_expression: const bake visit limit` | A `const` over about 128 KiB. Split it at 64 KiB |
| `syntax_error: expected an unescaped identifier` on `@include_bytes(…)` | Blood 0.0.20 cannot embed a file. Use the generator of [Embedded files](blood-embed.md) |
| `use_after_move … moved at expr N … at expr N` | An `errdefer` and the normal path both move the value |
| `view_escapes` on `let s: str = hay[a..b]` | The slice is a view. Add `.clone()` |
| `unsupported_pattern` for a string constant | A string literal works in a `match` arm. To use a named string constant, compare in a guard |

Stop and say so when the compiler crashes, or when a program gives a wrong result that the same code in Go does not. Never work around a miscompile silently.
