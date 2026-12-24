# Blood's specdoc beside Go's

This page covers the Blood port of `looprail/internal/docgen/specdoc`, the generator of the looprail file-format reference: the model of every table and field, the JSON Schema of the format, the worked examples, the links between the pages and the pages of the LRPs. It says what is ported, how it is held to Go, where it differs, and what the batches still to come will find. [Where Blood differs from Go](blood-differences.md) links here.

## Who owns which file

The package is ported in four batches. Batches SD1, SD2 and SD3 are in, and SD4 builds on them.

| Batch | Go files | Blood files |
| ----- | -------- | ----------- |
| SD1, the model and the schema | `model.go`, `fields.go`, `spec.go`, `metaschema.go`, `links.go`, `proposals.go` | `model.blood`, `fields.blood`, `spec.blood`, `metaschema.blood`, `value.blood`, `links.blood`, `proposals.blood`, `page.blood`, `kinds_surface.blood` |
| SD2, the examples | `examples.go` | `examples.blood` |
| SD3, the other examples and their checks | the seven `*_examples.go`, `check.go`, and the tests in `lrp_examples_test.go`, `declmove_test.go` and `dump_test.go` | `human_examples.blood`, `tmpdir_examples.blood`, `mcp_server_examples.blood`, `wait_examples.blood`, `rule_examples.blood`, `script_examples.blood`, `state_examples.blood`, `check.blood` |
| SD4, the pages | `markdown.go`, `pages.go`, `pages/` | to come, beside `embed_gen.blood`, which packs `pages/` already |

## How the model is built

Go builds the model by reflection over `spec.Schema()`, the raw file's struct, and its `toml` and `removed` tags. Blood has no reflection at run time, so `build` walks `looprail.spec.field_tables()`, the table the loader decodes by.

- No list of fields is kept in this package. A `TableDef` names its keys in Go's field order with their shapes, and `FieldDef.table` names the table a `Table` shape holds. `the field table is the one Go derives`, in `internal/spec`, holds the table equal to Go's `fields.json`.
- `fields()` holds the descriptions, by place, as Go's `fields.go` does, and `build` fails on a field with no description and a description with no field, with Go's texts.
- The spec's table was enough: nothing was added to `blood/internal/spec/fields.blood`.
- The derive of [The --std protocol's schema in Blood](blood-protocol.md) does not fit here. It reads a Blood type's fields, and the spec's Blood model is not Go's raw file: it owns its parts and holds values as `toml.Value`.
- `step_field_is_string` stands for Go's `stepFieldKind`. Go reads a step field's own type, so its one `*string`, `provider`, is no string there. Blood's shapes have no pointers, and no kind lists `provider`, which `the model holds every field of Go's structs` holds from `go_type` in `fields.json`.
- The schema is built of `looprail.spec.schema.Value`, Go's `map[string]any`. `encode` writes it with that package's `json_text`, which sorts each object's members as `encoding/json` does, then indents it with `std.json.format_pretty`.

## How it is held to Go

Go's results were dumped on 2026-12-24 by a throwaway test, run with `go test -overlay` beside the Go package and outside the checkout. The overlay also carried `lrp`'s `pack_gen.go` and `docs.pack`, generated into the scratch folder. Blood's were dumped by a throwaway test, and the two compared as JSON values.

| What | Cases | Differences |
| ---- | ----- | ----------- |
| The model: each table's name, title, place and anchor, and each row's key, place, type, required, description, `not` and rules, in order | 35 tables, 153 rows | none |
| Each entry of `fields`, `tables`, `kindDescs`, `kindOutputDescs`, `groupDescs` and `providerDescs`, and the texts of the reserved names and the harnesses | 153 fields, 35 tables, 51 descriptions | none |
| The JSON Schema | 85,414 bytes | none: the same bytes as `looprail/looprail.schema.json` |
| Each example's name, section, title, text, files and expectation, and the message and rules loading it gives | 347 examples | three, each a recorded difference of the loader: `toml-syntax`, `whole-number-range` and `schema-pattern` |
| Each record page's name, path, title, summary and body, for the embedded LRPs | 51 pages | none |
| `anchorsOf`, `anchorPages`, `resolveLinks`, `checkLinks` and `combine` on sets of pages | 311 sets | none, once a link's target stops at Go's five ASCII blanks |

The 347 examples were dumped again for SD3 on 2026-12-24, with an overlay file in `internal/spec` that recorded each script the builtin runtimes checked. `check_tests.blood`'s `GoAnswers` holds those eight answers.

The review ran the comparison again on branch `blood` after its merge of `main`, which changed 34 of the 51 record pages, and found no difference.

SD3's review dumped the 347 examples again with Go's actual errors and rules, and found the same three differences, on SD3's base and on the loader of branch `blood` with its follow-up batch. Twelve mutations of the examples, a changed message of the loader, nine faults of the since table and a changed script each failed, and the since faults with Go's texts.

The permanent tests hold what the comparison found:

- `the schema is the one Go writes` holds the bytes of `looprail/looprail.schema.json`, which `looprail-dev gen` writes from Go.
- `the model holds every field of Go's structs` runs Go's specdump, as `internal/spec`'s field test does, and fails when a field of Go's structs has no row of the model, or a row no field. It needs `go`, which the dev shell gives, and `looprail-dev test blood` runs `go generate` first.
- `every example does what it says` runs `checked_examples` on all 347 examples, as Go's generator does before it writes a page, and `example_errors` gives the same errors. `the examples match the schema` takes every example too. `the schema agrees with the loader` holds 110 files, as TOML and as JSON, to the same verdict from the schema and from `looprail.spec.parse`.
- `the spec dump's inputs are Go's` runs Go's `TestSpecDumpInputs` into a scratch folder and holds every example and every TOML block of the LRPs, moved by `with_schemas` and `with_named_agents`, to Go's text. A drift in a ported example or in `declmove_tests.blood` fails there.
- `all holds every rule the loader raises` reads Blood's loader, every file under `internal/spec`, and fails on a rule id it names that `all_rules` lacks. A `RuleDef` that no `register` adds, or a third package's rules, would otherwise have no example and no row in the spec, and nothing would say so.
- `every since is checked` fails once a since of `looprail.spec.since_table()` names another version than its LRP's. The proof changed `step.when` to `0.2.0` in a scratch copy, which failed with `the since of step.when is 0.2.0, but LRP-0019 was implemented in 0.1.0`.
- `links resolve, check and combine as Go's do` holds Go's results for eight sets of pages, a non-ASCII heading and a link holding a no-break space among them.
- `internal/spec`'s differential test loads every example of the package too, in its corpus `specdoc`. Two are among its `expected_differences`, `whole-number-range` and `schema-pattern`, and `toml-syntax`'s rule is one whose text it never compares.

When the LRPs under `looprail/lrp` change, five things here read them:

- `the proposals are pages` reads `looprail.lrp.embedded()`, the pack in `blood/lrp/embed_gen.blood`, which `looprail-dev gen` writes.
- `the model holds every field of Go's structs` runs Go's specdump, which builds `lrp` from the `pack_gen.go` that `go generate` writes.
- `internal/spec`'s differential test counts the LRPs' TOML blocks in its corpus `lrp`.
- The tests of `lrp_examples_tests.blood` load the examples of LRP-0024 to LRP-0045, as Go's do, and pass on the pack that holds LRP-0049.
- `a breaking proposal needs its guide` reads `looprail/lrp/proposals` and `migrations` from the disk, as Go's test does.

## Where it differs from Go

- `embedded_records` builds the record pages on each call. Go builds them once with `sync.OnceValue`, and Blood has no package variable.
- The links and the headings are found with the vendored `regex`, whose captures are leftmost-first as Go's are. Its `\s` is Unicode's, where Go's is five ASCII blanks, so the link pattern names those five. It then read every record page and every set of pages as Go's `regexp` does.
- `Page.text` is a `str`, where Go's `Text` is a `[]byte`, and `combine` returns the text alone: Go's error is always nil.
- `Example.files` is a list of pairs, where Go's is a map. Loading writes them all before it reads, so the order changes nothing there. A page shows them sorted by name, as Go's `markdown.go` does, so SD4 sorts them.
- The tests' JSON Schema checker is Go's `schemacheck_test.go`, ported. Go decodes the instance with `encoding/json`, so every number is a `float64`: here a float with no fraction is an integer, and a pattern is matched by the vendored `regex`.
- `example_errors` loads the examples in turn, where Go loads them side by side: its result is a map, so the order changes nothing.
- `normalize` puts `<the system's error>` in place of `std.sys`'s texts of a missing file, a path through a file, a folder and a refusal, and `<the JSON decoder's error>` in place of `std.json.Bad.format_in`'s words, where Go replaces its C library's and `encoding/json`'s.
- Two examples hold Go's own words in `err`: `toml-syntax`, which Blood's TOML reader reports on line 10 in its own words, and `whole-number-range`, whose value the vendored `toml` writes as `1e300`. `blood_errs` gives the text Blood expects of each, with the reason. The examples themselves stay Go's, as the dump test holds.
- `all_rules` is Go's `rules.All`. Go's `spec/tmpl` registers its rules when the binary starts, as `spec` imports it, so `all_rules` registers `spec`'s and `spec/tmpl`'s itself. `imports.toml` allows the use.
- A system error while loading an example, such as a folder that cannot be made, reads as the example's error with no rule, as Go's does.
- The tests read TOML with the vendored `toml` and `looprail.spec.to_schema`, where Go's use BurntSushi, and write it as JSON with `toml.encode_json`, which keeps `2.0` a float, as Go's `keepFloats` does.

The code kept beside Blood's libraries, and why:

- `value.blood`'s `kw_` helpers and member edits stand for Go's map literals, `maps.Copy` and `delete`.
- `find_all` and `replace_group` turn the vendored `regex`'s captures into Go's `FindAllStringSubmatch` and `ReplaceAllString` with `$1`.
- `trim_newlines` is Go's `strings.TrimRight(s, "\n")`, on `std.text.rskip_bytes`: `std.text.trim_end` trims all white space.
- `proposal_number` is Go's `%04d`, cut from `looprail.lrp.id`, whose padding is private.
- `cat` is Go's `+` of strings, where an example joins a raw string or a call: `str` has no `+`.
- `replace_matches` is Go's `ReplaceAllLiteralString`, on `find_all`.
- `blood_errs`, above, and `go_list`, Go's `%q` of a `[]string`, which `check_examples` writes into a failure.

## Where the schema describes Go's loader

The schema is Go's, byte for byte, so where Blood's loader differs from Go's it describes Go. The review held 6,916 generated files, as TOML and as JSON, to the schema, Go's loader and Blood's. Each place they part needs the owner's decision, in the format's LRP or in the loader:

- A TOML file that starts with a byte order mark: the schema and Go take it, and Blood refuses it, as [Blood's TOML](blood-toml.md) says. A schema cannot see the mark.
- A JSON key written twice: the schema and Go take it, Go keeping the last, and Blood refuses it.
- Nesting: Blood's TOML reads at most 64 levels from the file's root, and its JSON at most 128. The schema and Go have no limit, and JSON Schema has no keyword for one.
- Key case and a table field given another value: the schema and Blood refuse both, and Go takes them. Blood agrees with the schema there.
- Both loaders read `config.tmpdirs.<name>.max_size = ""` as unset, and the schema refuses it: Go's `fields.go` lacks `Blank` there.

## What SD4 will find

- `Example` and `section_examples()` are in `examples.blood`, and `examples()` in `rule_examples.blood` joins every list in Go's order.
- `check.blood` holds Go's `check.go` whole: `checked_examples`, `example_errors`, `rule_examples`, `check_since`, `no_example` and `RULE_SECTION`, which Go declares in `markdown.go`. `Example.load` makes a folder with `std.r#test.TempDir`, std's temp folder.
- A caller of `checked_examples` or `example_errors` provides `looprail.scriptworker.Check`, the worker, as `looprail.spec.parse` needs it. The tests provide `GoAnswers`.
- `the model holds every field of Go's structs`, `the spec dump's inputs are Go's` and `all holds every package's rules` run or read Go. `looprail-dev test blood` runs `go generate` first, which `lrp`'s pack needs.
- Two Go tests wait for the pages. `TestFieldTablesMarkADeprecatedField` renders `steps.md` with a `DeprecatedTable` set by the test: Blood has no package variable, so SD4 passes the table to the renderer, as `File.deprecations_in` takes one. `a breaking proposal needs its guide` holds the LRPs' check and the guide's record page, and SD4 adds that `pages` renders it.
- The other Go tests of the pages and the budget belong to SD4: `budget_test.go`, and the pages, links and determinism tests of `spec_test.go`.
- `described` is in `fields.blood`, beside the tables it checks, where Go keeps it in `markdown.go`.
- `page.blood` holds `Page`, `PageDef`, `INDEX_NAME` and `cell`, which Go declares in `pages.go` and `markdown.go`. SD4 takes that file over and keeps those names and fields.
- `kinds_surface.blood` holds the four names `markdown.go` reads from `internal/run/kinds`, which has no port yet. Swap each for the port's own once it lands, and delete the file. `install`'s `schema_url()` and `TOMBI_GLOB` are ported already.
- `Model` keeps Go's `order` and its tables by name, `Model.table`, for the renderer's `{% table %}`. `Model.schema` takes the model by reference and changes nothing, where Go's changes the model it writes.
- `resolve_links`, `check_links` and `combine` take the pages SD4 renders, and `record_defs` gives the record pages in the order of the index.

## Notes from the port

- `regex.find(m, s)` is a free function, and `m.captures_all(s)` a method of `regex.Matcher`: `m.find(s)` is refused as `dot_call`. A `Captures`' `group(i)` gives the span of group `i`.
- An array literal bound by a `let` is a fixed array, `[str; 6]`, which a `Vec<str>` parameter refuses: give the `let` its type.
- `not` and `where` can name a field.
- `r[0..1].to_owned()` on a slice of a borrowed `str` inside an interpolation is refused as `dot_call`: bind it first, as `let head: str = r[0..1].clone()`.
- A function another package declares with neither `pub` nor `priv` can be called from this one, but Blood's guide calls that a gap: `looprail.spec.schema.json_text`, which `encode` calls, is `pub`.
- A test helper declared `priv` in one `_tests.blood` file is refused from another: leave the marker off.
- `$` ends a pattern in a Blood string only as `$$`: `"outputs$"` interpolates. Write `"outputs$$"`, as `declmove_tests.blood`'s patterns do.
- `x ?? y` takes an `Option`: `(try s.find(t)) ?? 0` is refused. Match the `Result`, as `before_first` does.
- `@std.Json(default)` refuses a field that has an initializer: drop the `= ""`.
