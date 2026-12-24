# Blood's spec beside Go's

This page covers the Blood port of `looprail/internal/spec`, the loader of the looprail file format: which batch owns which file, how its model differs from Go's, and where its results differ. [Porting a Go package to Blood](blood-porting.md) covers what every port follows, and its section "The spec's ground truth" covers Go's dumps.

## Who owns which file

The package is ported in batches, and each file of `blood/internal/spec/` belongs to one batch. A batch replaces its own stub files and never edits the model, the rules, the pipeline or `package.blood`. The package comment in `spec.blood` holds the same map.

| Batch | Files |
| ----- | ----- |
| B1, the foundation | `spec.blood`, `model.blood`, `value.blood`, `version.blood`, `declaration.blood`, `rules.blood`, `since.blood`, `fields.blood`, `validate.blood`, `testdata/rules.go` and their tests |
| B2a, the TOML layer | the package `spec/tomldoc` |
| B2b, decoding | `decode.blood`, `files.blood`, `keywalk.blood`, `plain.blood` |
| B3, steps, the graph and `[config]` | `steps.blood`, `env.blood`, `attempts.blood`, `tmpdirs.blood`, `operator.blood`, `limits.blood`, `kindlimits.blood` |
| B4, references and the state | `refs.blood`, `request.blood`, `state.blood` and their tests |
| B5, agents, decision models and MCP servers | `agents.blood`, `decisionmodels.blood`, `mcpservers.blood` |
| B6, human and wait steps | `human.blood`, `wait.blood`, `waitapi.blood` |
| B7, scripts | `script.blood` |
| B8, runs and the API after loading | `runs.blood`, `sets.blood`, `pin.blood`, `fixstep.blood`, `deprecated.blood`, `sincecheck.blood` and their tests |

- Each stub holds its area's types, ported whole from Go, and its hooks: one function per Go validator method that another area or the pipeline calls, with an empty body.
- A helper or table one area's Go file holds and another's reads, such as `bad_name`, `env_name`, `value_type`, `parse_duration` or `kind_denies`, is in its owner's file too: ported when it is a few lines, a stub otherwise. `Files.load_runs` goes with `File.load_runs_in` in `runs.blood`, so B2b calls nothing of B8's.
- A hook that reads a file, as `read_brief`, `refs`, `operator`, `script`, `step` and `validate` do, says `needs { std.sys.Fs }`. Its stub calls `std.sys.Fs.exists` until it is filled, since `blood lint` refuses a `needs` that nothing reaches. B7's checks of a builtin runtime need `looprail.scriptworker.Check` on the same chain.
- `validate` in `validate.blood` calls the hooks in Go's fixed order. A hook's signature is a contract between batches: a batch that changes one updates every call.
- Blood's `str.trim` trims ASCII white space alone. A check of a blank field trims with `trim_space`, which trims what Go's `strings.TrimSpace` does.
- A hook that fails, such as `Validator.resolve`, fails on an empty reference until its batch fills it, since `blood lint` refuses a `fails` that is never raised.

## How the model differs from Go's

| Go | Blood |
| -- | ----- |
| A `File` is a graph of pointers: `Step.Child`, `Step.MCPServer`, `Step.ExternalRuntime`, `StepDecisionModel.Model`, `DecisionLLM.Custom` | A `File` owns its parts. `Step.child` is an owned `Option<Box<File>>`, `DecisionLLM.custom` a copy, and the rest is found by name: `f.mcp_servers` by `step.server`, `f.runtimes` by `step.runtime`, `File.decision_model(name)` |
| The names a parent passes to the looprails it runs are its own pointers, so a pin it takes later reaches them | `InheritedNames` holds copies. Batch B8's `apply_sets` must pin the copies of each child too |
| The validator holds the `File`, and a hook takes a `*Step` | `Validator` holds no `File`. Each hook takes it as `mut f: File`, and a step by its index in `f.steps` |
| A decoded slice, map or pointer is `nil` when the file leaves it out | It is an `Option` wherever Go tells `nil` from empty, as `setFields` and the empty-list rules do. `NamedAgent.llm`, `DecisionModel.llm`, `Step.needs` and `Config.tmpdirs` are plain |
| `reflect` over struct tags gives the keys, their shapes and `Places` | `fields.blood` holds the table, written out, and `the field table is the one Go derives` holds it equal to `fields.json` |
| A value the file writes is an `any` | It is Blood's `toml.Value`, as the vendored `toml` parser gives it. A value a run hands in or out, an input's or an output's, is `spec/schema`'s `Value` |
| `SinceTable`, `current` and `DeprecatedTable` are package variables a test swaps | They are the fields of `Options`, which `validate` takes. `Options.standard()` holds this looprail's own |
| `Deprecated.Row` holds a function | `RowTest` names the rows in data: a model suffix or a list of providers |
| A rule is a package variable `rules.New` fills | A rule is a `RuleDef` constant. `register` adds all 219 to the shared registry, and `at` builds an error from one |
| `Override.Match`, `Output.Ref` | `Override.r#match`, since `match` is a word of Blood, and `Output.reference` |
| A template is `nil` for an empty text, and a consumer tests `URLT != nil` | A template of no segments. Test the text it was parsed from, such as `step.url` |
| `parseWith` reads the package variables | `validate` takes `Options`, and `parse_with` hands it the ones a test swaps |

`to_schema` turns a `toml.Value` into `spec/schema`'s `Value`, a date into its text, and `to_tmpl` turns that into `spec/tmpl`'s. Each walks with stacks of its own. Every Go type switch that meets a list of tables, `[]map[string]any`, treats it as a `[]any`, so `toml.Value`, which has one kind of list, loses nothing they tell apart. Go's `runtimeCommand` alone does not, as "Scripts" below says.

## Where Blood differs from Go

- A file's keys match the format's fields exactly. BurntSushi, which Go reads TOML with, matches them ignoring case, so Go loads `Kind = "shell"` as `kind`.
- A key the format does not have is found by a walk of the document in the order it is written, as batch B2b writes it. Go's order is BurntSushi's.
- Go's `any` can hold a JSON number as written, a `json.Number`, where `toml.Value` holds an integer or a float, so batch B2b reads each JSON number as one of those.
- A date reaches `spec/schema` as its text. Go hands the schema a `time.Time`, which matches no JSON type, so a date default passes a `string` schema in Blood and fails in Go. Under a schema of `{}`, a run gets a date default as its text, where Go hands on the time.
- A value in a message, such as that of `whole-number`, is written by the vendored `toml`'s JSON writer, and an enum's values by `spec/schema`'s. Go writes `json.Marshal`'s text, which escapes `<`, `>` and `&`, and gives a local date the host's zone.
- `check_inputs` and `check_outputs` take `spec/schema`'s `Value`. Go's `Normalize` is `spec/schema`'s `numbers`, which keeps `3.0` a float.
- A derived `==` on a recursive enum recurses, and overflows the stack on a value nested about 5,000 deep.

### Agents, decision models and MCP servers

Batch B5 reads a decision model's `endpoint`, a decision provider's `endpoint` and an MCP server's `auth.client.issuer` with Blood's `std.url`, a WHATWG reader, where Go uses `net/url`. `std.url` alone takes texts Go refuses, such as `http:a` or `https://a.com\x`, which can name another host than the author meant. So `strict_url` adds looprail's own rules, and a URL that breaks one breaks `decision-endpoint` or `mcp-servers-auth`:

- It holds no space, control byte or `\`.
- Each `%` starts an escape of two hex digits.
- Its scheme is followed by `//`.
- Its host, after any user and before any port of digits, is a name of ASCII letters, digits, `-`, `.`, `_` and `~`, or an IPv6 address in brackets.
- `std.url` reads that host as it is written, in lower case. It reads `127.1`, `0x7f.0.0.1` and `2130706433` as `127.0.0.1`.

Of 33,839 generated URLs, Blood took none that Go refuses. Of those it took, Blood's HTTP client, `http.parse_url`, read each it does not refuse with the host and port `std.url` gives. Blood refuses some URLs Go takes, which an author sees:

- A space or a control byte in the path, the query or the fragment, a bad escape in the query, and a host with `%`, a sub-delimiter such as `!` or `=`, a letter outside ASCII, or no name before its port, as in `https://:80`.
- What `std.url` refuses: a port above 65535, and an IPv6 zone, as in `http://[fe80::1%25en0]`.
- A shorthand IPv4 address, such as `127.1`.

A list of tables written as `[[mcp-servers.<name>.auth.scopes]]` breaks `mcp-servers-auth` at each item, as `auth.scopes[0]`, where Go's breaks it at `auth.scopes`. BurntSushi gives such a list as a `[]map[string]any`, which Go's `decodeScopes` does not take for a list, and `toml.Value` has one kind of list.

A message shows a URL with the password of its user as `xxxxx`, as Go's `url.URL.Redacted` writes it. Go's message shows the password, but only of a URL Go refuses, and Blood refuses more.

Go records the agents and decision models the steps name as the checks of each step run. So do B3's checks of the steps, the overrides and the operator, through `Validator.agent` and `Validator.step_decision_model`, and `Validator.unused` reads the names they record. A step's decision model and an mcp step's server are found by name, and the dump writes them so.

### Decoding a looprail

`decode.blood` walks a file's tree against the field table, where Go's BurntSushi decodes into structs. All but the memo and the keys of `Files` change what an author sees, so the LRP that specifies the format must record them before the cutover:

- A table field given another value, such as `env = 1`, `step = ["a"]` or a human step's `input.schema = [1]`, breaks `toml-type`. BurntSushi leaves such a map empty and says nothing, and Go names the keys of an inline table in it unknown fields. A form's `schema` left empty so makes Go's loader panic.
- A key in an inline array of tables under a value that decodes itself, such as `until = { file = [{ x = 1 }] }`, is that value's own. Go calls it an unknown field too: BurntSushi marks only tables and `[[…]]` arrays decoded. No field there takes a list of tables, so that value's own check still fails the file, and under `body`, which holds any value, Go's error is wrong.
- Of several values of the wrong type, the first in document order fails the file. Go names one at random, in its map order. A `toml-type` message gives the key's line even where Go's gives none, as for `[step.a]`.
- `File.fields` of a JSON file comes in the order the file writes it. Go's comes in the order of the TOML its `fromJSON` writes, each object's keys sorted, plain values first.
- A JSON key written twice in one object breaks `json-object`, where Go keeps the last value. `json-encode` is never raised, as no TOML text is written from JSON.
- Go keeps each decoded text in a memo, and `Files` keys a file by its absolute path. Blood has no package variable and no working folder through `std.sys.Fs`: each load decodes again, and `Files` keys a path by `std.path.normalize`. A file named once relative and once absolute is read twice.
- `file-read` says why as `std.sys` does, such as `No such file or directory`, where Go's `*PathError` writes the C library's text in lower case.

### Steps, the graph and `[config]`

Batch B3's files differ from Go's as follows. Only the bounded read of a brief changes what an author sees:

- `graph` walks the needs with a stack of its own, where Go's `visit` recurses once per need. It visits the steps and reports a cycle in Go's order, with Go's path.
- A brief that is no UTF-8 reads with U+FFFD for each byte that is no character, where Go keeps the bytes. `brief-read` says why as `std.sys` does, as `file-read` does.
- A brief is read only when it is a regular file of at most 64 MiB, by `std.sys.Fs.read_regular_bounded`. A FIFO or a larger file breaks `brief-read`, where Go's `os.ReadFile` waits on a FIFO for a writer and reads any size. An author sees this, so the owner decides it.
- `needs-twice` and a choice listed twice find each item's first place in a map, where Go's `slices.Index` scans the list for each item.
- `upstream` holds, for each step, every step it needs through others, as Go's does. A chain of needs makes it grow with the square of its length, so a chain of 40,000 steps takes about a minute on both sides.
- `resolved` starts from `std.sys.Fs.resolve(".")`, the real path of the working folder, where Go's `filepath.Abs` starts from `Getwd`. Both then resolve the links, so they give the same path, unless a relative path climbs with `..` out of a working folder reached through a link, which Go cleans against the link's path.
- Where Go merges maps in its random order, as a decision-model step's questions give their outputs, Blood takes them in the order of their names.
- A duration is an `i64` of nanoseconds, as Go's `time.Duration` is. `parse_limit` and `parse_kind_limit` fail with a `LimitError` that holds Go's text.
- `File.agent_limit_key` gives "" and `File.decision_limit_keys` skips a row for a pin out of range, where Go would index past the list. Go's `Step.DecisionLimitKeys` reads its step's pointer: Blood's takes the `File`, which finds the model by name.

### Scripts

A builtin runtime's check, Go's `checkStarlark` and `checkJQ`, is the service `looprail.scriptworker.Check`, as [The script worker](blood-scriptworker.md) defines it. Every load needs it, from `Validator.step` through `validate`, `parse_in`, `parse`, `parse_with`, `load`, `Files.load` and `Files.load_with`. A root provides `looprail.scriptworker.ViaWorker`, and the spec starts no process. Batch B7's files differ from Go's as follows:

- A `[[runtimes.<name>.command]]` array of tables, or a JSON command that is a list of objects, says `entry 0 is not a string`. BurntSushi decodes those as `[]map[string]any`, which Go's `runtimeCommand` calls no list. An inline list of tables says the same on both sides. An author sees this, so the owner decides it.
- A script file's text is read as UTF-8, each byte that is none becoming U+FFFD. Go keeps the bytes.
- A script file is read only when it is a regular file of at most 64 MiB, as a brief is. A FIFO or a larger file breaks `script-source`, where Go waits on a FIFO for a writer and reads any size. An author sees this, so the owner decides it.
- `script-source` says why a file cannot be read as `std.sys` does, as `file-read` does. Like Go, it says `read` for a folder and `open` otherwise.
- `runtimes-unused` gathers the runtimes the steps name once, where Go scans the steps for each runtime.
- `File.scripts_read`, `File.use_scripts` and `File.continued_scripts` recurse once per looprail in a chain of looprails that run each other, as Go's do. `load_runs` bounds that chain at `MAX_RUN_DEPTH`, as "Runs, --set and the API after loading" says.

Each test that loads a file provides `GoCheck` of `script_tests.blood`, which answers with Go's answers to the texts the tests check, and fails on any other. `ground_tests.blood` provides `DumpCheck`, which answers each case's builtin scripts with the problems of Go's `script-source` errors for it. The test then compares every rule, field, message and order, but not the name a check is given, which `GoCheck` holds.

### References and the state

- A for_each over the entries of a for_each step whose own for_each comes back to a step it passed knows nothing of its items. Go's `itemShape` recurses there until the goroutine's stack runs out, and looprail crashes.
- Such a loop always passes a step whose for_each names a step it does not need, so Blood fails the file with `unreachable` there, the error Go would give if it did not crash. An author sees this, so the owner decides it.
- `render_value` fails with the error of the first value of a table that fails, in the order the file writes them. Go's map order picks one at random. A date renders as its text.
- `File.change_state`, `apply_update`, `initial_state` and `derive` take and give `spec/schema`'s `Value`, and fail with a `StateError` that holds Go's text. A list the caller holds is its own, so an append never writes into it.
- A value `change_state` refuses to append is shown as `spec/schema` writes JSON, where Go's `show` quotes a string as `strconv.Quote` does.
- `item_shape` keeps the shape of each link of a chain of for_each steps in `Validator.shapes`, so it walks a chain once. Go's `itemShape` walks it again from each step, which grows with the square of its length.

### Human and wait steps

Batch B6's checks give Go's errors, with Go's texts, in Go's order, on every case of the ground truth and on 12,933 generated files, 1,628 of which load. These differ, by the owner's decisions:

- A date default of a human step reaches `askhuman` as its text, so `human-default` shows `"1979-05-27"` where Go shows the time with the host's zone, `"1979-05-27T00:00:00-05:00"`. The model's `input.default` differs the same way.
- `input.schema_json` is written by `spec/schema`'s JSON writer, which leaves HTML alone. Go's `json.Marshal` writes `<`, `>` and `&` as `\u003c`, `\u003e` and `\u0026`.
- A list under `until` written as an array of tables, such as `[[step.w.until.command]]`, is read as the list it is. BurntSushi hands Go a `[]map[string]any`, which `until`'s decoder calls `a list, not a list`. `toml.Value` has one kind of list, so the two cannot be told apart.
- A form's `pattern` that the vendored `regex` refuses breaks `human-form` with that library's reason, as `schema-pattern` does.
- A form with no `schema` breaks `human-form`, and one whose `schema` is no table, such as `true` or `[1]`, breaks `toml-type`. Go's loader panics on both, in `humanOutputs`, once the graph holds.

`until.api.poll` takes what Go's does: what `parse_duration` reads, at least `MIN_POLL`, one second, so a looprail cannot poll faster than Go lets it. `wait_tests.blood` holds that, and loads waits of 8,000 keys, which each table's sort keeps linear. Reading a table of many inline tables, such as a form's properties, grows with the square of their number in `tomldoc.parse` and `decode`, batches B2a's and B2b's: 8,000 properties take about 30 seconds.

### Runs, --set and the API after loading

Batch B8's files differ from Go's as follows. The bounds, the refused reads and the wording of a `--set` error change what an author or a user sees, so the owner decides them:

- `load_runs` loads at most `MAX_RUNS`, 10,000, looprails for one file, each run of a looprail counted, and none more than `MAX_RUN_DEPTH`, 1,000, below it. The step that would pass a bound breaks `looprail-invalid`, nested in the `looprail-nested` of each looprail above it. Its message ends `it is more than 1000 looprails below the file loaded, through looprails that run each other`, or `the file loaded and the looprails it runs run more than 10000 looprails in all`.
- Go has no bound. A few files that each run the next from two steps make it load 2^n looprails. Each level of a chain copies the chain above it, so a chain of 10,000 files takes Go 5 seconds and 1.7 GB, and one of 100,000 runs it out of memory.
- A looprail a step runs is read only when it is a regular file of at most 64 MiB. A FIFO, a device or a folder breaks `file-read` at once. Go waits on a FIFO, reads `/dev/null` as an empty file, which breaks `metadata-required`, and reads `/dev/zero` until memory runs out.
- A `--set-file` is read with `std.json`: "not JSON, at byte <n>" counts as `std.json` does, and a file nested over 128 deep is not JSON. A JSON command of `--set @<agent> command=[…]` is read from its `[` to the `]` that closes it, and the reason after "command is not a JSON array of strings: " is ours. Both refuse what Go refuses.
- `load_runs` walks the chain with a stack of its own, and gathers the names the steps of the looprails use once, where Go walks them again for each file. A looprail no names are passed to is parsed once per load, and each step gets a copy.
- A relative path resolves against the folder `load_runs` is given at every level, never the folder of the file that names it, as in Go. The chain holds each path made absolute and cleaned with its links kept, as Go's does, so a cycle through a link is reported at its second turn. Blood starts from `std.sys.Fs.resolve(".")` where Go's `filepath.Abs` starts from `Getwd`, which differ only as `resolved` does.
- `briefs_read`, `files_read`, `child_limits`, `all_named_agents` and the other walks recurse once per looprail, as Go's do, within `MAX_RUN_DEPTH`.
- `InheritedNames` holds copies, so `apply_sets` and `pin_agent` change each copy in every looprail the file runs.
- Go's `Sets` is a map type, Blood's a struct that holds one. `FixStep` takes a `FixSpec`, and `Deprecations` reads `deprecated_table()`, where `deprecations_in` takes a table, as a test swaps Go's.
- `ground_tests.blood` matches a path under `steps.<i>.child` as the child's own, so each unported path holds at every level.
- `parse_set` walks its text once, where Go's `mergeEnv` copies the map for each option, so 160,000 options take Go 89 seconds.

The review checked 24,520 generated `--set`, `--set-file` and `apply_sets` cases against Go: Blood refused none that Go takes and took none that Go refuses, and each it took gave Go's sets. Only the wording of an error both refuse differs, as above. Of 12,500 generated trees of looprail files, through `TestSpecDump`, each gave Go's errors or model but for about 40 whose JSON child gives its `fields` in its own order, as "Decoding a looprail" says.

The message of `looprail-invalid` and `looprail-nested` holds the looprail's own errors after its first line. When one of them breaks a rule of the table below, the differential test compares that first line, and the rest through `nested`.

## The differential test

`ground_tests.blood` runs Go's specdump, as "The spec's ground truth" in [Porting a Go package to Blood](blood-porting.md) says, and loads every case with this package. Three lists hold what is not ported yet, each entry on a line of its own in its batch's block:

- `unported_rules`: a case whose Go errors, or Blood's, break one of them must give Go's errors of the other rules first, in Go's order. When either side breaks a rule of `decode_rules`, which stops loading before validate, it must give exactly those errors. Any other case must give Go's answer whole.
- `unported_model`: the paths of Go's model left out of the comparison. `file_json` must write nothing at them, so a path cannot hide a ported part.
- `expected_differences`: each case that differs by the owner's decisions, with why. One that stops differing fails the test.

A batch deletes its own lines as it ports, and keeps its block's head and comment even when empty, so parallel batches never change neighbouring lines. It sets its own line of `compared_at_least` to the cases it compares whole: the test fails below the greatest, and below `CASES_AT_LEAST` cases in all.

With batch B8 every block of `unported_rules` and `unported_model` is empty, and the test compares all 755 cases whole. Five differ, each listed in `expected_differences`: `whole-number-range`'s number and two keys in another case, B2b's, and two texts of the vendored `regex`, B4's.

To compare more inputs, write them as `inputs/specdoc.jsonl` and an empty `inputs/lrp.jsonl` in a folder outside the checkout. Then run `go test -count=1 -run '^TestSpecDump$' ./internal/spec/` in `looprail/`, with `LOOPRAIL_SPEC_DUMP` set to that folder, and hand the folder to `compare_dump`.

## Notes from the port

- A failed `assert` ends the test. A test over many cases collects what differs and asserts once, with the list as its message, as the differential test does.
- A `priv` item is private to its file, but its name is the package's: two `priv` items of one name in two files are a `duplicate_definition`. Name a private helper after its file's area, such as `server_entries`, so parallel batches do not collide.
- The test that the package uses only the looprail packages Go's imports finds `looprail.` in a field read too, such as `s.looprail.clone()`: write `"${s.looprail}"`.
- A tuple literal of a loop's binding passed as an argument, as in `f([("c.toml", c.2)])`, can be refused with `BorrowedWrite`: bind a typed `Vec` first.
- `unsupported closure: a closure is second-class` at a call of a function means a local of the same name, such as `let load = …`, hides the function: rename the local.
- A package whose `package.blood` declares no `ffi` cannot `provide { std.os.Libc }`, so the spec's tests cannot start the real script worker. They answer `Check` with Go's answers.
- `LenderKilled` at a `Map.insert` of `x.to_owned()`, where `x` is a view `get_view` gave, means the key moved while the view lived: take the value with `get_cloned`.
- `.None has no expected type` in a `match` arm whose other arm gives an `Option`: give the `let` its type, as `let d: Option<Declaration> = match …`.
- A step's input or until is changed on a copy: take `f.steps[i].input.clone()`, change it, and write it back with `f.steps[i].input = .Some(h)`. A hook such as `Validator.template` that takes `mut f` sees the step as it was last written back.
- `unbound_name: std.buf` means `buf<T>`, the type of `std.json.Value`'s keys and items, is a prelude name: write `buf<str>`.
- `convention_mismatch: takes argument 2 by move` on `m.insert(KEY, v)` counts the map as argument 1: a `const` key, or one a `for` over `keys_view` gives, needs `.clone()`.
- `x.field ?? fallback` on a local's `Option` field is a view of the local, which `view_escapes` refuses to return: write `x.field.clone() ?? fallback`.
- `std.r#test.TempDir.path()` gives a `str`, which takes `.clone()`, not `.to_owned()`.
- A list of tuples of float literals is `untyped_literal` until its `let` names its type, as `Vec<(str, f64)>`.
- `blood lint` advises `for x in mut v` over an index loop that changes `v` element by element.
- `std.Vec.take` needs `std.Default` of the element. A stack of structs pops with `stack.pop() ?? fallback` instead.
- A trait method on a generic parameter, as `r.resolve(x)` for `R: looprail.spec.tmpl.Resolver`, is refused as `dot_call` outside the trait's namespace: write `looprail.spec.tmpl.Resolver.resolve(r, x)`.
- `test` and `loop` are words of Blood and cannot name a local: write `rt` or `looped`.
- A variant of several fields is matched with braces, as `.ModelSuffix { suffix, detail }` and `std.json.Value.Object { keys, values }`. A variant of one field takes `.Str(s)` too.
- `std.test.assert_eq` prints its label alone. Use `assert_msg` with the values when the failure must show them.
- A chain of 1,000 owned `Box<File>`s builds, clones and drops within Blood's stack, natively and under `--tsan`, so `MAX_RUN_DEPTH` bounds the walks that recurse per looprail.

## The rules whose text is ours

The texts of the 219 rules of `rules.go` are looprail's own and stay byte for byte. The messages these rules carry come from a library or the system in Go, so the differential test compares their cases on rule id, field, line and order, never on the message.

| Rule | Go's message comes from |
| ---- | ----------------------- |
| `toml-syntax` | BurntSushi's parse error, after `line %d:` |
| `toml-type` | BurntSushi's decode error, which names Go types |
| `json-object` | `encoding/json`'s error |
| `json-shape` | `encoding/json`'s type error, which `plainJSON` rewords in part |
| `json-encode` | BurntSushi's encoder error |
| `file-read`, `brief-read`, `looprail-path` | Go's `*PathError` text, which the dump writes as `<the system's error>` |
