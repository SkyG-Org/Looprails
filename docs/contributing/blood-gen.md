# The Gen view's report in Blood

This page covers `blood/internal/front/gen`, the port of `looprail/internal/front/gen`: the progress report a run's operator posts with `report.post`, its one check against the run, the live tokens a page fills, an agent step's log and the outline `run.outline` answers with. [Where Blood differs from Go](blood-differences.md) links here, and [Porting a Go package to Blood](blood-porting.md) covers what every port follows.

## What it does

A report says what matters, one sentence of what the run does now, at most one picture, which live agent step the page shows, notes on what asks a person and earlier pictures to keep. `check` keeps what is valid, drops or refuses the rest and warns, with Go's texts in Go's order. Every state, count and clock is the run's, which `Values.fill` fills.

| Go's file | Blood's file | Holds |
| --------- | ------------ | ----- |
| `report.go` | `report.blood`, `wire.blood`, `json.blood`, `decode.blood` | The report, `check`, `parse`, `cut`, its JSON, and the JSON readers of Go's rules |
| `ref.go` | `ref.blood` | References, as `outer[1]/inner@2`, and the run's shape |
| `focus.go`, `scene.go` | `focus.blood`, `scene.blood` | The six shapes of a picture, and a scene's checks |
| `agent.go` | `agent.blood` | The agent part, a pin, an `Activity` and its signs |
| `keys.go` | `keys.blood` | The rules of every text, notes and `more` |
| `find.go` | `find.blood` | `Finder`, `Target` and the joint state |
| `tokens.go` | `tokens.blood` | Tokens, `Values` and `words` |
| `outline.go` | `outline.blood` | `outline_of` and its JSON |
| none | `times.blood` | Times |

## How it maps to Go

| Go | Blood |
| -- | ----- |
| `Options.Logs` and `Values.Logs`, functions of a step's key | A `Map<str, Activity>` of each step's key, `None` for no logs at all. The caller reads the live agent steps' logs first, as `optools` and the page already read them into a map |
| `NotDrawn(snap, drawn func)` | `not_drawn(snap, drawn)`, with what `drawn` gives each leaf of the tree, in order |
| `NewFinder(snap)`, and a `Finder` that holds it | `new_finder()`, whose methods take the snapshot. A struct that holds a struct with a `view` field cannot be built, so `Checker` and `Values` hold the snapshot and a `Finder` beside it |
| `Finder.under` draws a frame from the design on every call | `Finder` grows a copy of the snapshot's tree with each frame it draws, once, and `Finder.tree` lends it |
| `Target` points at a node, an item and a frame | `Target` holds their indices in the finder's tree, and its methods take the finder and the snapshot. `Loop()` is `loop_path`, as `loop` is a word of Blood |
| A nil `*Activity` | `Activity {}`: each method of an empty one gives what Go's gives for nil. Only a note on a stall tells the two apart, through the map's `None` |
| `SignOf(seq, at, source, kind, block, text, data)` | `sign_of(LogRecord { .. })`: `blood lint` refuses four `str` parameters in a row |
| `AgentOf` and `Find` return a value and a bool | They return an `Option`, and a tuple of the targets and the bool |
| `json.Marshal` of a report and an outline | `Report.json()` and `Outline.json()`, which `std.json` writes from wire structs of Go's members: an `Option` stands for each integer or bool `omitempty` leaves out, and `Report.cleared` has none |
| A `time.Time` of a report | Its RFC 3339 text, `""` for Go's zero, written back as it was read |
| `Live` returns a `*progress.Leaf` | `Finder.live` returns its index in the tree's leaves |
| `Finder.Snapshot()` | None: the caller holds the snapshot each method takes |
| The package variables `Icons`, `Sures`, `Tokens` and `Shapes` | The functions `icons()`, `sures()`, `tokens()`, and `shape_names()` with `shape_needs(shape)`: Blood has no package variable |
| `Done` and `Live` | `done_state`, and the package's own `live`, beside `looprail.front.progress.live` |

`not_drawn`, `off_picture`, `agent_of` and `live_agents` take the `Leaf` of `looprail.front.progress`. `outline_of` copies the tree, so the frames it draws from the design leave the snapshot as it was.

## What is ours

The owner's rule is to use std and the vendored packages wherever one does the job. These are the parts with no equal there:

- `parse_step` matches Go's `^(.+?)(?:\[(\d+)\])?(?:@(\d+))?$` by hand. A page draws every reference of every leaf on each redraw, and nothing can keep a compiled pattern, as the model found. A number past an int is the largest, as Go's `Atoi` gives it.
- `token_spans` matches Go's `\{([a-z]+):([^}]*)\}` by hand, for the same reason: `Values.fill` runs on every draw.
- `json.blood` reads JSON as Go's `json.Unmarshal` reads it into each type, on `std.json.Doc`, and `decode.blood` decodes the report `parse` reads, member by member. Their rules, below, decide what `check` and `parse` take of what an agent wrote.
- `quotable` finds an upper case letter in the vendored regex's Unicode tables, `regex.ucd.general_ranges("Lu")`, which is Go's `unicode.IsUpper`.
- `stamp_of` reads an event's time through `model.time_of`. Go's `Time.Sub` is std's `saturating_sub`, and `time.ParseDuration`, `strings.Trim`, `TrimRight` and `LastIndexAny` are in `looprail.gostd`, held to Go by its tables.

`std.json`'s typed decoder matches a member's name exactly, refuses a repeated one, and takes `null` for no value. `check` needs Go's rules, or it keeps what Go refuses:

- The top level is a Go map: names match exactly, and the last of a name is kept.
- A pin, a group, a place, a show, a stop and the report `parse` reads are Go structs: a name matches a field's with its ASCII case folded, and `ſ` and the Kelvin sign match `s` and `k`, as `go_name` folds.
- Each member of a typed field is checked, an earlier one of a repeated name too, so `{"Seq":"x","seq":3}` fails as Go's does.
- `null` leaves a string, a number, a bool or a time as an earlier member set it, and an absent member leaves it too: neither is an error.
- `parse` decodes a repeated member into what the one before left: an object fills the struct, a list fills the items.
- An integer has no fraction or exponent and fits its type: `3.0` and `18446744073709551616` fail as a `seq`.
- A value reads to Go's depth of 10,000, so a report Go takes with a deep member it never reads is taken.

Every pattern is compiled by the vendored `regex`, once a check, as a direct translation of Go's: `\d` and `\s` are spelled `[0-9]` and `[\t\n\f\r ]`, and `\b` is `(?-u:\b)`, the vendored regex's ASCII boundary, which is RE2's. Under `(?i)` both fold `s` to `ſ` and `k` to the Kelvin sign.

## The tree

The package reads the tree, its frames, nodes, items and leaves, `design_frame`, `started`, the counts, `live`, `gate`, the waits and a snapshot of `looprail.front.progress`. The dump's `surface` lines hold its `live`, `gate` and `recorded` to Go's too.

## How parity was checked

`testdata/gen.go` is a test of Go's package, which `go test -overlay` puts in it, as its doc comment says. It writes `testdata/golden.jsonl`: what Go gives for each case, in a fixed form. The test `every case gives Go's answers` computes each case in Blood, writes it in the same form, and compares the two texts. A report or an outline in a case is compared by its members and values, as `std.json` and Go escape a string apart.

- The streams are every recorded one of the repo, read in place under `looprail/`, made up runs over `.agents/looprails`, the tests' runs and random designs, read after each event or two.
- Each reading dumps the tree, every reference's targets, frame, live step and agent, the live agent steps, outlines, filled tokens, and checked reports with what `draws`, `off_picture`, `carry`, `same`, `redraws`, `note_on`, the picture's methods and `parse` give.
- The reports are random and hostile: every shape, wrong kinds, case and repeated member names, values 3,000 deep, trailing text, digits, tokens, addresses and non-ASCII words.
- The dump keeps a case only when it shows the dump something new: a rule of `check` it has not quoted, a state, a member or a mix of them. The checkout's dump holds 343 cases in 360 KB, a fifth of the 1.7 MB it held with every case, and a coverage count that reads the dump alone finds the same rules and states in it.
- `GOLDEN_AT_LEAST` fails a dump that lost a corpus. A change to Go's package, or to a recorded stream it reads, needs the dump written again with the command of `gen.go`, which writes the same bytes on every run.

`LOOPRAIL_GEN_ALL=1` keeps every case. On 2026-12-24, with it, dumps of seeds 11, 12 and 13, written outside the checkout and named by `LOOPRAIL_GEN_GOLDEN`, compared 161,616 cases, each stream read after every five events with 8 reports a reading: every one was Go's. A fuzz of 76,000 hostile checks, 150,000 parses and 570,000 texts for `parse_step`, `token_spans` and `quotable`, deep to 10,001 levels, found no trap, time linear in the size, and Go's answers, but for what the next section lists.

## What differs from Go

- `quotable` reads Unicode 16.0.0, where Go 1.27 reads 17.0.0: a letter 17.0.0 made upper case is no capital to Blood.
- A time std cannot read counts as none, as the model's port says of such texts. Go reads a few forms more. `parse` refuses a report whose time std cannot read.
- A report's times are written back as their text, where Go writes RFC 3339 with its nanoseconds trimmed, in the time's own zone.
- A report and an outline are `std.json`'s bytes: Go's members in Go's order, but `<`, `>`, `&`, U+2028 and U+2029 are not escaped as Go escapes them. Only `parse` reads a report back, Go's or Blood's alike.
- What follows `the report: ` in `parse`'s failure is ours, where Go's is encoding/json's. `check`'s failures are Go's texts.
- `parse` refuses a time with an offset of `+24:00` or more, which std cannot read, and keeps a fraction of a second past nine digits as written, where Go cuts it.
- A list repeated three times that shrinks then grows starts the items it grows by empty, where Go's slice keeps what the longer list left in them.
- `check` and `parse` take a `str`. Go reads a byte that is no UTF-8 as U+FFFD: a caller makes its bytes a `str` the same way, after it holds them to `MAX_BYTES`.

## Traps the port met

- A struct whose field is a struct that holds a `view` cannot be built: `moved_read_param` names the snapshot passed in. A struct may hold a `view` field itself, as `Checker` and `Values` hold the snapshot.
- `go test -tags ignore` builds the standard library's files tagged `ignore` too, and fails on an import cycle. `gen.go` has a tag of its own, `gengolden`.
- A Go dump that marshals its lines at the end sees each slice as its last change left it, and `Carry` changes the `*Agent` a copied report shares. `gen.go` copies both before it dumps.
- `regex.ucd.general_ranges` gives half-open ranges, `hi` left out.
- `std.json.skip_value` refuses a value past 128 levels. `std.json.Framer.with_options` takes Go's depth.
- `std.json`'s `omit_empty` leaves out an empty `str`, `Vec`, `Map` or `None`, but never an integer or a bool: a wire struct holds an `Option` of one.
- The import test finds `looprail.` in a field read such as `r.looprail.clone()`: write `"${r.looprail}"`.
