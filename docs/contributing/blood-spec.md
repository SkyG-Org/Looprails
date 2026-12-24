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
| B4, references and the state | `refs.blood`, `request.blood`, `state.blood` |
| B5, agents, decision models and MCP servers | `agents.blood`, `decisionmodels.blood`, `mcpservers.blood` |
| B6, human and wait steps | `human.blood`, `wait.blood`, `waitapi.blood` |
| B7, scripts | `script.blood` |
| B8, runs and the API after loading | `runs.blood`, `sets.blood`, `pin.blood`, `fixstep.blood`, `deprecated.blood`, `sincecheck.blood` |

- Each stub holds its area's types, ported whole from Go, and its hooks: one function per Go validator method that another area or the pipeline calls, with an empty body.
- A helper or table one area's Go file holds and another's reads, such as `bad_name`, `env_name`, `value_type`, `parse_duration` or `kind_denies`, is in its owner's file too: ported when it is a few lines, a stub otherwise. `Files.load_runs` goes with `File.load_runs_in` in `runs.blood`, so B2b calls nothing of B8's.
- A hook that reads a file, as `read_brief`, `refs`, `operator`, `script`, `step` and `validate` do, says `needs { std.sys.Fs }`. Its stub calls `std.sys.Fs.exists` until it is filled, since `blood lint` refuses a `needs` that nothing reaches. B7's checks of a builtin runtime, through a Go worker, may need `std.sys.Process` on the same chain.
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

`to_schema` turns a `toml.Value` into `spec/schema`'s `Value`, a date into its text, and `to_tmpl` turns that into `spec/tmpl`'s. Each walks with stacks of its own. Every Go type switch that meets a list of tables, `[]map[string]any`, treats it as a `[]any`, so `toml.Value`, which has one kind of list, loses nothing they tell apart.

## Where Blood differs from Go

- A file's keys match the format's fields exactly. BurntSushi, which Go reads TOML with, matches them ignoring case, so Go loads `Kind = "shell"` as `kind`.
- A key the format does not have is found by a walk of the document in the order it is written, as batch B2b writes it. Go's order is BurntSushi's.
- Go's `any` can hold a JSON number as written, a `json.Number`, where `toml.Value` holds an integer or a float, so batch B2b reads each JSON number as one of those.
- A date reaches `spec/schema` as its text. Go hands the schema a `time.Time`, which matches no JSON type, so a date default passes a `string` schema in Blood and fails in Go. Under a schema of `{}`, a run gets a date default as its text, where Go hands on the time.
- A value in a message, such as that of `whole-number`, is written by the vendored `toml`'s JSON writer, and an enum's values by `spec/schema`'s. Go writes `json.Marshal`'s text, which escapes `<`, `>` and `&`, and gives a local date the host's zone.
- `check_inputs` and `check_outputs` take `spec/schema`'s `Value`. Go's `Normalize` is `spec/schema`'s `numbers`, which keeps `3.0` a float.
- A derived `==` on a recursive enum recurses, and overflows the stack on a value nested about 5,000 deep.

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
