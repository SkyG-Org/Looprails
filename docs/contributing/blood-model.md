# The run's model in Blood

This page covers `blood/internal/front/model`, the port of `looprail/internal/front/model`: the state every front end shows, which folds the `--std` events into a model of the run. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What a front end does instead

Go's `Run` is mutated under its caller's lock, handed around by pointer, and cloned for a reader. Blood's is a plain value with methods, and holds no lock. Each front-end batch keeps these rules.

| Go | Blood |
| -- | ----- |
| `m.Apply(ev)` with any event value or pointer, under the front end's lock | `m.apply(line_value)` or `m.apply_line(line)`, on a `mut` Run. A front end that shares the model between tasks keeps it in a `std.sync.Mutex<Run>` and locks it in free functions, as `internal/memo` does |
| `m.Clone()`, which shares the values it got from events | The built-in `m.clone()`, a deep copy |
| `m.Step(name)`, `m.Request(id)`, `m.RunState(key)` and `m.WaitOf(..)` hand out a pointer that stays valid | Each lends a view that ends before the next `apply`. Keep the step's name, the request's id or the state's key, and look it up again |
| `m.Executions(path)` returns pointers | It returns copies of the steps, which cost each step's items: 0.7 ms for one of 10,000. A screen that redraws on every event reads `m.steps` of that path, whose views cost nothing |
| A `*time.Time` | The event's RFC 3339 text, `Option<str>`. `time_of` reads it as a `std.time.Timestamp` |
| A `time.Duration`, and a `now time.Time` | An `i64` of nanoseconds, and a `std.time.Timestamp`. `SECOND`, `MINUTE` and `HOUR` name the units |
| `w.Left(now)` returns a duration and a bool | `w.left(now)` returns an `Option<i64>` |
| `s.Backs()` returns two values | `s.backs()` returns a tuple |
| `WaitSettings` returns `[][2]string`, nil for none | `wait_settings` returns a `Vec<(str, str)>`, empty for none |
| `Behind` takes `m.Loops()` | `behind` takes `m.loops()`, a `Map<str, i64>` |
| `ShownName` passes a closure to `events.ShownName` | `shown_name` passes the closure literal to `looprail.protocol.events.shown_name`. Nothing stores one |

## What is ours

The package keeps custom code where std and the vendored packages give no equal of Go's results.

- Go's seven regular expressions are matched by hand: `path_of`, `loop_seg`, the heading marks and the ellipsis at a title's end, the issue reference and the words around it, and `inputs.<name>`. Each is small, fixed and must give Go's spans, as `internal/redact` does for its own, and the differential holds them to Go's.
- The vendored `regex` could match them, but nothing could keep a compiled pattern: `path_of`, `behind` and `short` are free functions, and a front end calls `short` for every row it draws. Compiling one costs about 23 µs, so a redraw of 10,000 rows would cost about 0.7 s.
- `short` writes a number of an item's value with `looprail.gostd.format_g`, Go's `fmt.Sprint` of a float64, the one `askhuman`, `systemone`, `spec/schema` and `spec/tmpl` call too.
- Go's `\s` and `\d` in those expressions are `std.text.is_ascii_space` and `std.text.is_ascii_digit`, which take the same bytes.
- `times.blood` compares two times as instants and saturates a duration as Go's `time.Sub` does.
- `wait_time` rounds a duration to the second as Go's `Duration.Round` does, and `duration` repeats Go's float arithmetic of `Minutes` and `Hours`.
- A short label reads its JSON through `std.json.Doc` at Go's depth of 10,000, and refuses a number past a float64's range, as Go's `json.Unmarshal` into `any` does.

## Folding in linear time

No walk recurses over its input. Folding an event costs what Go's does, but a step's items are found by a binary search, where Go scans them: they stay sorted by index, as Go keeps them.

An item that comes before items the step already holds is inserted among them, so items that come in reverse order cost time quadratic in a step's items in both builds. Blood's cost is about four times Go's there, since it moves whole items where Go moves pointers. The engine starts items in index order, so a run sends them nearly in order.

The checks of what an event changes scan the open requests and waits, as Go's do. A run with many open waits costs more per event in both builds.

## What differs from Go

- Two times are equal, or ordered, as the instants `std.time.parse_rfc3339` reads. std reads the years 1678 to 2261, and a time outside them is placed by its year before or after every time it reads, and against another such time by its text. Go orders any year.
- A step's `outputs` of `{}` reads as none, since `std.Json` cannot tell an empty map from an absent one. Go's step event replaces the outputs with the empty map. Go never writes an empty map there.
- `item_value` and `item_labels` write a list's value with `std.json`: an object's members in the order the event held them, a number as the event wrote it, and HTML characters as they are. Go's `json.Marshal` sorts the members and escapes HTML. `short` reads both texts to the same label.
- `Asked` and `Limits` are `Option`s, as Go tells nil apart there. Every other nil slice or map of Go is an empty `Vec` or `Map`, such as a step's `Cut` and a state's `Entries`.
- `State.entries` keeps its entries in the order of their first change, where Go's map ranges in a random order. Go sorts nothing there, so a front end that lists the entries shows them in a stable order in Blood. `loops` holds no order either side, and nothing ranges over it but `next_loop`, whose result does not depend on the order.
- `changes_text` is `looprail.protocol.events.changes_text`, which says it in the same words.
- An event whose time Go cannot read fails Go's decoder, so Go never applies it. Blood's events keep a time as unchecked text, as [Where Blood differs from Go](blood-differences.md#the---std-protocols-events) says, so Blood applies it.
- Go also reads times that are not RFC 3339, such as `01:00:00,5Z`, an offset of `+24:00` or a one-digit hour, which std refuses. Blood places each of them by its year, after every time std reads, so a wait's time left and a round's start differ from Go's. looprail never writes such a time.
- A time past 2262 saturates a duration at about 292 years from 1970, less now, so an estimate or a wait's time left that far ahead reads fewer hours than Go's.
- A string field of `null` fails Blood's decoder, so Blood drops the whole event, where Go reads it as empty. looprail never writes one.
- `item_value` of a negative item gives nothing, where Go's `ItemValue` panics, and so do `ItemName` and `ItemLabel`, of any item event with a negative item.

## How parity was checked

On 2026-12-24 a throwaway Go test, put in the package through `go test -overlay`, dumped the whole model after every event: each field of `Run` by reflection, its private ones too, and every query a front end calls. A Blood program in a scratch copy of the workspace dumped the same shape, and a script compared the two as JSON values.

- The streams were every recorded one in the repo, the 22 files `rg -l '"event":' looprail --glob '*.jsonl' --glob '*.golden*'` finds, and generated ones.
- A generated stream is a random run: nested looprails and their loops, for_each items and their titles, retries, send-backs, questions revised, answered and cancelled, waits, pauses, failures, operator turns, states and sessions. A few lines are ill-formed: a step of no design, a repeated line, an end before a start, a bad loop path, a huge count, a time out of range.
- The query dump of each event covers each step's runs, backs, sent-back runs, holds, shown name and behind, and each item's name, label, short label and value.
- It also covers `status` and `executions` of each path, `asks`, `wait_of`, `idle`, each wait's facts at two times, the ETA words, each list and each wait's settings.

The comparison drops a member whose value is null, empty, false or an empty list or map on both sides, since Go's nil and Blood's empty stand for the same. A zero number is kept, so an item of 0 is told from none.

### What it found

- 155,497 events of 3,022 streams compared: the 1,433 of the 22 recorded streams, and 154,064 of 3,000 generated ones. The model and every query were equal after each one.
- 1,141 generated streams hold a line one decoder takes and the other refuses: a time that is no RFC 3339 text, which only Go refuses, or a `null` label, which only Blood refuses. Each stream was compared up to that line, and its 99,018 later events were not, since the two models then hold different events.
- 57,000 random inputs of the pure functions gave Go's answers: `path_of`, `short`, `label` and `name` of random JSON values and titles, `behind`, `wait_time`, `eta_words` and the `inputs.<name>` reference of `list`.

### How fast it folds

A stream of 100,106 events over 10,000 items of one step folds in 51 ms in a Blood build, and in 854 ms in Go, which scans a step's items on each event. Its half folds in 25 ms and 191 ms, and its quarter in 12 ms and 45 ms: Blood's time grows with the stream's length, and Go's faster.

### The review's own check

On 2026-12-24 a review checked the port again with its own dumpers, its own generator and its own seeds. Its Go program walked the whole of `Run` by reflection after every event, and the Blood one wrote it with `std.json`. Each also wrote what `apply` changed and every exported query.

- The 3,000 streams above were compared again with each line one decoder refuses made one both take: 251,941 events, all of them, with no difference in the model or the queries.
- Its own generator made 2,940 more streams of its own seeds, and their 558,812 events were compared: 2,730 random runs, 200 with times only Go reads, and 10 of 20,000 to 100,000 items of one step in any order.
- Its streams send ends before starts, two ends, starts after ends, items of unknown steps, answers to unknown or closed requests, and nested runs' events interleaved.
- They also hold retries, send-backs, loops that restart, pauses, a second start after a run ended, every end, zero and huge limits, long and non-ASCII labels, and times with offsets, fractions and far years.
- Go's `ItemValue` panicked on an item event with a negative item, and a time past 2262 gave fewer hours, as the list above says. Nothing else differed.
- 22,161 inputs of the wording functions gave Go's answers, at the edges of each unit and with wide, combining and emoji characters. Only an estimate past 2262 differed, as the list above says.
- Lines one decoder takes alone: Blood applies a time Go refuses, which it places after every other time, and drops an event with a `null` string, which Go takes.
- Three bugs put in the fold, a second start that opens a session, an item put one place late and a close that drops nothing, each failed a test. The first two needed the tests "a run starting twice is one session" and "a for_each step keeps its items in index order", which Go has no counterpart of.

A view cannot outlive the next `apply`: the compiler refuses to change the model while a view of a step, a request or an element of `steps` is live, held in a struct field too.

| Stream | Blood | Go |
| ------ | ----- | -- |
| 100,106 events over 10,000 items, and its half and quarter | 92, 46 and 22 ms | 1,351, 314 and 75 ms |
| 100,000 items of one step in order | 67 ms | 39 s |
| 200 steps of 500 items, events alternating between them | 81 ms | 226 ms |
| The same with each step's items in reverse order | 1.1 s | 0.37 s |
| 50 steps of 2,000 items in reverse order | 4.0 s | 1.1 s |
| 2,000 open waits and 50,000 step events | 437 ms | 590 ms |
