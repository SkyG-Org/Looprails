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

- jq filters and Starlark scripts stay on their Go interpreters, behind a worker process. Port the code that calls `internal/jq` and `internal/scripting` to talk to the worker, and never port an interpreter.
- A change to the looprail file format still needs an LRP first, as `AGENTS.md` says. A port changes no behaviour an author can observe.

## Where Blood differs from Go

- On 2026-12-23 the owner chose Blood's deterministic level-9 gzip for `packfs`. Go packs the two files of `blood/internal/packfs/testdata/go.pack` in 325 bytes, and Blood in 323. Both packs unpack to the same records. Compare compressed bytes only between runs of the same implementation.
- `packfs` reads a broken pack as Go does, with Go's error texts. Cut at a few points, Go's decoder hands over a few more or fewer bytes than Blood's, and the two name a different record: 7 of the 8,013 cuts of an 8 KB pack. A name that is not UTF-8 is written with U+FFFD in `packfs: <name>: unexpected EOF`, and a record longer than the pack fails where Go panics.
- `packfs.FS` reads one at a time, behind a `std.sync.Mutex`: Blood has no `sync.OnceValues`.
- `spec/rules` keeps its rules in a `Registry` value, since Blood has no package variable, and `new` fails with the text Go panics with. A `%d` of an error reads `%!d(error=<text>)`, where Go names the error's type.
- `httpx.no_redirects` returns `Redirect.UseLastResponse`: no HTTP client is ported yet to take Go's `http.ErrUseLastResponse`.
- `browser` names a signal as Go does on Linux, and leaves out Go's ` (core dumped)`.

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
- A fallible call inside `if … is` needs `(try f()) is .Ok(x)`, and `match try f() { … }` does not parse: bind the `try` to a `let` first.
- A `Mutex.with` block in generic code is refused with `block_expand` once it calls anything on a `K` or `V`, and a struct that holds a `Mutex` cannot be shared with a `fork`. Lock a concrete state in free functions that take the `std.sync.Mutex<State>`, as `internal/memo` does.
- `std.sync` has no read-write lock, and `type T = U` needs a `where` rule: there is no plain alias.
- `internal/memo` therefore keeps `str` keys and values under one `std.sync.Mutex`, so a get waits on another get. Go's `Cache[K, V]` is generic, and its gets share a read lock. The owner accepted both losses on 2026-12-23, until Blood offers a read-write lock.
- A `Map.for_each` callback returns `()`: write `let _ = set.insert(x)`.
- A value `get_view` gives is a `view T`: `.to_owned()` copies it, and `.clone()` keeps the view. A value bound by `x is .V(y)` is a plain `T`: `.clone()` copies it, and `.to_owned()` is refused.
- A `try` of a call that names two failures, such as `std.num.parse_i64`, is refused: write `let n: Option<i64> = try f()`.
- `$name` in a string interpolates, in a key such as `"$ref"` too: write `$$` for a `$`. A raw string, `r#"…"#`, interpolates nothing.
- `blood lint` refuses a discarded `try` and a `catch` arm that gives `()`. To drop a failure as Go does, return a `bool` that says whether it worked, and `let _ =` it.
- `unicode.IsSpace` has no proven equal: `trim` and `split_whitespace` may be ASCII-only. `internal/text` holds a port of it.
- `std.text.is_alphabetic` is not Go's `unicode.IsLetter`: it adds `Nl` and `Other_Alphabetic`. `internal/procpty` holds Go's letters and digits as a table.
- Go strings hold any bytes and a Blood `str` only UTF-8. Keep bytes that may not be text, such as a line a backspace cut, in a `Vec<u8>`, and turn each byte that is no character into U+FFFD, as Go's `range` does, where it becomes text.
- `std.sys.cwd` needs `std.sys.FsSys`, which `std.sys.Host` does not provide. `internal/procgroup` ports Go's `os.Getwd` on `Fs` and `Env`.
- `std.sys.Fs.stat` is `lstat`: a link answers `Symlink`. Go's `os.Stat` follows links, as `std.sys.Fs.stat_follow_os(std.path.OsPath.from_str(path))` does.
- `std.text.lower` and `upper` map case as Go's `strings.ToLower` and `ToUpper` do.
- `std.text.push_quoted` is not Go's `%q`. `internal/feature` holds a port of `strconv.Quote`, with Go's `IsPrint` tables, and `internal/spec/schema` a copy, since it may use no other package of looprail.
- `blood lint` refuses `std.text.push_byte` of a byte it cannot prove ASCII: test `b < 128` in the same `if`.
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
- `std.sys.Stat.mode` is the whole `st_mode`, file type bits too. `IoKind.message` and `Errno.message` are the C library's texts, and Go's are the same in lower case at their start.

## Formats

To regenerate a pack for Blood, run `looprail-dev gen` at the root. From `blood/`, run `blood build looprail.packfs.pack.main -o "$TMPDIR/embed"`, then `LOOPRAIL_BLOOD_EMBED=1 "$TMPDIR/embed" <namespace> <path-to-pack> <path-to-pack_gen.blood> <folder>...`, with the folders of the package's `//go:generate` line. It splits the pack into byte arrays of at most 64 KiB, and writes `packed()`, which joins them, and `packed_roots()`, which lists the folders.

| Need | Use |
| ---- | --- |
| A typed JSON codec | `@derive(std.Json)`, with `rename`, `omit_empty`, `default`, `flatten`, `tag` and `deny_unknown_fields` |
| `json.RawMessage` | `@std.Json(raw)` on a `str` field |
| Go's JSON nesting limit | `std.json.Doc.parse_with` with `std.json.ParseOptions { max_depth: 10_000 }`. Walk the flat document as `bgtask` does. The default limit for `std.json.Value.parse` and `std.json.Pull` is 128 |
| A `map[string]any` that Go encodes | `std.json.Value` keeps an object's members in the order written, duplicates included. `json.Marshal` sorts a map's keys at every level, and `json.Unmarshal` keeps the last duplicate. Rebuild each object in that form, as `as_go_map` in `bgtask` does |
| Dispatch on a key before decoding | `std.json.Cursor` |
| TOML into a typed model | `toml.json_into`, then `std.json.decode<T>`, or walk the `toml.Value` tree by hand |
| The line of a TOML key for an error | The value tree holds none. Map the key through the lossless tree of `toml.parse_cst_bytes_with`, which keeps byte spans |
| Unknown TOML keys | Walk the table's entries, which come in document order. Nothing equals `MetaData.Undecoded` |
| A Go regular expression | The vendored `regex`, which is not RE2: [Where Blood differs from Go](#where-blood-differs-from-go). Its captures are leftmost-first as Go's are. Plain `regex.find` is leftmost-longest: `a\|ab` on `ab` gives `ab` |
| A float as Go's `strconv` `'g'` or `encoding/json` writes it | `std.text.push_f64_shortest` gives the shortest digits in a layout of its own, such as `1e21`, `123456789.0` and `9.223372036854776e18`. `internal/spec/schema` lays them out as Go does |
| `json.Decoder` with `UseNumber`, or `encoding/json`'s text of a value | `internal/spec/schema` holds both for its `Value`, with Go's rules: a lone surrogate reads as U+FFFD, and the writer escapes U+2028 and U+2029 and leaves HTML alone |
| A fixed regular expression whose results must be Go's | Match it by hand, as `internal/redact` does, and compare it with Go's over random inputs. `(?i)` folds `k` to U+212A and `s` to U+017F |
| A template | No template engine exists. `http.HtmlBuf` builds escaped HTML |
| Go's `gzip.NewReader` | `std.compress.gzip.decompress` takes zero bytes after the last member, refuses header flags Go ignores, and keeps none of what it decoded before a failure. `internal/packfs` reads the header and the end as Go does, and decodes a broken stream again with `Decoder` |
| Go's `unicode` tables, which `regexp` and `strings` read too | Go 1.27's are Unicode 17.0.0, and Blood's, in `std` and the vendored `regex`, 16.0.0: a scalar 17.0.0 assigned or recategorised has another property, as [Unicode 16.0.0 and 17.0.0](blood-regex-matches.md#unicode-1600-and-1700) lists |

## Tests

- A test that uses `std.sync.WaitFlag.wait_cancel` with `std.tasks.PoolTasks` can still run on the VM and fail with `op MonotonicNs` on a real clock. Fork the wait in a scope and join it, as `bgtask` does.
- A `fork` body may raise at most one error type. Return a result or catch the failures in the body.
- Blood 0.0.20 cannot tell whether a binary runs tests as Go's `testing.Testing()` does. Each package that loads a pack calls `packfs.fresh` in a test, never at load. It always checks the pack.
- A test that reads files needs `provide { std.sys.Host }`.
- `std.sys.MemFs` refuses `chmod`, so `fsx.replace` fails in it. A test that writes through `fsx` uses `std.r#test.TempDir`.
- Use `std.test.TempDir` for a temporary folder, and `std.test.expect(got, "...")` for an inline snapshot, which `blood test --update` rewrites.
- A package with no test fails `blood test`, so every package has at least one.
- A test's name in `blood test --json` is `<namespace>.<title>`, so a test named as a function of its namespace, such as `test "strip"` beside `fn strip`, is refused as `duplicate_definition`.
- A linear value a test makes, such as a group or a `TempDir`, goes in a `defer` right after it: a close at the end leaves the path of each `?` before it with the value unconsumed.
- `blood lint` sees no `assert` inside a helper, and calls the test `assertless_test`. Have the helper return a `bool`, and `assert` it in the test.
- An apostrophe in the name of a nushell test of looprail-dev breaks its runner.

## When the compiler misleads

| It says | The cause |
| ------- | --------- |
| `[lower] rejected emit: cannot link native test` | The link failed. Run `blood build`, which gives the reason |
| `[lower] rejected emit: link exit 1` with `undefined symbol` of a vendored package | The member names no `Dep` with `allow_ffi: true` for it, as [Vendored packages](blood.md#vendored-packages) says |
| `unsupported construct: provide` | A layer the `provide` block names does not exist |
| `invalid_const_expression: const bake visit limit` | A `const` over about 128 KiB. Split it at 64 KiB |
| `use_after_move … moved at expr N … at expr N` | An `errdefer` and the normal path both move the value |
| `view_escapes` on `let s: str = hay[a..b]` | The slice is a view. Add `.clone()` |

Stop and say so when the compiler crashes, or when a program gives a wrong result that the same code in Go does not. Never work around a miscompile silently.
