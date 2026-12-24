# Blood's spec beside Go's

This page covers `blood/internal/spec`, the Blood port of `looprail/internal/spec`: the loader of the looprail file format. It says what the package does, how its model differs from Go's, how the differential test holds it to Go, and the traps the port met. [Where Blood's spec differs from Go's](blood-spec-differences.md) lists every difference an author can see, and [The spec's tests beside Go's](blood-spec-tests.md) maps each Go test to its Blood test. [Porting a Go package to Blood](blood-porting.md) covers what every port follows.

## What it does

`looprail.spec` reads a looprail file, TOML or JSON, checks it against the format and gives a `File`, or the errors that keep it from loading, in Go's order and with Go's texts. It then loads the looprails the file runs, applies `--set` and `--set-file`, and answers the questions a run asks of a loaded file.

| Stage | Files | Go's files |
| ----- | ----- | ---------- |
| Read the text into a tree | `spec/tomldoc`, a thin layer over the vendored `toml` and `std.json` | BurntSushi and `fromJSON` |
| Decode the tree against the field table | `decode.blood`, `keywalk.blood`, `plain.blood`, `fields.blood`, `since.blood` | `file.go` from line 724, `keywalk.go`, `plain.go`, `since.go` and `reflect` |
| Build the `File` | `decode.blood`, `model.blood`, `value.blood`, `declaration.blood` | `file.go` |
| Validate, in Go's fixed order | `validate.blood`, which calls the checks of `steps.blood` and `env.blood`, `attempts.blood`, `tmpdirs.blood`, `operator.blood`, `limits.blood`, `kindlimits.blood`, the references' and the state's files, the agents' and the decision models' files, and those of each other kind | `validate.go` and the file of each area |
| Load the looprails a file runs | `runs.blood`, `files.blood` | `runs.go`, `files.go` |
| The API after loading | `sets.blood`, `pin.blood`, `fixstep.blood`, `deprecated.blood`, `sincecheck.blood`, `version.blood` | `sets.go`, `pin.go`, `fixstep.go`, `deprecated.go`, `version.go` |

- `rules.blood` holds the 219 rules of Go's `rules.go` as `RuleDef` constants. `register` adds them to the shared registry, and `at` builds an error from one.
- A builtin runtime's check, Go's `checkStarlark` and `checkJQ`, is the service `looprail.scriptworker.Check`, as [The script worker](blood-scriptworker.md) defines it. Every load needs it, from `Validator.step` up through `validate`, `parse`, `load` and `Files.load`. A root provides `looprail.scriptworker.ViaWorker`, and the spec starts no process.
- A function that reads a file says `needs { std.sys.Fs }`. The spec has no package variable and no working folder of its own.

## How the model differs from Go's

| Go | Blood |
| -- | ----- |
| A `File` is a graph of pointers: `Step.Child`, `Step.MCPServer`, `Step.ExternalRuntime`, `StepDecisionModel.Model`, `DecisionLLM.Custom` | A `File` owns its parts. `Step.child` is an owned `Option<Box<File>>`, `DecisionLLM.custom` a copy, and the rest is found by name: `f.mcp_servers` by `step.server`, `f.runtimes` by `step.runtime`, `File.decision_model(name)` |
| The names a parent passes to the looprails it runs are its own pointers, so a pin it takes later reaches them | `InheritedNames` holds copies, so `apply_sets` and `pin_agent` change the copy in every looprail the file runs |
| The validator holds the `File`, and a check takes a `*Step` | `Validator` holds no `File`. Each check takes it as `mut f: File`, and a step by its index in `f.steps` |
| A decoded slice, map or pointer is `nil` when the file leaves it out | It is an `Option` wherever Go tells `nil` from empty, as `setFields` and the empty-list rules do. `NamedAgent.llm`, `DecisionModel.llm`, `Step.needs` and `Config.tmpdirs` are plain |
| `reflect` over struct tags gives the keys, their shapes and `Places` | `fields.blood` holds the table, written out, and `the field table is the one Go derives` holds it equal to Go's |
| A value the file writes is an `any` | It is the vendored `toml`'s `toml.Value`. A value a run hands in or out, an input's or an output's, is `spec/schema`'s `Value` |
| `SinceTable`, `current` and `DeprecatedTable` are package variables a test swaps | They are the fields of `Options`, which `validate` takes. `Options.standard()` holds this looprail's own |
| `Deprecated.Row` holds a function | `RowTest` names the rows in data: a model suffix or a list of providers |
| `Override.Match`, `Output.Ref` | `Override.r#match`, since `match` is a word of Blood, and `Output.reference` |
| A template is `nil` for an empty text, and a consumer tests `URLT != nil` | A template of no segments. Test the text it was parsed from, such as `step.url` |
| `Sets` is a map type | A struct that holds one. `FixStep` takes a `FixSpec`, and `Deprecations` reads `deprecated_table()`, where `deprecations_in` takes a table |
| A duration is a `time.Duration` | An `i64` of nanoseconds. `parse_limit` and `parse_kind_limit` fail with a `LimitError` that holds Go's text |
| `CheckInputs`, `ChangeState` and `Derive` take Go values | They take `spec/schema`'s `Value`, and fail with an `InputError`, a `StateError` or a rule's error that holds Go's text. Go's `Normalize` is `spec/schema`'s `numbers` |

`to_schema` turns a `toml.Value` into `spec/schema`'s `Value`, a date into its text, and `to_tmpl` turns that into `spec/tmpl`'s. Each walks with stacks of its own. Every Go type switch that meets a list of tables, `[]map[string]any`, treats it as a `[]any`. So `toml.Value`, which has one kind of list, loses nothing they tell apart. Only Go's `runtimeCommand`, `decodeScopes` and `until`'s decoder tell them apart, as the differences page says.

### Walks and bounds

- `graph` walks the needs with a stack of its own, where Go's `visit` recurses once per need. It visits the steps, and reports a cycle, in Go's order, with Go's path.
- Go's graph keeps, for each step, the set of every step upstream of it, which grows with the square of a chain of needs. `Validator.upstream_of` asks the graph instead. A walk numbers the steps from the last back, so a chain is answered at once, and a search from a step skips every step finished before the one it looks for. `upstream_first` counts only the human steps whose options reference a list, the only steps its callers read.
- `item_shape` keeps the shape of each link of a chain of for_each steps in `Validator.shapes`, so it walks a chain once, where Go walks it again from each step.
- `load_runs` walks the chain of looprails with a stack of its own, and gathers the names their steps use once. It loads at most `MAX_RUNS`, 10,000, looprails, none more than `MAX_RUN_DEPTH`, 1,000, below the file. `briefs_read`, `files_read`, `scripts_read`, `child_limits` and `all_named_agents` recurse once per looprail, as Go's do, within that bound.
- `parse_set` walks its text once, where Go's `mergeEnv` copies the map for each option, so 160,000 options take Go 89 seconds.
- `needs-twice`, a choice listed twice and `runtimes-unused` find each item through a map, where Go scans a list for each item.
- The file `Files` loads, a brief, a script file and a looprail a step runs are read only when each is a regular file of at most 64 MiB, by `std.sys.Fs.read_regular_bounded`. `spec/catalog` reads its files through `Files` too.

## The differential test

`ground_tests.blood` runs Go's specdump, as [The spec's ground truth](blood-porting.md#the-specs-ground-truth) says. It loads each case with this package, writes its answer in the form of Go's dump and compares the two whole. A case gives the same model, or the same errors in the same order. Each error has the same field, rule, looprail and nested errors, and the same message unless its rule is one of the table below.

- `expected_differences` lists each case that differs by the owner's decisions, with why. One that stops differing fails the test, and so does any other difference.
- `CASES_AT_LEAST`, 751, is the fewest cases the dump holds. A dump with fewer has lost a corpus.
- Every case is compared whole, and 5 differ, each listed: `whole-number-range`'s number, two keys in another case, and two texts of the vendored `regex`.
- A JSON case's `fields` is compared in any order, as Go's comes in the order of the TOML its `fromJSON` writes.
- A builtin runtime's check answers as Go answered the case: `DumpCheck` gives each script the problems of Go's `script-source` errors for it. The test compares every rule, field, message and order, but not the name a check is given.
- The message of `looprail-invalid` and `looprail-nested` holds the looprail's own errors after its first line. When one of them breaks a rule of the table below, the test compares that first line, and the rest through `nested`.

A last differential took 20,000 generated looprails and trees of them, of every kind of step and table, valid and mutated, a quarter in JSON. All 20,000 were compared whole, and 3,836 loaded to a model alike. Each of the 643 that differ falls in a row of [the differences](blood-spec-differences.md). Its generator is not kept in the checkout.

To compare more inputs, write them as `inputs/specdoc.jsonl` and an empty `inputs/lrp.jsonl` in a folder outside the checkout. Then run `go test -count=1 -run '^TestSpecDump$' ./internal/spec/` in `looprail/`, with `LOOPRAIL_SPEC_DUMP` set to that folder, and hand the folder to `compare_dump` from a test of a scratch copy of the workspace.

Each other test that loads a file provides `GoCheck` of `script_tests.blood`, which answers with Go's answers to the texts the tests check, and fails on any other.

### The rules whose text is ours

The texts of the 219 rules of `rules.go` are looprail's own and stay byte for byte. The messages these rules carry come from a library or the system in Go, so the differential test compares their cases on rule id, field, line and order, never on the message.

| Rule | Go's message comes from |
| ---- | ----------------------- |
| `toml-syntax` | BurntSushi's parse error, after `line %d:` |
| `toml-type` | BurntSushi's decode error, which names Go types |
| `json-object` | `encoding/json`'s error |
| `json-shape` | `encoding/json`'s type error, which `plainJSON` rewords in part |
| `json-encode` | BurntSushi's encoder error |
| `file-read`, `brief-read`, `looprail-path` | Go's `*PathError` text, which the dump writes as `<the system's error>` |

## Performance against Go

A sweep timed `load` natively and Go's `spec.Load` on the same files, of 1,000 to 16,000 of each shape. Each time below is at 16,000, in seconds, on a loaded machine. `scale_tests.blood` holds the checks linear by their allocations at two sizes, which are the same on every run.

| Shape | Blood | Go |
| ----- | ----- | -- |
| Steps in a chain of needs | 0.27 | 19.6 |
| Steps that all need one, one that needs all, steps that need none | 0.25 to 0.30 | 1.5 to 2.1 |
| A chain of on_fail back to the first step | 0.40 | 20.4 |
| Human steps that pick from each other | 1.9 | 19.4 |
| Steps that each name the step before in a reference | 8.7 | 23.0 |
| Keys of one table, agents, MCP servers | 0.03 to 0.9 | 0.13 to 3.1 |
| References in one template | 0.013 | 0.014 |
| Looprails one step runs, wide | 0.96 | 1.8 |
| Looprails in a chain of files | about 1, past `MAX_RUN_DEPTH` | 48 |
| Outputs of one step, inline tables, inputs, state entries | 7 to 9.6 | 0.8 to 1.3 |

The last row is the time of `spec/tomldoc`'s `Doc.unknown`, which compares each key with every key under a `schema` or a `default`. A set of the kept paths makes it linear, and loads 16,000 of each in under half a second.

`bench_parse` takes 1.7 ms an operation, where Go's `BenchmarkParse` takes 2.6 ms. It makes 20,545 allocations and 6.05 MB, 1.48 and 2.23 times Go's 13,864 and 2.71 MB.

- The vendored `toml` reads the file twice, once for its values and once for the lossless tree that gives each key's line: 6,710 allocations and 3.2 MB, more bytes than all of Go's parse. Its `parse_cst_bytes_with` checks the text again before it builds the tree, and builds no values.
- The 200 `Step`s take 0.82 MB, as a Blood `Step` holds each of its optional tables in place, about 4 KB.
- The rest is the model itself, the keys and fields a file writes and the checks' own lists.

Hostile files load or fail with a rule's error, natively and under `--tsan`, as `hostile files load or fail with an error` holds. A 5 MB file, 100,000 steps in a chain, a cycle of 100,000, a `when` 100,000 deep, TOML nested past 64 levels, JSON past 128 and a tree at `MAX_RUNS` and `MAX_RUN_DEPTH` all do.

## The benchmark

`bench_tests.blood` ports Go's `BenchmarkParse` as `bench_parse`, which parses `nix/dev/bench/fixtures/medium.toml`. A Blood benchmark reaches no file, so `bench_big` builds the same bytes as `gen.py`'s `big(200)`, and a test holds them to the fixture. `looprail-dev bench micro --blood` runs it beside Go's, as [Benchmarks](benchmarks.md) says.

## Traps the port met

- A failed `assert` ends the test. A test over many cases collects what differs and asserts once, with the list as its message, as the differential test does.
- A `priv` item is private to its file, but its name is the package's: two `priv` items of one name in two files are a `duplicate_definition`. Name a private helper after its file's area, such as `server_entries`.
- The test that the package uses only the looprail packages Go's imports finds `looprail.` in a field read too, such as `s.looprail.clone()`: write `"${s.looprail}"`.
- A tuple literal of a loop's binding passed as an argument, as in `f([("c.toml", c.2)])`, can be refused with `BorrowedWrite`: bind a typed `Vec` first.
- `unsupported closure: a closure is second-class` at a call of a function means a local of the same name, such as `let load = …`, hides the function: rename the local.
- A package whose `package.blood` declares no `ffi` cannot `provide { std.os.Libc }`, so the spec's tests cannot start the real script worker. They answer `Check` with Go's answers.
- `LenderKilled` at a `Map.insert` of `x.to_owned()`, where `x` is a view `get_view` gave, means the key moved while the view lived: take the value with `get_cloned`.
- `.None has no expected type` in an arm whose other arm gives an `Option`: give the `let` its type, as `let d: Option<Declaration> = …`. A `break .Some(x)` in a `for … else` is refused the same way: break a plain value.
- A step's input or until is changed on a copy: take `f.steps[i].input.clone()`, change it, and write it back. A check that takes `mut f` sees the step as it was last written back.
- `unbound_name: std.buf` means `buf<T>`, the type of `std.json.Value`'s keys and items, is a prelude name: write `buf<str>`.
- `convention_mismatch: takes argument 2 by move` on `m.insert(KEY, v)` counts the map as argument 1: a `const` key, or one a `for` over `keys_view` gives, needs `.clone()`.
- `x.field ?? fallback` on a local's `Option` field is a view of the local, which `view_escapes` refuses to return: write `x.field.clone() ?? fallback`.
- `std.r#test.TempDir.path()` gives a `str`, which takes `.clone()`, not `.to_owned()`.
- A list of tuples of float literals is `untyped_literal` until its `let` names its type, as `Vec<(str, f64)>`.
- A trait method on a generic parameter, as `r.resolve(x)` for `R: looprail.spec.tmpl.Resolver`, is refused as `dot_call` outside the trait's namespace: write `looprail.spec.tmpl.Resolver.resolve(r, x)`.
- `test` and `loop` are words of Blood and cannot name a local: write `rt` or `looped`.
- A variant of several fields is matched with braces, as `.ModelSuffix { suffix, detail }`. A variant of one field takes `.Str(s)` too.
- `std.test.assert_eq` prints its label alone. Use `assert_msg` with the values when the failure must show them.
- `str` has no `replacen`: Go's `strings.Replace(s, a, b, 1)` is a `find` and two slices, as `replace_once` in `looprail_tests.blood` does.
- A chain of 1,000 owned `Box<File>`s builds, clones and drops within Blood's stack, natively and under `--tsan`, so `MAX_RUN_DEPTH` bounds the walks that recurse per looprail.
- A derived `==` on a recursive enum recurses, and overflows the stack on a value nested about 5,000 deep.
- An array literal grows as it is built: one of 38 items allocates five times. A check that runs for each step builds no table of names: it matches, as `kind_optional_field` does, or pushes what it finds, as `set_fields` does.
- An empty `Map`'s first key allocates sixteen slots of each row. A map whose size is known, such as the tree of a table, is made with `Map.with_capacity`.
- `let s = f.steps[i]` binds a view, and `x is .Table(entries)` binds `entries` in place: neither copies. A helper that returns `entries.clone()` copies the whole tree under it. One that returns `-> view [T] from { v }` gives a view a `for` cannot walk.
- A `bench_` function has no `needs`, and only a root may `provide { std.sys.Host }`. It can `provide { std.sys.MemFs }` and a layer of a service of its own, as `bench_parse` does.
