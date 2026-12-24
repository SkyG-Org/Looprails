# looprail migrate in Blood

This page covers `blood/internal/spec/migrate`, the Blood port of `looprail/internal/spec/migrate`, which rewrites a looprail file to a later spec version as text edits that keep the author's comments and layout. It says how the port finds and edits each key, which code is its own and why, how parity with Go was proven, and what still differs. [Porting a Go package to Blood](blood-porting.md) covers what every port follows.

## How it reads a file

A migrated file is the author's file, so the port makes the same edits as Go for the same input, and writes each value as Blood's libraries write it. Go scans the text itself for the byte range of each key. The port takes those ranges from Blood's readers where they give them.

| Go | Blood |
| -- | ----- |
| BurntSushi/toml decodes a TOML file's values | `spec/tomldoc`'s `parse`, on the vendored `toml`, which also gives the syntax error |
| `tomlScan` finds each key, value, comma and line | The lossless tree of the vendored `toml`, `parse_cst_bytes_with`, walked in Go's order into Go's nodes, defs, lists and sections |
| `encoding/json` with `UseNumber` decodes a JSON file | `std.json.Value`: a number is an `Int` when `parse_i64` reads it, else a `Float` |
| `jsonScan` finds each key of a JSON file | A port of `jsonScan`, since `std.json` gives no byte positions |
| `node`, `def`, `list` and `section` point at each other | `Tree` holds each in a `Vec`, and they refer to each other by index |
| `Key` is a `[]any` of strings and ints | `Key` is a list of `Seg`s, a `Name` or an `Index` |
| A value is an `any` | A `Value`, which tells Go's decoded `map`, written with its keys sorted, from Go's `Table`, which keeps its order, and a nil `[]any` from an empty one |

## The code that stays its own

The governing rule takes Blood's libraries as they are. This code has no library to take, or must write Go's bytes into the author's file.

| Code | Why |
| ---- | --- |
| The edits of `doc.blood`: set, rename, remove, insert a table | They are looprail's own logic, ported from Go line by line |
| `toml_text` | It writes a value on one line as Go's `tomlValue` does. Keys and strings are the vendored `toml`'s `is_valid_bare_key` and `format_toml_string`, and a float is `spec/schema`'s `format_g`, as `toml` exposes no writer of one |
| `json_text` and `Layout` | They lay a value out as the file around it is laid out, Go's `jsonLayout`. Strings and floats are `std.json`'s |
| The JSON scan of `scan.blood` | `std.json` gives no byte positions |
| `unified_diff` | std has no diff, and the plan's diff is shown to the author |
| `FileJson`, `ChangeJson` and `ResultJson` | `Change` holds its `Key`, which the JSON leaves out, so `File.json` derives `std.Json` on a copy of each, with `omit_empty` for Go's `omitempty` |
| The fixed patterns of `shell-boolean` | They run on the vendored `regex`, with Go's `\s` and `\w` spelled as Go reads them, ASCII alone and `\s` without the vertical tab |
| `git_state_in` | It runs git through `std.sys.command`, in an environment a test gives it |

`Fix` names its places and its change as a `Finder` and an `Applier`, which `Fix.places` and `Fix.run` dispatch on, since Blood stores no closure. `write_with` and `git_state_in` take the environment git runs in, so a test hands them `gittest.env()`.

## How parity was proven

`godump_tests.blood` runs Go's own package with `go test -overlay`, which lays `testdata/godump_test.go` into `looprail/internal/spec/migrate` for that run alone. It writes Go's answers into the test's temp folder, and the test holds this package to each one. Nothing under `looprail/` changes.

- The texts are the 139 files of the Go package's `testdata`, the 8 TOML and JSON blocks of the migration guides, and the repo's 57 looprails as they are and with `spec_version` set to `0.10.0` and to `1.0.0`. Six templates reach each fix in each TOML shape, and eight probes show where the readers differ.
- From those, 1,020 variants are generated with a fixed seed: comments at the end of lines and on their own, CRLF, indentation and tabs, quoted keys, blank lines, trailing spaces, no final newline, wider spacing, JSON on one line, and a byte order mark now and then.
- For each of the 1,352 texts, the test compares the verdict, every node of the scan with the spans of its defs, and the migration's bytes, changes, places left by hand, errors and diff. It also compares each of the 12 fixes run alone, 17,264 runs in all, and 10,624 generated edits.
- It plans 24 targets, 208 files in all: the corpus folders of Go's tests, the repo's looprail folders, a file and a missing path, each toward 1.0.0 and toward this looprail's version. It compares each file's status, versions, hops, steps that run it, changes, errors, reason, text and diff, and the step paths.
- It compares each rewritten file's load errors too: this package's must be Go's in order, less those of a rule of a loader batch not landed on its base, which `unlanded_rules` lists. An error of the system may differ in case, and Blood's may add one that reads an output of a human or wait step, as the next section says.
- After batch B4 landed, on 2026-12-24, the test passed again with B4's errors held to Go's: `brief-read`, the state and the references.
- On 2026-12-24, 1,164 texts gave Go's answer whole, 24 of them a refusal on both sides. 118 gave it up to a generated edit Go makes and Blood refuses, and 20 up to a generated edit that writes a float or U+2028 into JSON. The other 50, 45 with a byte order mark and five probes, are differences of the next section, which the test names and requires.
- A reviewer's own generator, seed 424242, ran 3,013 texts through all 12 fixes, alone and together, 43,864 runs. Every run gave Go's answer but the 56 of one difference: a fix that names an agent in a file whose `agents` is an inline table.

## Where it differs from Go

Every migration of every text both read gave Go's bytes, changes and errors. What differs is what the readers take, and the texts of their errors.

- A TOML file that starts with a byte order mark is refused. BurntSushi skips the mark, but Go's scan then finds no key, and its first edit breaks the file.
- A TOML file that BurntSushi reads and the TOML specification forbids is refused, as [Blood's TOML and JSON beside Go's](blood-toml.md) lists. The probes show a dotted key that extends an inline table, a key set twice and a value nested 65 deep.
- An edit that adds a `[table]` header under a key whose value is an inline table fails with `the edit would break the file`, and leaves the file as it was. Go writes the header, which BurntSushi reads and TOML forbids.
- So `agent-named`, in a file whose `agents` is an inline table, writes the new agent inside its braces, as `code = { lifetime = "step", llm = [...] }`. Go writes `[agents.code]` and `[[agents.code.llm]]` after it. An author sees this.
- A value a fix writes is written by Blood's libraries. A TOML string escapes a backspace and a form feed as `\b` and `\f`, where Go writes `\u0008` and `\u000C`. In JSON a float such as 3 reads `3.0`, and U+2028 and U+2029 stay as they are, where Go escapes them.
- A JSON file that starts with a byte order mark is refused, as Go's is, with `the file starts with a byte order mark`.
- A JSON file nested deeper than 128 levels is refused, as `std.json` reads at most that. So is text after the object, which Go's decoder leaves unread when it is a closing bracket, and a file that is not UTF-8, which Go reads with U+FFFD.
- A file that does not read, or an edit that would break it, says why in the words of Blood's readers, after Go's `name: ` and `the edit would break the file: `.
- A rename of the top of the file fails, where Go's panics.
- A plan reads a file only when it is a regular file of at most 64 MiB, so a FIFO fails where Go's `os.ReadFile` waits. An error of the system reads as `spec.io_text` writes it, with the C library's words, which Go's has in lower case.
- A plan's default base, and the absolute paths it tells files apart by, start from `std.sys.Fs.resolve(".")`, the real path of the working folder, where Go's start from `Getwd`.
- A date value that a fix would write is refused as `time.Time`, as Go's is, and reaches `spec/schema` as its text, as the spec gives it. A float JSON cannot write fails with `json: unsupported value:`, without the wrapper Go's encoder adds.
- `load_errors` loads the migrated file with Blood's `spec.parse`, whose batches B6 and B8 are stubs on this base. It misses B6's `human-*` and `wait-*`, and B8's `spec-since`. So a plan to an older target, such as `--to 1.0.0` of a file with a wait step, can give no load errors and `mends`, where Go's would not.
- Until B6 lands, a human or wait step has no outputs, so a file that reads one, as `{{ steps.approve.outputs.answer }}`, gets a `no-such-output` load error Go's does not give. The tests set such an error aside by name, in `b6_output` of `v1_0_0_tests.blood`.
- Nothing is swapped when a batch lands. Its rules then leave `unlanded_rules` in `godump_tests.blood`, B6 deletes `b6_output` and its uses, and the tests hold the load errors to Go's.

## The config file's editor

`internal/userconfig` edits a person's config file with this package's `Doc`, as Go's userconfig does with `migrate.Doc`. The test `the edits of a config file keep its comments and layout` holds the editor to the bytes Go's wrote for a config file's edits, and [The config file in Blood](blood-userconfig.md) says how its writes were checked against Go.

## Traps

- A local named `looprail` hides the namespace: `looprail.spec.KIND_LOOPRAIL` then reads a field of the local, and the compiler says `unknown_field`. A local named as a function of the package, such as `path`, hides the function too.
- A type of the package named `Result` hides the prelude's: write `std.Result<T, E>` for a `try`'s result.
- `catch { T { .. } as e => … }` does not parse. Bind `let r = try f()`, then `match r`.
- `for x in f()` borrows the call's result too: pushing `x` into a list that outlives the loop needs `x.clone()`, or `view_escapes` refuses it. A list literal of `str` locals, such as `["step", name]`, moves them: write `name.clone()`.
- `regex.Span` has `lo` and `hi`, not `start` and `end`. `std.sys.Fs` has no chmod of a path: open the file or folder and call `std.sys.set_file_mode` on the descriptor.
- A function with neither `pub` nor `priv` is reachable from another package, as `spec/schema`'s writers of Go's JSON are from this one.
- A Go test laid in by `go test -overlay` reads a Go package from the inside, its unexported names too, and leaves `looprail/` as it is. Its `Replace` map takes absolute paths. A Go string must spell a byte order mark as `\xef\xbb\xbf`: the compiler refuses the mark as a byte, and `﻿` too.
