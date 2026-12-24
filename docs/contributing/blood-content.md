# A run's content and live lines in Blood

This page covers `blood/internal/front/content` and `blood/internal/front/live`, the ports of the Go packages through which every front end reads what a run's events point to and makes live lines of its log records. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What they read

Neither package writes a file. `content` reads a run folder that either build wrote, through `run/logs` and `run/operator`, which read Go's files and Blood's alike, as [The run folder's logs in Blood](blood-logs.md) and [The operator folder in Blood](blood-operator.md) say. It reads `state.json`, `output.log`, `start-state.json`, a step's brief and its files itself.

- What it hands a front end is already hidden: the run's secrets were hidden when those files were written, and `content` reads no file beside them. An error names a path and the system's or `std.json`'s words, never the text of a file.
- A `Record`'s data is the text of its line, as `run/logs` keeps it, so data nested deeper than 128 levels reaches the caller whole. `content` encodes no record again.
- `start_state` hands over the file's JSON text, checked to 10,000 levels as Go's decoder reads it, so none of the state is lost to `std.json`'s 128.

## What stays in the run folder

A client names the path it reads, so keep these rules in any change, and the test `no path reads outside the run folder`, which tries each.

- A path is refused as `Outside` when it is empty, absolute, or leaves the run folder once cleaned, as in Go.
- `open_at` opens the run folder, then each name of the path from the folder before it with `O_NOFOLLOW`, and the last without blocking. No link is followed, so nothing swapped in between a check and the open can lead out. A link is refused as `Outside`, even one that points back in: no run folder holds one.
- A FIFO, a device or a socket is refused as `not a regular file`, so no read waits on one. A path with a NUL is refused before any open.
- `step_records`, `follow_step`, `note`, `turn_lines` and `transcript` check their folder with `open_at`, then `run/logs` and `run/operator` read it by its path. `run/logs` follows no link at any time. `run/operator` would follow a link swapped in for the operator folder after the check, a race only a writer of the run folder can run.
- A hard link to a file outside is a file of the run folder, and is read, as in Go: nothing tells it from one.

Go's `content` follows each link out, so it reads any file a link in the run folder names, and its reads of a FIFO wait for ever.

## What differs from Go

- A `Reader` is a plain value, and `move_to` is Go's `Move`. Go's locks its folder, so a move may run beside a read: a Blood caller that moves a reader another task reads holds it in a `std.sync.Mutex`.
- Each read needs `std.os.Libc`, for `open_at`, so the package declares `ffi: Ffi {}` and a test provides `std.os.Libc`.
- `follow_step` and `follow_run` give a `Follow`, whose `last` holds the records Go returns first. Its `run` sends the later ones into a channel until a token is cancelled, then closes it, on the task that made it, as `logs.Following` runs. `poll` takes one look.
- `follow_output` gives an `OutputFollow`, a linear value that holds the file open as Go's goroutine does. Its `run` sends each piece until a token is cancelled or a read fails, and `read` takes one piece. `close` closes the file.
- An error is an `Error`, whose `kind` stands for `ErrOutside`, `ErrGone`, `ErrNoNote` or `logs.ErrCursor`. Its text is Go's but where Go's `%q` quotes a path, which `std.text.push_quoted` quotes, with `\0` for a NUL. A file's error is in `std`'s words, such as `<path>: No such file or directory`, and a JSON error in `std.json`'s.
- `start_state` returns the state's JSON text, `{}` for a file that holds `null`. Go returns a map, which drops a repeated key but its last; the text keeps both, in the file's order. The engine never reads the file back and writes no repeated key, so only a file edited by hand shows it.
- `start_state` takes a number past a float's range, such as `1e999`, which Go's decoder refuses. Neither build writes one.
- Go names `logs.Record`, `Query`, `Filter` and `Page` again as `Record`, `TrailQuery`, `TrailFilter` and `TrailPage`. Blood has no plain alias, so a front end names `run/logs`' types, and `record_id` is Go's `RecordID`.
- An offset or a count of bytes is a `u64`, so none is negative. Go's `OutputRange` and `OutputTail` panic on a negative count.
- `project` reads `state.json` through `rundir_surface.blood` until `run/rundir` is ported. It takes the last member named `project` in any case, as Go's decoder does, and checks no other member.
- `live.of` answers an `Option` of a `Line`, where Go's `Of` answers a kind, a text and whether the record stands for a line.
- `live.tail` keeps no part of a character it would cut, so it may keep up to three bytes fewer than `TEXT_BOUND`. Go's `Tail` cuts at a byte and may keep the end of one.
- `live` uses `internal/text` for Go's `strings.TrimSpace`, which `std`'s `trim` is not, though Go's `live` imports no `internal/text`.

## What is ours, and why

- `absolute` and `getwd` port Go's `filepath.Abs` and `os.Getwd`, which keeps `$PWD` when it names the working folder: `std.sys.cwd` needs a service the host does not provide. `operator`, `procgroup`, `procpty` and `nixshell` each hold the same port.
- `join` is `std.path.normalize` of `std.path.join`, as every path it joins is relative: an absolute one would replace the first. A session and a turn number are read with `std.num.parse_i64`, which reads as Go's `strconv.Atoi` does.
- `open_at` is the walk above: `std` has no open that stays beneath a folder.
- `Follow.run` loops over `logs.Following.poll`, as `logs.Following.run` does, to drop the records the follow began with. `send` waits on a full channel with `try_send`, as `Channel.send` wakes on no cancel. It waits on the token between tries, from 1 ms doubling to 50 ms, so a slow reader costs no CPU and a cancel ends the wait at once.
- `rundir_read_project` is the surface above, to swap for `looprail.run.rundir.read` when that package lands.

## How parity was checked

On 2026-12-24 a review ran the dev shell's Go `looprail` on three demo looprails of `internal/cli/testdata/demo`, `foreach`, `state` and `wave`. A throwaway Go program, built into the module with `go build -overlay`, gave two of them an operator folder. A script made 34 more folders from them: `state.json` and `start-state.json` of every JSON kind, broken, repeated, deep, with a secret, and log lines nested 130 to 10,050 levels. One more holds links out at every level, a FIFO and a hard link.

- 296,300 generated cases called each `Reader` method with each path the events name, mutated by `..` in every place, `./`, `//`, a leading `/`, a NUL, backslashes, and signs, zeros and huge numbers in a session or a turn. 14,325 more paged the trail from real record IDs, and 93 followed a step, the run or an `output.log` while a record or bytes were appended.
- The Go program ran the real packages and a Blood program these, each on its own copy. Outside the folder with links, results, records, IDs, live lines and error kinds were the same but for `1e999` above. Each error text of the packages' own was the same, and the rest differed only in the system's and `std.json`'s words.
- In the folder with links, Go read the file, folder, log, operator folder or nested run each link named, and hung on the FIFO. Blood refused each and gave none of the outside text. Blood read nothing that Go refused, but for `1e999`.
- `run/logs` read a cursor whose time is `""` as the zero time, where Go refuses it, and kept a line nested past 10,000 levels, which Go skips. Both are fixed in `run/logs`, with a test each.

## Traps this port met

- `std.sys.Fs.read_at` with a length past what the kernel takes, such as `std.u64.MAX`, fails `Invalid argument`: read in chunks.
- `open_dir_at_nofollow` of a link fails `ENOTDIR` on Linux, not `ELOOP`: `lstat` the name to tell a link from a file.
- A `priv fn` is private to its file: a method another file of the package calls is a bare `fn`.
- `provide { std.os.Libc }` in a test is refused unless `package.blood` declares `ffi: Ffi {}`.
- `test` is a word of Blood, so a local named `test` is a `syntax_error`: write `r#test` or another name.
- `std.path` has no `basename`: `looprail.fsx.base_of` is Go's `filepath.Base`.
- A string `for` element is a borrow: a struct field set from it needs `.clone()`, or `view_escapes` names the loop.
