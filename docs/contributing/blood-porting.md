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

## Ownership and resources

| Go | Blood |
| -- | ----- |
| A file, a child process or a signal watcher is closed with `defer` when you remember to | Each is a linear type: the compiler refuses a path that drops one. Add `defer close` on the normal path and `errdefer` before any `?` that follows |
| `fmt.Println(x)` to look at a value | `dbg(x)` moves `x`: write `let x = dbg(x)` |
| A slice of a string is a string | A slice of a borrowed `str` is a view that cannot be returned: `.clone()` makes it owned. On a `let x: view str`, use `.to_owned()` |
| Slicing bytes in the middle of a character | It traps. Compare bytes with `s.byte(i)`, and use `std.text.is_char_boundary`, `decode_char` and `char_count` |
| A `func` value in a variable or a field | A closure cannot be stored in a local. Take it as a parameter, and make a nil func a second function |
| `x - 1` on an unsigned counter | Overflow traps, with the file and line. Use `fetch_sub` on an atomic, not `fetch_add(0 - 1)` |

- A fallible call inside `if … is` needs `(try f()) is .Ok(x)`, and `match try f() { … }` does not parse: bind the `try` to a `let` first.
- A `Mutex.with` block in generic code is refused with `block_expand` once it calls anything on a `K` or `V`, and a struct that holds a `Mutex` cannot be shared with a `fork`. Lock a concrete state in free functions that take the `std.sync.Mutex<State>`, as `internal/memo` does.
- `std.sync` has no read-write lock, and `type T = U` needs a `where` rule: there is no plain alias.
- `internal/memo` therefore keeps `str` keys and values under one `std.sync.Mutex`, so a get waits on another get. Go's `Cache[K, V]` is generic, and its gets share a read lock. The owner accepted both losses on 2026-12-23, until Blood offers a read-write lock.
- A `Map.for_each` callback returns `()`: write `let _ = set.insert(x)`.
- `blood lint` refuses a discarded `try` and a `catch` arm that gives `()`. To drop a failure as Go does, return a `bool` that says whether it worked, and `let _ =` it.
- `unicode.IsSpace` has no proven equal: `trim` and `split_whitespace` may be ASCII-only. `internal/text` holds a port of it.
- `std.text.lower` and `upper` map case as Go's `strings.ToLower` and `ToUpper` do.
- `std.text.push_quoted` is not Go's `%q`. `internal/feature` holds a port of `strconv.Quote`, with Go's `IsPrint` tables.
- `blood lint` refuses `std.text.push_byte` of a byte it cannot prove ASCII: test `b < 128` in the same `if`.

## Processes, signals and terminals

- Spawn with `std.sys.spawn_io` and `SpawnOptions.piped()`. Command builders are free functions, such as `std.sys.arg(mut cmd, ..)`, not methods.
- `own_group = true` gives the child its own process group, and `IoChild.abort()` kills the group.
- `std.sys.Process.kill` refuses a pid of zero or less. Signalling a group, and joining an existing one, go through a small libc binding in a local FFI package.
- Never use `scope(max_concurrency = N)` for a limit read at run time: it takes only a literal, and one slow child stalls the next launch. Use a plain `scope` with a `std.sync.Semaphore`.
- Read a PTY to its end before closing it. Closing first races the hangup, and the exit status is lost.
- A struct passed as `mut` to an extern function needs `@repr(C)`. Without it the compiler says `[lower] unsupported effects` at an unrelated line.
- A plain `str` cannot cross into your own FFI. Pass a `std.ffi.CStr`.
- `std.sys.ProcSys.send_signal(pid, 0)` takes any pid and fails with the errno, as Go's `syscall.Kill` does. Its caller `needs { std.sys.ProcSys }`, which a root provides, in a package with `ffi: Ffi {}`.
- Blood has no build tags. Port a Go function split across `_linux.go` and `//go:build !linux` files as one function that branches on `std.os.linux()`, which says what the build targets, so each system keeps its Go result.
- `std.sys.Stat.mode` is the whole `st_mode`, file type bits too. `IoKind.message` and `Errno.message` are the C library's texts, and Go's are the same in lower case at their start.

## Formats

| Need | Use |
| ---- | --- |
| A typed JSON codec | `@derive(std.Json)`, with `rename`, `omit_empty`, `default`, `flatten`, `tag` and `deny_unknown_fields` |
| `json.RawMessage` | `@std.Json(raw)` on a `str` field |
| Dispatch on a key before decoding | `std.json.Cursor` |
| TOML into a typed model | `toml.json_into`, then `std.json.decode<T>`, or walk the `toml.Value` tree by hand |
| The line of a TOML key for an error | The value tree holds none. Map the key through the lossless tree of `toml.parse_cst_bytes_with`, which keeps byte spans |
| Unknown TOML keys | Walk the table's entries, which come in document order. Nothing equals `MetaData.Undecoded` |
| A Go regular expression | `pkg/regex` captures, which are leftmost-first as Go's are. Plain `regex.find` is leftmost-longest: `a\|ab` on `ab` gives `ab` |
| A fixed regular expression with no `regex` package | No check fetches one. Match it by hand, as `internal/redact` does, and compare it with Go's over random inputs. `(?i)` folds `k` to U+212A and `s` to U+017F |
| A template | No template engine exists. `http.HtmlBuf` builds escaped HTML |

## Tests

- A test that reads files needs `provide { std.sys.Host }`.
- Use `std.test.TempDir` for a temporary folder, and `std.test.expect(got, "...")` for an inline snapshot, which `blood test --update` rewrites.
- A package with no test fails `blood test`, so every package has at least one.
- A test's name in `blood test --json` is `<namespace>.<title>`.
- An apostrophe in the name of a nushell test of looprail-dev breaks its runner.

## When the compiler misleads

| It says | The cause |
| ------- | --------- |
| `[lower] rejected emit: cannot link native test` | The link failed. Run `blood build`, which gives the reason |
| `unsupported construct: provide` | A layer the `provide` block names does not exist |
| `invalid_const_expression: const bake visit limit` | A `const` over about 128 KiB. Split it at 64 KiB |
| `use_after_move … moved at expr N … at expr N` | An `errdefer` and the normal path both move the value |
| `view_escapes` on `let s: str = hay[a..b]` | The slice is a view. Add `.clone()` |

Stop and say so when the compiler crashes, or when a program gives a wrong result that the same code in Go does not. Never work around a miscompile silently.
