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

[Where Blood differs from Go](blood-differences.md) lists every difference a port has left, by package. Add a new one there, or in the page of its area.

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
- `std.Vec.take` needs a `std.Default` element: `v.remove(i)`, which fails `NotFound`, takes any.
- `blood lint` refuses a closure parameter that is never read: name it `_tool`. It also advises `@derive(Copy)` on a struct of copyable fields.
- A value `get_view` gives is a `view T`: `.to_owned()` copies it, and `.clone()` keeps the view. A value bound by `x is .V(y)` is a plain `T`: `.clone()` copies it, and `.to_owned()` is refused.
- A `try` of a call that names two failures, such as `std.num.parse_i64`, is refused: write `let n: Option<i64> = try f()`.
- A raw string `r#"…"#` ends at the first `"#`, as in `href="#x"`: write `r##"…"##`. `str` has no `+`: interpolate, or `std.text.join`.
- `$name` in a string interpolates, in a key such as `"$ref"` too: write `$$` for a `$`. A raw string, `r#"…"#`, interpolates nothing.
- A trait method cannot declare `needs`: traits are pure. Make variants that need I/O one struct or enum, as `internal/agent/rpc`'s `Transport` is, and keep a trait for pure decisions, as `harness.Hooks`. A Go callback that does I/O becomes an event the caller is handed, as `harness.Session.next` hands each.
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
- `std.text.is_whitespace` is Go's `unicode.IsSpace`, but `trim` trims ASCII white space alone, and `split_whitespace` may too: `looprail.gostd.trim_space` and `fields` trim and split as Go does.
- `std.text.is_alphabetic` is not Go's `unicode.IsLetter`: it adds `Nl` and `Other_Alphabetic`. `internal/procpty` holds Go's letters and digits as a table.
- Go strings hold any bytes and a Blood `str` only UTF-8. Keep bytes that may not be text, such as a line a backspace cut, in a `Vec<u8>`, and turn each byte that is no character into U+FFFD, as Go's `range` does, where it becomes text.
- `std.sys.cwd` needs `std.sys.FsSys`, which `std.sys.Host` does not provide. `internal/procgroup` ports Go's `os.Getwd` on `Fs` and `Env`.
- `std.sys.write_text` and `std.sys.Fs.write` replace the file through a rename: a symlink becomes a plain file, and the file loses its mode. Go's `os.WriteFile` writes through the link and keeps the mode: open with `O_TRUNC`, as `harness`'s `write_text_file` does.
- `std.sys.Fs.stat` is `lstat`: a link answers `Symlink`. Go's `os.Stat` follows links, as `std.sys.Fs.stat_follow_os(std.path.OsPath.from_str(path))` does.
- `std.text.lower` and `upper` map case as Go's `strings.ToLower` and `ToUpper` do.
- `std.text.push_quoted` is not Go's `%q`. `looprail.gostd` holds the one port of `strconv.Quote`, `QuoteRune` and `IsPrint`, with Go's tables, as [The layout](blood.md#the-layout) says.
- `blood lint` refuses `std.text.push_byte` of a byte it cannot prove ASCII: test `b < 128` in the same `if`.
- A slice `[str]` has no `.contains`: take a `Vec<str>`. `Vec.pop` fails with `NotFound`, so `let _ = v.pop()` is refused: use `v.truncate(v.len() - 1)`.
- A `.Some(i)` given to `break` in a `for … else` has no type to name its owner: return it from a helper function instead.
- `v.push(f(x).field)` is refused as `convention_mismatch`: bind `f(x).field` to a `let` first.
- `move` is a word of Blood: a method named `move` is a `syntax_error`. A fill such as `std.text.push_pad_end`'s takes a `std.text.Char`: a bare `' '` is a `u32`, so name it in a `const` of that type.
- A member that uses the vendored `tui` names it in a `Dep` with `caps: [.Env]` and `allow_ffi: true`. Without the caps the test run is refused.
- `blood lint` calls a function of eight `str` parameters `swappable_str_params`: pass them in a struct.
- `std.json.Value`'s variants are matched by name, as `.Object { keys, values }`, and their `buf` fields are walked by index: `for` refuses a `buf`.
- A closure passed to a function is written `{ a, b => ... }` or `|a, b| ...`; `std.ord` does not exist, and `a.cmp(b)` compares.
- A `std.sync.Mutex` local cannot be a layer's parameter, `layer_captures_borrow`. Hand it to a function as a read parameter and provide the layer there, as `systemonetest`'s `serve` does.
- A closure parameter may be called inside a `fork` only directly. Calling it from another closure literal is refused as `worker_violation`.
- A catch arm binds an enum failure as `other => …`: `e: T => …` does not parse.
- `std.tasks.scope_token()` is refused outside a `scope { … }`, and `with_timeout(d) { … }` fails `std.tasks.Timeout`, which only a `try { … } catch` takes.
- `internal/spec/schema`'s `parse` overflows the stack on a schema nested about 1,400 levels deep, and `check` recurses over a schema too, where Go's walk any depth. A schema from TOML nests at most 64 levels, as the vendored `toml` caps a document.

- A function that returns a fixed table builds the whole `Vec` on every call. Index it once in a struct, or `match` on the key, as `kind_fields` does.
- `let s = f.steps[i].clone()` at the top of a check copies the whole step, its outputs too. A check that runs once per output then grows with their square: test the early return on `f.steps[i]` first.
- `std.perf.heap_allocs()` counts the same on every run, natively and under `--tsan`. A test holds a check linear by its counts at two sizes, as `scale_tests.blood` in `internal/spec` does, where a time cannot be trusted.
- `blood profile ENTRY --sample` needs `perf` on the PATH, which `nix shell nixpkgs#perf` gives. `--folded PATH` writes stacks to total by function, and `--alloc` names the line of each allocation.
- A scratch copy of the workspace needs real copies of `looprail/`, `.agents/` and `docs/`, not links, or the ground test's repo cases resolve their paths out of the copy.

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
- A Go type that serves a peer in goroutines, as acp-go-sdk does, becomes one loop that reads the peer's lines with `std.os.Libc.poll`, as `internal/agent/rpc`'s `Transport` does. It handles each message in order, and tracks its own deadlines.
- `std.sys.IoChild.read_stdout_within` fails `TimedOut` when nothing came in time: catch that kind and read again.
- A blocking write to a peer that writes back can deadlock: the peer stops reading once its own output fills the pipe. Read while you write, as `internal/agent/rpc`'s `Transport.send` does with `poll`.
- A test can build a binary of the workspace with `blood build` and run it, as `acptest.command` does. Serialize the builds with a lock file, as several tests run at once. `scriptworker`'s tests build the Go worker with `go build` into `TMPDIR` the same way. Under looprail-dev's `HOME` the first build downloads Go's modules.
- A fork reaches `procgroup.new` and `join` only inside a layer of `std.sys.Env` of its own: `std.sys.SystemEnv` calls `getenv`, an `extern service` not declared `shareable`, and is refused as `worker_violation`. [What a unit's task may use](blood-engine-kinds.md#what-a-units-task-may-use) gives the rule and `run/kinds`' `UnitEnv`.
- A layer whose state is a `view`, or that needs `std.sys.Env`, cannot implement a `shareable service`. Pass a provider as an enum value in an options struct instead, as `scriptworker.Locator` is.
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
| camelCase members of a Go struct | `@std.Json(rename_all: "camelCase")` on the first field names them all, as `internal/agent/mcp`'s `wire.blood` does |
| A Go type switched on a `type` member, as MCP's content blocks | `@std.Json(tag: "type", rename_all: "snake_case")` on the enum, each variant a `flatten` struct, as `internal/agent/mcp`'s `Content` |
| TOML into a typed model | `toml.json_into`, then `std.json.decode<T>`, or walk the `toml.Value` tree by hand |
| The line of a TOML key for an error | `internal/spec/tomldoc`'s `Doc.keys` and `Doc.position`, which it maps from the lossless tree of `toml.parse_cst_bytes_with` |
| Unknown TOML keys | `tomldoc`'s `Doc.unknown`, in document order and matched exactly. Nothing equals `MetaData.Undecoded`, and Go's matching that ignores case is not kept |
| A JSON looprail as a TOML tree | `tomldoc.from_json`, on `std.json.Value`. [Blood's TOML and JSON beside Go's](blood-toml.md) lists what reads otherwise |
| A Go regular expression | The vendored `regex`, which is not RE2: [Where Blood differs from Go](#where-blood-differs-from-go). Its captures are leftmost-first as Go's are. Plain `regex.find` is leftmost-longest: `a\|ab` on `ab` gives `ab` |
| A float as Go's `strconv` `'g'` or `encoding/json` writes it | `std.text.push_f64_shortest` gives the shortest digits in a layout of its own, such as `1e21`, `123456789.0` and `9.223372036854776e18`. `internal/spec/schema` lays them out as Go does |
| `json.Decoder` with `UseNumber`, or `encoding/json`'s text of a value | `internal/spec/schema` holds both for its `Value`, with Go's rules: a lone surrogate reads as U+FFFD, and the writer escapes U+2028 and U+2029 and leaves HTML alone |
| A fixed regular expression whose results must be Go's | Match it by hand, as `internal/redact` does, and compare it with Go's over random inputs. `(?i)` folds `k` to U+212A and `s` to U+017F |
| Go's `json.Unmarshal` errors | Go 1.27 builds `encoding/json` on `encoding/json/v2`, whose texts differ from older Go's, such as ``invalid escape sequence `\x` in string`` and `cannot unmarshal number into .include.0`. `internal/front/ts/tsbuild`'s `json.blood` holds them for its one struct |
| Go's `filepath.Clean`, `Join` and `Rel` | `std.path.normalize` is `Clean`, `is_abs` is `IsAbs` and `std.text.is_whitespace` is `unicode.IsSpace`, checked against Go. `looprail.gostd` has `Join`, `Rel` and `Abs`. `relative` is not `Rel`. `Rel` cleans what it builds, so `Rel("a", ".")` is `..` |
| A template | No template engine exists. `http.HtmlBuf` builds escaped HTML |
| Bytes in source | `b"a\x00c"` is a `[u8; 3]` literal. A `str` const of 200 KB builds, where a byte array over about 128 KiB does not. `std.enc.base64_decode_vec` reads base64 back |
| An `html/template` page | No engine exists. Write a typed function on `http.HtmlBuf`, as `render`'s `write_selector`: markup through `raw`, each value through `attr`, `attr_url` or `text`. Never put a value in a `<script>` or `<style>` body or an `on*` attribute: use a `type="application/json"` element |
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
- `pkg/http`'s `Exchange` service is not shareable, so `BoundServer.run` stays on the task that provides it and the test's client runs in a fork, as `httpd.with_server` does. A `ServerHandle` crosses into a fork only through `share()` inside it.
- ThreadSanitizer cannot see the fence behind which std frees a `std.sync.Shared` or a poller's waker that another task released last, and reports a race.
  That race is false: std's Release decrement and Acquire fence are the usual pattern, which ThreadSanitizer does not model. A program of a dozen lines that hands a `Shared` to a fork reproduces it. So a test never wakes or stops a server from another task with `ServerHandle.wake` or `shutdown`: `httpd.StopWhen` stops it at its next tick. Concurrent calls each get an `http.Client.Reactor` of their own, as [One Reactor for each task](blood-http.md#one-reactor-for-each-task) says.
- `std.sys.TlsRoots.Test` beside `std.sys.Host` in one `provide` is `ambiguous_provider`: provide it in a nested block.
- A test that runs a Go helper with `go run` may build `net/http` from a cold cache: give it `@timeout(secs: 900)`.
- An apostrophe in the name of a nushell test of looprail-dev breaks its runner.
- A test that runs a client and a server of this workspace together can join them with two pipes and a `fork`, as `internal/agent/mcp`'s `pipe_tests.blood` does. Closing the client ends the server's loop, so no deadline decides when either stops.
- `tui.TestApp.feed_bytes` holds a lone Esc, waiting for a sequence that may follow it: a test builds the `terminal.Event.Key` for Esc instead.

## The spec's ground truth

`internal/spec` is held to what Go gives for the same files, case by case, as [Blood's spec beside Go's](blood-spec.md#the-differential-test) says. One command writes Go's answers into a folder outside the checkout, in about ten seconds:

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
- Fewer tries can miss an unstable case: two type errors in Go's map order looked stable at 20 tries and gave both answers at 100. Check a suspect case with 100 tries or more.
- A generated corpus keeps out a form with no table `schema` and a for_each chain that loops back. Go's loader crashes on both, so `TestSpecDump` dies and writes no `cases.jsonl`.
- A test in a scratch copy of the workspace, in package `looprail.spec`, can call the `priv` `compare_dump` of `ground_tests.blood` on another folder. 5,000 cases take about 30 seconds natively.

The spec's differential test runs `go -C ../looprail run ./internal/spec/testdata/specdump <folder>` from `blood/`, with an absolute folder in its `TMPDIR`, as `internal/spec/rules` runs a Go helper, and reads the files. For each case, it loads `input` as `load` says, writes its answer in the same form and compares the two. The tests of `tomldoc` read `toml.jsonl`, and hold each TOML text to Go's verdict and `md.Keys()`, and each JSON text to Go's reader's verdict; those of the field table read `fields.json`.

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
| `expected braced item body` at `fails { … }` | `needs` comes before `fails` in a signature |

Stop and say so when the compiler crashes, or when a program gives a wrong result that the same code in Go does not. Never work around a miscompile silently.
