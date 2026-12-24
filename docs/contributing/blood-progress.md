# The progress view and the terminal text in Blood

This page covers `blood/internal/front/progress` and `blood/internal/front/term`, the ports of `looprail/internal/front/progress` and `looprail/internal/front/term`. [Porting a Go package to Blood](blood-porting.md) covers the rest of a port, [The run's model in Blood](blood-model.md) the model both read, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What each package is

- `progress` is how far a run is, from the model, the waits no event times and a time: the tree of steps and items, the place that runs now, the times finished work took and the range left. It holds numbers, never words. The Simple page and the operator say them their own way.
- `term` is the text the plain front ends print: the step table, the compact list, the operator's status line and response, the outputs, a log record's line, and the cleaning of text a run wrote. It also says whether a descriptor is a terminal.

Neither reads from a terminal or sets one raw. Go's `term` asks only `IsTerminal`, so no answer is read, no secret is typed and no terminal state needs restoring on any path.

## What a reader does instead

| Go | Blood |
| -- | ----- |
| Frames, nodes and items point at each other, and a `Node` at its `*model.Step` | A `Tree` holds each kind in a list, and they name each other by index. A node names its step by `StepRef`, a question and a wait by their index in the run |
| `Tree` holds the run | The tree holds no run. `Tree.step`, `item_of`, `request`, `wait`, `focus_of` and `design_frame` take it: the run the tree was built from. A run that changed since gives `None` where an index is gone, and never traps |
| `Snapshot` holds `*model.Run` and `*Waits` | It holds a view of each, so it ends before the run's next `apply` |
| `New(run, nil, now, o)` | `new(run, new_waits(now), now, o)`: the caller makes the waits |
| A `time.Time` that may be zero | `Option<std.time.Timestamp>`, and a duration an `i64` of nanoseconds |
| `Each(f, fn)` | `t.each(f)` gives the nodes in the order Go's calls `fn` on them |
| `Spot.St`, `Own` and `Link`, `Frame.state` | `Tree.spot_state`, `own_frame`, `spot_link` and `frame_state` |
| `*ui.Out` nil for plain | `ui.Out {}` |
| `Painter(o)` returns a function | `painter(o)` returns a `Painter`, whose `paint` is that function |
| `[]*model.Step` | `Shown`: a view of a list of steps and the indices drawn. `steps_of` gives the run's own, and `shown` all of a list, with no copy of a step |
| The maps `Marks` and `StateSymbols` | `mark_of` and `state_symbol` |
| `IsTerminal(*os.File)` | `is_terminal(fd)`, `std.sys.Stdio.is_tty` |

## What is ours

- Go's `frame` and `fill` recurse over the looprail steps, as do `walk`, `Locate`, `Each` and `leftBeside`. Blood builds a tree's frames from the top with a stack of its own, then settles each frame's states after the frames under it, which come after it in the list. The walks use stacks too, and a design nested 3,000 deep builds, as a test holds.
- Go scans every request and wait for each step and item, every design step for each frame and every earlier step for each pass. Blood indexes each once per tree in a `Lists`, by name, in Go's order.
- `loopless` drops what Go's `@\d+` matches by hand: an `@` and ASCII digits, where a regex's `\d` may take other digits.
- `ZERO` stands for Go's zero time inside the package, before every time an event holds. `std.i64.saturating_sub` is Go's `Sub`, `wrapping_add` and `wrapping_sub` Go's duration sums, and `looprail.gostd.duration_round` Go's `Duration.Round`.
- `term`'s inks are the output package's codes less the reset the vendored `terminal` encoder opens each SGR with. With the reset, active then bold would draw a running step bold and not active: the second code would undo the first's colour.
- `clean` drops what `looprail.gostd.is_control`, Go's `unicode.IsControl`, finds: C0, DEL and C1. `wrap`, `fit` and `split_chars` count and cut characters as Go's do, and `looprail.gostd.trim_right` is Go's `strings.TrimRight`.
- `tokens_text` is `protocol/events`' `tokens_text`, less its `-` for none.

## Text from a run on a terminal

Text a run carries reaches the terminal: step names, titles, item labels, questions, log lines and the operator's words, written by authors and agents. Blood neutralises exactly what Go does, no more and no less, so a terminal shows the same bytes.

- `clean` turns tabs and newlines into spaces and drops every other control character, ESC among them, in `cut`, `clean_lines`, a note, a status line's headline and the text of each section of `response_lines`.
- Go passes the rest raw. A step's input that holds `\e]0;owned\a` sets the terminal's title in both builds, and a CSI sequence there moves the cursor. Fix it in Go first, under an issue, then port the fix.
- The test `text a run wrote reaches the terminal raw where Go's does` holds each raw field below, so a fix changes it on purpose.
- `progress` writes no text. Its labels and names are the model's.

| Go, in `looprail/internal/front/term` | What it writes raw |
| ------------------------------------- | ------------------ |
| `term.go:55`, `:75` | A step's name and failover, in the table's and `compact`'s step cell |
| `table.go:197`, `:199`, `:329` | A step's brief, as text and inside the OSC 8 link |
| `table.go:206`, `:211`, `:235` | A step's output, waiting text, model and input, clipped but not cleaned |
| `table.go:219`, `:353` | A step's status, beside its mark |
| `table.go:222` | A wait's description |
| `table.go:355`, `:358` | `compact`'s model and waiting text |
| `table.go:281`, `:283` | A status update's confidence, in `estimate`, `status_text` and `status_line` |
| `operator.go:57`, `:65`, `:69`, `:74` | A fix step's script, commands, brief and verify commands |
| `operator.go:42`, `:54` | A response's confidence and a fix step's kind, in the labels of `response_lines`, whose texts are cleaned |
| `outputs.go:48`, `:53`, `:55` | An output's name, and its whole value under the table |
| `model.go:80` | A log record's step, source, kind and first line of text, in `record_line` |
| `model.go:92`, `:98` | The first line of what happened, and the recommended choice, in `response_line` |

## What differs from Go

- A list's value in an item's `raw`, and `value_text` of a value that is no string, are written by `std.json`: members in the order the value holds them, and `<`, `>` and `&` as they are. Go's `json.Marshal` sorts the members and escapes them. The labels both read from them are the same.
- A table or `compact` cell that holds a control character or an escape sequence is measured by `ui.width`, which strips every sequence the vendored `ansi` scanner finds, OSC and C1 CSI too. Go's strips only `ESC [` sequences. The columns' padding then differs, and so may the clip the width loop picks. The bytes of every cell are Go's.
- A cell is measured by `std.text`'s widths, as [Blood's terminal output beside Go's](blood-ui.md) says. A keycap such as `1️⃣`, a pictograph with VS15 such as `⌚︎`, and a skin tone after a pictograph shown as text by default, such as `☝🏻`, take 2 columns where Go's take 1. A column that holds one is padded one wider.
- The codes on 256 colours are the encoder's nearest, as [Blood's terminal output beside Go's](blood-ui.md) says. On 16 colours and true colour the inks equal Go's.
- Go's test pins that each ink paints as the output package draws. Blood's pins the output package's code less its reset.
- A time std cannot read, outside the years 1678 to 2261, is placed by its year in `progress`, as the model places it, and shows as not started, `-`, in `term`.
- `record_line` writes the time of day in the zone `std.time.local` reads, and in UTC when it reads none, where Go's reads `TZ`.
- `outputs` and `response_lines` give an empty `Vec` where Go gives nil.

## How parity was checked

On 2026-12-24 a throwaway Go test in each package, put in through `go test -overlay`, folded each stream into the model and dumped both packages after every event. A Blood binary in a scratch copy of the workspace dumped the same, and a script compared the two as JSON values.

- The streams were the 22 files `rg -l '"event":' looprail --glob '*.jsonl' --glob '*.golden*'` finds, 1,433 events, and 800 generated ones, 19,518 events. Each line holds the time it is read at.
- A generated run nests looprail steps in for_each steps, sends gates back with and without resetting the steps between, and opens questions, waits and operator responses. Its texts hold wide, combining and emoji characters, and 600 of the runs control characters and escape sequences.
- After each event `progress` was read twice: with waits observed live since the first event, and with fresh waits, a pin on two events of three and `ended` on one of seven. Each read dumps the tree, the leaves, the focus, the progress, the timing, both estimates and the waits' answers.
- `term` drew the table at widths 0, 40, 80, 120 and 200, plain, on 16 colours, on true colour with emoji, dark and light, and with emoji alone. It also drew the compact list, status lines, outputs, responses, labels, marks, cuts, cleans and wraps.

### What it found

- `progress` equalled Go's after every one of the 20,951 events, both reads, but for `raw`'s JSON spelling. Both decoders refused the same lines of the recorded streams.
- `term` equalled Go's byte for byte in every text but the outputs' JSON spelling and the tables that hold a control character, 29,320 of 439,971 tables, 6.7 %. Each of those differs in its padding or its clip alone.
- The 200 runs with no control character drew every table equal to Go's. Their texts held no keycap, VS15 or skin tone on a text pictograph, which pad otherwise, as above.

### The review's own run

A review on 2026-12-24 wrote its own Go program and generator, and dumped both packages after every event, with live, cloned and pinned, and recorded waits whose spans reach the bounds of an `i64`.

- The 22 recorded streams, 1,433 events, and 110 generated runs with no control character, 4,905 events, equalled Go's in every reading, once the 256-colour codes and the members' order in `raw` were set aside.
- In 60 runs with control characters, 2,684 events, only the tables and `compact` differed: in padding, or in the clip the width loop picks.
- 30 runs with times at 1678, 2261 and 1970, 1,295 events, equalled Go's. 40 runs with times of the years 1 and 9999 differed only where a time std cannot read is placed.
- It found `looprail.text.elapsed` trapping on times further apart than a duration holds, and `duration_round` trapping near the bounds. Both saturate now, as Go's do.
- A snapshot and its readings of a for_each looprail step of 5,000 to 40,000 items took 33, 75, 158 and 357 ms: linear. A design 500 to 4,000 deep took 4, 12, 65 and 222 ms, the square of the depth, as each frame's names and each leaf's way down are as long as the depth, in Go too.

### What it costs

A snapshot costs time linear in the run's steps, items, requests and waits, and `within` costs the spans it reads for each pass and item, as Go's does. Two tests hold the allocations of a snapshot in line with the run's width and its items.

| Stream | Blood | Go |
| ------ | ----- | -- |
| The 6,956 events of 300 generated runs: a snapshot and all its readings after each | 40 ms | 89 ms |
| 2,000 items of one step, a snapshot after each of 4,004 events | 3.6 s | 10.4 s |
| 4,000 items of one step, a snapshot after each of 8,004 events | 16.0 s | 53.7 s |

## Traps

- A struct with a `view` field and any field that does not copy, returned from a function, cannot be put in another struct: `moved_read_param` names the lender. So `Tree` holds no view, and a `Snapshot` cannot be a field.
- Reading a struct's `view` field while writing its other fields fails as `LenderKilled`. Pass the view as a parameter instead.
- `Vec<view T>.push` of a view is refused as `convention_mismatch`. Keep a view of the whole list and the indices, as `Shown` does.
- A function returning `[u64] from { l }` cannot return a literal `[]`: keep an empty list in the struct and return a view of it.
- The structure census finds a copy in a chain of `==` and `||` of the same shape as another package's, by its expressions alone. Split it, as `live` and `settled_state` are.
- `go test -overlay` takes `{"Replace": {"<path in the package>": "<file>"}}`. Any other key is ignored without a word, and the test does not run.
