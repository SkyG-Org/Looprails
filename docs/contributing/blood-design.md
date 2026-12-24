# The design event in Blood

This page covers the port of `looprail/internal/front/design` to `blood/internal/front/design`: what it does otherwise than Go, and how parity was checked. [Where Blood differs from Go](blood-differences.md) links here.

## What it reads of spec

`of` reads a file that `spec.load` and `File.load_runs` loaded, through spec's own names: `Step.refs`, `Step.attempts`, `resolve_limits`, `File.child_limits`, `WaitAPI.unanswered`, `DEFAULT_POLL`, `to_schema` and spec/schema's `json_text`. Its tests load their files the same way, as Go's do, with a `scriptworker.Check` layer that refuses every script, since none of their files holds one.

- spec's `DEFAULT_POLL` is a count of nanoseconds, where Go's is a `time.Duration` the design writes with `String()`. `default_poll` writes it as whole seconds and `s`, which is Go's text for a duration under a minute.
- A path is made absolute with `looprail.gostd`'s `join` and `abs`, Go's `filepath.Join` and `filepath.Abs`.

## Where it differs

- Go walks the looprails a file runs by recursion. `of` copies the file once and walks it with a stack, moving each looprail out of the copy as it reaches it. A chain 1,000 deep and 10,000 looprails side by side, spec's bounds, each cost one pass, and a test holds both.
- Go lists each `*File` of the tree once, by pointer. Blood has no pointer to compare, so it lists a file a diamond reaches twice. The second listing adds nothing: its agents are found already, with its path.
- Go finds an agent listed already, and a path of an agent, by looking through the list. Blood keeps an index by name and a set of paths per agent, so a wide tree stays linear. The result is Go's.
- Go's `reflect.DeepEqual` tells whether two files define an agent the same. `toml.Value` has no equality, so `same_llm` compares the rows field by field and a config's values by kind and value, its keys in any order. A config value that loads is a string, a number or a boolean.
- Go compiles the state file's pattern once, in a package variable. Blood has none, so `of` compiles it once per event, with the vendored `regex`.

## What a client sees

- A state entry's default and schema go through spec/schema's `json_text` and `std.json`, members sorted, as Go's encoder writes a map. The limits and `state_outputs` are built with their keys sorted too.
- The order matters to a client: the web page lists `state_outputs` in `Object.keys` order, and the Python client keeps a `dict`'s order. So the event's bytes are Go's, not only its value.
- A default or a schema that holds NaN or an infinity, which TOML can write and spec loads, has no JSON. Go's `json.Marshal` then fails the whole event: `--std` sends no design, and `looprail render` fails. Blood sends the event and leaves that default out, or that schema.
- Blood's way is the one kept: the design is what every front end draws a run from, and one value JSON cannot carry should not hide every step. A looprail author can see the difference, which waits on the owner's word.
- A default or a schema nested past `std.json.Value.parse`'s 128 levels cannot reach `of`. The vendored `toml` reads 64 levels, and spec refuses a JSON looprail nested past 128, its own object counted.

## How parity was checked

On 2026-12-24 a Go test, added through `go test -overlay` to a generated copy of the repository outside the checkout, loaded each case with `spec.Load` and `LoadRuns` and wrote `Of`'s event. A throwaway Blood test in the package loaded the same files with `spec.load` and `File.load_runs`, filling in nothing, and wrote `of`'s. A script compared each pair as JSON values and as bytes.

| Cases | Result |
| ----- | ------ |
| The 26 looprails of `.agents/looprails` and `docs/examples`, 1,236 steps | The same bytes |
| 550 generated looprail sets, 7,042 steps in the 471 that Go encodes | 471 the same bytes; 61 refused by both with the same errors; 18 with a NaN or infinite default that Go fails to encode and Blood sends |
| 12 edge cases: NaN and infinity in a default, an `enum` and a `const`, a nested default with floats and unsorted keys, a date, and defaults nested 60 levels in TOML and 10 to 200 in JSON | The same bytes where both load. A JSON looprail nested past 128 levels loads in Go and not in spec |

The generated sets hold agents named across files, the same and otherwise, configs written in another key order, overrides, limits on every level, each kind of wait, retries, `max_loops`, script runtimes, state defaults, `when`, `for_each` and references to state and to step outputs. Their trees are one file, a chain three deep, a diamond, one looprail run twice, and two siblings defining an agent each its own way.

## Traps

- A worktree has none of the generated files `go generate ./...` writes, so `go test` fails with `undefined: packed` in `lrp`. Copy the repository outside the checkout and generate there, since Go's generated files must not be left in the checkout.
- A Go package under `internal/` cannot be imported from a scratch module. A test file added with `go test -overlay` can call it.
- `spec.load` needs `looprail.scriptworker.Check`. A test provides a layer of its own, as spec's tests do, or the real worker through `ViaWorker`.
