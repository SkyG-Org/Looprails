# The config file in Blood

This page covers `blood/internal/userconfig`, the port of `looprail/internal/userconfig`: a person's own settings in `~/.looprail/config.toml`. It reads and writes a file in the person's home, so it keeps Go's checks and Go's bytes. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What it holds

| Part | Go | Blood |
| ---- | -- | ----- |
| The keys | `Keys`, a package variable built from `feature.Flags` | A `Schema`, which `schema()` builds from `feature.flags()` and `register_flags` with more flags, as `RegisterFlags` does for a test |
| A value | `any`: a `bool`, a `string` or an `int64` | `Value`, of `Bool`, `Str` and `Int` |
| The environment | `Environment.Getenv`, a func | `Environment.vars`, a map. `process_environment` reads every variable a key names |
| A test binary | `testing.Testing()` | `Environment.test_binary`, which a test sets |
| An edit | `Update(home, func(*Editor) error)` | `update(home, [Change])`. Each `Change` is a `Set` or an `Unset`, which an `Editor` applies in order |
| A flag that is not there | `Feature` panics in a test binary | `Schema.feature` fails `NoSuchFlag`. `feature` reads it as off, as Go does outside a test |
| The move's lines | `Open(home, io.Writer)` | `open(home, mut str)` pushes them |
| A file that does not load | `Load` gives the `File` and the error | `load` fails with the `Error`, which names the file |
| An error | `*Error`, or a plain `error` | One `Error`. `is_file` says whether it is Go's `*Error`, as `errors.As` does |

## The files both builds read

| File | Format | Who reads it back |
| ---- | ------ | ----------------- |
| `~/.looprail/config.toml` | TOML, edited key by key: the person's comments, layout and order stay, and an added key or table is laid out as Go lays it out | The person, every later command of either build |
| `~/.looprail/config.lock` | Empty, under an exclusive `flock` | Every writer of either build |
| `~/.looprail/telemetry/config.json` | JSON with two-space indent and a newline: one member of each name, sorted, with `off` and `migrated` | Telemetry, and an older looprail |
| `~/.looprail/notify/config.json.migrated` | The older notify file, renamed once moved | Nobody: it is kept, never read |

- A write goes through `fsx.replace` at mode `0600`, as Go's `fsx.Replace` with no mode does. A file of mode `0400` comes back `0600` in both.
- A config file reached through a link is written where the link leads, so the link stays.
- `telemetry/config.json` is written by `std.json`: the members and values are Go's, the bytes of a number or an escape may not be. Both builds read either's file.

## Reading the file

The checks are Go's, in Go's order, with Go's texts.

1. The path is resolved through its links. A link to nothing is refused, and no file is no file.
2. The file must be a regular file. It must be the user's, open to nobody else, or owned by root and writable by nobody else, which makes it managed.
3. Its folder must be one only its owner can write, or root's.
4. The file is opened non-blocking, and the checks run again on what was opened. A FIFO, a device or a file swapped in since fails them, and the bytes are read from that descriptor.
5. At most 16 MiB is read. A larger file, or one that grows without end, is one that cannot be read, where Go reads it whole.
6. The TOML is read with Blood's `toml` as TOML 1.1, which BurntSushi v1.6 reads too. TOML 1.0 alone would refuse files Go reads. Each table and key is checked against the schema, in the sorted order Go walks a map in.

The older notify file is read only when it is a regular file, not a link, the user's, and open to nobody else. Otherwise it is ignored with Go's warning. Each older file is read to at most 64 MiB, and `mirror_telemetry` reads telemetry's only as a regular file, so a FIFO there fails the write rather than hang it.

## A file that does not load

Every protective setting is then off, as in Go: `update` skips its check, and Go's telemetry and supervisor treat a load error as off. A command that loads settings stops with exit 2 and names the file and the place, such as `~/.looprail/config.toml:1:1: invalid character at the start of a key`.

That is also what a person sees for a file Blood's `toml` refuses and Go reads: a UTF-8 byte order mark, which an editor on Windows may add, or a dotted key whose table opens again with a header. A byte order mark is named in plain words: `~/.looprail/config.toml:1:1: the file starts with a byte order mark, which looprail does not read; save it as UTF-8 without one`. Whether to skip it, as `internal/install` does, is the owner's to decide.

## Writing the file

The file is edited with `looprail.spec.migrate`'s `Doc`, the port of the editor Go's userconfig takes from `spec/migrate`. Each key is a `migrate.key` of its table and name, and each value a `migrate.Value`. Blood's `toml.edit` keeps comments too, but adds a key, a table and a line otherwise, and writes CR LF in a CR LF file, where Go writes LF. The config file is looprail's own output, which a person and the Go build read back, so its edits stay Go's.

- A string a write gives is written by the vendored `toml`, as `spec/migrate` writes every value. It escapes a backspace and a form feed as `\b` and `\f`, where Go writes `\u0008` and `\u000C`. Both builds read either back as the same string.
- `spec/migrate`'s test `the edits of a config file keep its comments and layout` checks the editor against the bytes Go's `migrate.Doc` wrote for a config file's edits.

## What is ours, and why

| Code | Why |
| ---- | --- |
| `position` | Go's own search for the line and column of a key |
| `distance`, `nearest`, `equal_fold_ascii` | Go's own edit distance, and `strings.EqualFold` against an ASCII name: only U+017F and U+212A fold into ASCII |
| `go_struct`, `go_bool`, `go_string` | How Go's `json.Unmarshal` fills the older files' structs, which decides whether a setting stays off |
| `octal4` | Go's `%04o` of a mode in an error |

The rest is std and the packages Go's imports: `std.num.parse_i64` for `config set`'s whole numbers, `std.text.is_whitespace`, `looprail.gostd`'s `trim_space` and `quote`, `looprail.spec`'s kind limits, `looprail.spec.migrate`'s editor, `looprail.notify`, `looprail.feature` and `looprail.fsx`.

## How it was checked

On 2026-12-24 a Go program outside the checkout ran Go's package on 4,800 generated cases, and a Blood program the same cases. Half are files of valid settings, half mixed.

- The files have comments, odd spacing, CR LF, byte order marks, quoted and dotted keys, inline tables, literal and multi-line strings, unknown keys and tables, wrong types, duplicates and every key at its bounds.
- Some are links, links to nothing, folders, or in an open folder, at modes from `0400` to `0644`. Some have older telemetry and notify files.
- Each case loads, reads every getter under two environments, a release and not, and runs two to six of `set`, `unset`, a list of both, `parse`, `unknown_key`, `open`, `create` and `save_theme`, each on a fresh copy.
- Each compares the values, the sources, looprail's own error texts, and the file's bytes and mode after each write.

4,765 cases gave the same lines, 6,160 successful writes among them. The 35 others are a file Blood's `toml` refuses and BurntSushi reads. 32 start with a UTF-8 byte order mark, and 3 set a key of `telemetry` or `update` with a dotted key, then open its table again with a header.

A second check the same day ran another Go program and Blood program on 26,000 cases of their own, with no case where Blood has telemetry, the update check or notifications on and Go has it off.

- Every way Go turns each one off: each variable and spelling, `DO_NOT_TRACK`, a release or not, each older file, links, FIFOs, devices, folders, `ENOTDIR`, loops and modes, each crossed with 34 environments.
- 13,000 mutated TOML and JSON files. Blood is off where Go is on for an older file that is not UTF-8 or nests deeper than `std.json` reads.
- 10,000 cases of up to nine sets and unsets, and `save_theme` and `create`, on files of every layout, some with no final newline or CR LF: 10,283 writes, with the same bytes, mode and files left as Go's. The others differ only in a syntax error's words.
- 60,000 calls of `parse_bool`, `Key.parse` and `unknown_key`, with Unicode spaces and numbers at the bounds, gave Go's answer each time.
- 600 updates of one home, half by Go's build and half by Blood's at once, lost none.

After the merge with `looprail.gostd`, the second check's runs gave the same counts again, and eight TOML 1.1 files loaded with Go's values in both builds.

The merge with `looprail.telemetry` ran telemetry's switches differential through `load`, and found an older file Go reads as off and `load` read as on: `{"off":true,"off":null}`. `go_struct` now reads as Go's `json.Unmarshal` does: a `null` leaves a `bool` or `string` field as it was and sets a `*string` to nil, and a member of the wrong kind fails the decode, even when a later member of its name has the right kind. That holds for the older notify file too.
When the copy of the editor gave way to `spec/migrate`'s, the 10,000 write cases ran again on 2026-12-24. Each of the 10,000 gave the same lines, bytes and modes as the build before the swap, and against Go the same 10,283 writes and the same differences as before.

## Traps

- `std.sys.Fs.resolve` answers a path whose last part is missing, where Go's `filepath.EvalSymlinks` fails with `ENOENT`. `lstat` what it answers.
- `std.sys.Stat` has no owner. `std.os.Fd.fstat` and `std.os.stat_bytes` give a `std.sys.CStat`, which `std.sys.stat_uid` reads.
- `(try f()) ?? x` is refused: write `(try f()).ok() ?? x`.
- `.Some(f)` and a tuple `(k, v)` move what they hold: clone a value used again after.
- A leading-dot `.Some(x)` or `.None` as the value of a `match` arm may have no type to name: write `Option.Some(x)` or `Option<T>.None`.
- A pattern holds no expression: `x is .Ok(c.1)` is refused, so compare `x.ok() == .Some(c.1)`.
- BurntSushi gives a `time.Time` for each of TOML's four date kinds, so Go's messages say `a time.Time` for a local date too.
- A struct that owns an `std.os.Fd` is a `linear struct`, released with a `match` that moves the descriptor out.
- Slicing a `str` one byte at a time traps inside a letter beyond ASCII: compare `s.byte(i)` instead.
- Sort with `Vec.sort_by`. A hand-written insertion sort of a table's keys took 40 seconds on a file of 200,000 keys, which Go reads at once.
