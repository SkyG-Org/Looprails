# The run folder's logs in Blood

This page covers `blood/internal/run/logs`, the port of `looprail/internal/run/logs`: the JSONL records under a run folder's `logs/`. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) links here.

## The files

Blood writes the files Go writes, and reads the files Go writes.

- The layout is Go's: `logs/<session>/<producer>/<number>.jsonl`, with `0001` sessions, `000001.jsonl` files and producer folders named `looprail`, `operator`, `<step>~<loop>` and `<step>~<loop>~<item>`. A step's name is escaped as Go's `url.PathEscape` escapes it, by a port in `writer.blood`, as no `std.enc.PercentSet` keeps Go's bytes. `std.enc.percent_decode_bytes` reads it back.
- Each line is one record with Go's twelve keys, in Go's order, and `loop_path` only from a reader. A time is RFC 3339 in UTC with the fraction Go's `RFC3339Nano` writes.
- Seq, sessions, blocks, the line and byte caps, the chunks of a thought, a message or a failed output, and the held-back tail are Go's rules, line for line.
- The readers nest run folders, prefix steps, order records and page searches as Go does. An ID is Go's: base64 of the JSON of the time, seq and step, so a cursor of either reads in the other.

### How parity was checked

A throwaway Go program outside the checkout ran a copy of Go's package, and a Blood program ran this one, over the same 300 random scripts of writes. Each script opens up to seven sessions in the run folder and in nested run folders, with small caps and chunks, and up to 45 writes, starts, thoughts, messages, outputs, hides and closes. Its texts hold the secret, split and whole, multibyte characters, controls and U+2028.

- Both wrote the same records, field for field, less the time, in the same producer folders and in the same order within each: 24,115 records.
- Go and Blood each read both folders, Go's and Blood's: six tails, eight filters searched page by page with a count, around three records and after the oldest, three bad cursors and a follower. They gave the same records, IDs, cursors, counts and error texts: 217,798 reads, none different.

A review then ran the real Go package, through `go build -overlay`, against Blood on run folders the dev shell's Go looprail wrote for four demo looprails, with a Blood session and a Go session added after. All reads, cursors and error texts agreed over 25,000 records, and the hiding of data spelt with escapes, surrogate pairs, quotes and deep nesting agreed with Go's but for the two cases below.

## What differs from Go

- A Writer holds no pointer to its Log: each method that writes takes the Log it came from, and does nothing for another. Blood 0.0.20 cannot push a struct that holds a view into a `Vec`, and the engine keeps writers in lists.
- `none()` is Go's nil Log and `Writer.none()` its nil Writer. Both write nothing.
- A hide is a `Hide` value, redact's `Replacer` of the run's own secrets and, with `looks`, `redact.looks`, where Go takes any function.
- Go's observe function is a queue. With observe on, the Log keeps each record in seq order until `observed` takes them, and `observe(log, false)` drops the ones not taken.
- A thought or message flushes by time at `tick`, which the run calls every so often, or at its next piece once its wait passed. Go's timer fires on its own after its two seconds, so with no `tick` a quiet agent's text waits for the block's end.
- `follow` gives a `Following`, whose `run` sends into a channel until a token is cancelled, then closes it. It runs on the task that made it, as Blood moves no `Following` into a fork, and another task reads the channel.
- `output` takes the bytes of the output, and `output_file` a path, where Go takes an `io.Reader`. A byte that is no character reads as U+FFFD for each maximal bad sequence, where Go writes one for each bad byte.
- Each line is appended by opening the file, writing and closing it, where Go keeps the file open. On the bench fixture both write about 400,000 lines a second.
- The JSON is `std.json`'s: no HTML escapes, and U+2028 and U+2029 as they are. An entry's data is the caller's JSON text, kept in its member order when hidden, where Go writes a hidden map's keys sorted. So a file reaches its byte cap at other records than Go's, with the same records in the same order.
- `close` flushes the producers in the order they were first written. Go flushes them in a map's random order, so the last seqs of a session differ from run to run of Go itself.
- A line is read with `std.json`, which refuses `null` for a field Go leaves as it was, a repeated key and a key in another case, and a time outside 1677 to 2262. A line with no time keeps Go's zero time.
- `std.json` reads and writes no value nested deeper than 128 levels, and Go writes data up to 10,000 deep. So `value_end` in `reader.blood` checks such data with a stack of its own, the writer puts it in the line, and the readers keep its line. A `Record` that `std.json.encode` writes elsewhere shows such data as `null`.
- As Go's decoder, a reader skips a line nested deeper than 10,000 levels, its own object one of them, and an ID whose time is `""` is a bad cursor. An ID with no time, or a null one, is Go's zero time.
- The readers follow no link: a nested run folder that is a link is not read, and a log file that is a link fails the read, where Go's follow both out of the run folder. A FIFO reads as empty, where Go's waits on it.
- Hidden data keeps the caller's text but for the strings hide changed. Two keys that hide to the same text stay two, where Go keeps one of them at random. A lone surrogate such as `\ud800` stays as it is, where Go writes `\ufffd`.
- A relative run folder is joined to the real path of the folder looprail runs in, its links resolved, where Go's `filepath.Abs` keeps `$PWD`.
- A file error reads `logs: <path>: <why>`, in the C library's words, where Go's names the call, as `logs: open <path>: no such file or directory`. Data that is not JSON fails the Log with `logs: data is not JSON`, and `Writer.record` keeps no error.
- `Options` and `ReadOptions` are structs with Go's unexported test options as fields. `TaskData` wraps a `bgtask.Update`, and an integer or boolean that Go omits at zero is an `Option`.

## Traps

- `Vec.push` of a struct that holds a `view` field is refused at lowering with `BorrowedReturn: function returns a borrowed register as owned (std.Vec.push)`, though `blood check` passes.
- A `Mutex.with` block that reaches `std.sys.Fs` or `std.sys.Clock` and reads a struct that holds a view is refused as `block_expand ... ambient services`. Pass plain values to a named function that locks.
- A `Mutex.with` block that moves or changes a local of its caller is refused as `block_expand ... changes the caller's locals`. Do the work in a named function that takes the state as `mut`, and return what the caller needs.
- A `fork` only reads what it captures: a `mut` call on a local is `worker_violation`, and so is a `move` of a local that is not `Copy`. Run such a value on the task that owns it, and fork the other side.
- A test of something timed provides `std.sys.Clock.Test` in a block nested inside `std.sys.Host`, and moves time with `std.sys.Clock.Test.advance`, as the test of a timed flush does.
- `std.json` writes U+2028 as it is, so a reader of Blood's JSONL splits lines at `\n` alone: Python's `str.splitlines` also splits there.
- `std.json.encode` writes a `raw` field that it cannot read back, such as one nested deeper than 128 levels, as `null`, with no error.
