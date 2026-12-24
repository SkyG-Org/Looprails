# Blood's specdoc beside Go's

This page covers the Blood port of `looprail/internal/docgen/specdoc`, the generator of the looprail file-format reference: the model of every table and field, the JSON Schema of the format, the worked examples, the links between the pages and the pages of the LRPs. It says what is ported, how it is held to Go, where it differs, and what an editor of a page changes. [Where Blood differs from Go](blood-differences.md) links here.

## Who owns which file

The package was ported in four batches, and all four are in: the package renders every page of the reference.

| Batch | Go files | Blood files |
| ----- | -------- | ----------- |
| SD1, the model and the schema | `model.go`, `fields.go`, `spec.go`, `metaschema.go`, `links.go`, `proposals.go` | `model.blood`, `fields.blood`, `spec.blood`, `metaschema.blood`, `value.blood`, `links.blood`, `proposals.blood`, `page.blood`, `kinds_surface.blood` |
| SD2, the examples | `examples.go` | `examples.blood` |
| SD3, the other examples and their checks | the seven `*_examples.go`, `check.go`, and the tests in `lrp_examples_test.go`, `declmove_test.go` and `dump_test.go` | `human_examples.blood`, `tmpdir_examples.blood`, `mcp_server_examples.blood`, `wait_examples.blood`, `rule_examples.blood`, `script_examples.blood`, `state_examples.blood`, `check.blood` |
| SD4, the pages | `markdown.go`, `pages.go`, the templates under `pages/`, and the tests in `budget_test.go` and of the pages in `spec_test.go` | `markdown.blood`, `pages.blood`, `actions.blood`, `page.blood`, and `embed_gen.blood`, which packs `pages/` |

## How the model is built

Go builds the model by reflection over `spec.Schema()`, the raw file's struct, and its `toml` and `removed` tags. Blood has no reflection at run time, so `build` walks `looprail.spec.field_tables()`, the table the loader decodes by.

- No list of fields is kept in this package. A `TableDef` names its keys in Go's field order with their shapes, and `FieldDef.table` names the table a `Table` shape holds. `the field table is the one Go derives`, in `internal/spec`, holds the table equal to Go's `fields.json`.
- `fields()` holds the descriptions, by place, as Go's `fields.go` does, and `build` fails on a field with no description and a description with no field, with Go's texts.
- The spec's table was enough: nothing was added to `blood/internal/spec/fields.blood`.
- The derive of [The --std protocol's schema in Blood](blood-protocol.md) does not fit here. It reads a Blood type's fields, and the spec's Blood model is not Go's raw file: it owns its parts and holds values as `toml.Value`.
- `step_field_is_string` stands for Go's `stepFieldKind`. Go reads a step field's own type, so its one `*string`, `provider`, is no string there. Blood's shapes have no pointers, and no kind lists `provider`, which `the model holds every field of Go's structs` holds from `go_type` in `fields.json`.
- The schema is built of `looprail.spec.schema.Value`, Go's `map[string]any`. `encode` writes it with that package's `json_text`, which sorts each object's members as `encoding/json` does, then indents it with `std.json.format_pretty`.

## How the pages are rendered

`pages()` is Go's `Pages`, and `one`, `all`, `list`, `names` and `page_name` are Go's `One`, `All`, `List`, `Names` and `PageName`. `NoPage` is Go's `NoPageError`, and `NoPage.text` its `Error`.

- `defs` lists the pages in the order of the index, as Go's does. `Model.build` renders each, the index last, then resolves the links. With its checks, as `Model.pages` runs it, it checks the LRPs, the since table, the templates, the examples and the links first.
- The templates are a `Map<str, str>` by their path under `pages/`, where Go's are an `fs.FS`. `embedded_templates()` reads them from the pack `embed_gen.blood` holds, and a test passes edited copies, as Go's `changed` does.
- `SpecTables` holds the since table and the deprecated table. Go's renderer reads `spec.SinceTable` and `spec.DeprecatedTable`, package variables a test sets; Blood has none, so `Model.pages` takes them, as `File.deprecations_in` takes its table. `spec_tables()` gives `looprail.spec`'s.
- `pages()` loads each invalid example for the error its page shows, as Go's does, so it needs `looprail.scriptworker.Check`. The tests provide `GoAnswers`.
- Go serves no prebuilt page: its `Pages` loads those examples on every call, with the builtin runtimes in its own process. `worker_works` checks one script first, so a worker that does not start fails the pages, and its failure never stands as an example's error.

### A template and its Blood code

Go runs each template with `text/template`, its delimiters `{%` and `%}`. No template engine is ported. The templates stay the files under `looprail/internal/docgen/specdoc/pages/`, which Go and Blood both render, and `actions.blood` runs their one form of action:

- `{% .Name %}` shows a value: `Renderer.value` matches the name to its Blood value, Go's `r.data`.
- `{% fn arg … %}` calls a function: `Renderer.call` matches the name to its Blood function, Go's `r.funcs`, and `params_of` says what it takes. An argument is a `"string"`, a `` `raw string` ``, a decimal integer, a `.Name`, or a function's name, which is called with no arguments, as text/template calls it.
- Anything else, such as a pipeline, `if`, `range`, a comment, a trim marker, Go's builtins such as `len`, `nil` or another form of number, fails before any action runs. Errors read as text/template's, with the line and the column.
- As text/template's lexer does, the reader looks for `%}` only between words, so a string may hold one.

An editor of a page changes the template alone, as before: its text, a `{% table "name" %}` or any other action of the two forms. A new value or function needs a line in `Renderer.value` or in `Renderer.call` and `params_of`, beside Go's line in `markdown.go`.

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
| Every page's name, path, title, summary and text, served and checked, `All`, and the pages with a deprecated table of three fields | 115 pages twice, 675,885 bytes of `All` | four lines, each a recorded difference of the loader: `toml-syntax`'s two, `whole-number-range` and `schema-pattern` |
| What generated actions give, or the error they fail with, beside text/template with the same delimiters and functions | 9,000 texts | none renders other text; 1,121 that Go renders are refused, each a form the reader lacks; the errors of 6,514 that both refuse differ |

The 347 examples were dumped again for SD3 on 2026-12-24, with an overlay file in `internal/spec` that recorded each script the builtin runtimes checked. `check_tests.blood`'s `GoAnswers` holds those eight answers.

The review ran the comparison again on branch `blood` after its merge of `main`, which changed 34 of the 51 record pages, and found no difference.

SD3's review dumped the 347 examples again with Go's actual errors and rules, and found the same three differences, on SD3's base and on the loader of branch `blood` with its follow-up batch. Twelve mutations of the examples, a changed message of the loader, nine faults of the since table and a changed script each failed, and the since faults with Go's texts.

SD4's pages were dumped from Go on 2026-12-24 the same way, and compared byte for byte: four lines differed, each listed below.

SD4's review dumped them again with its own overlay test: every page served and checked, `All`, `List`, `Names`, `One` of every name and six others, and `PageName` of 260 typed names. The same four lines differed, and nothing else. A deprecated table of five fields, two by LRPs that do not exist, with `<`, `>`, `|`, backticks and a newline in its texts, gave Go's bytes, served and checked.

The review's fuzzing found the reader taking a name as a string argument, `{% table step %}`, which Go refuses, and `010` as ten, which Go reads as octal eight. It refused a string holding `%}`, which Go takes. Each now reads as Go's.

Eleven mutations of the renderer each failed `every page is the one Go writes`. They changed a table cell, a since link, a deprecation mark, the order of an example's files and a rule index row. They changed a kind header, the newlines at a page's end, a heading level, an escaped angle, the order of the pages and the escaping of a description. Escaping the type cell is an equivalent mutation: no type holds a `|`.

The permanent tests hold what the comparison found:

- `every page is the one Go writes` runs Go's generator through a test that `go test -overlay` adds to Go's package from a scratch folder, so nothing is written into the checkout. It holds every served page, the whole document and the pages with a deprecated table to Go's bytes. `loader_differences` lists the four lines the Blood loader's own messages change, and fails when one of them is not on its page once. A change of one word of the renderer, `Loads.` to `Load.`, failed it.
- `a template's actions read as text/template's` holds 33 texts and errors to Go's, and two of this reader's own errors.
- `the pages fail when the script worker does not start` gives the pages a worker whose program does not exist, and holds `worker_works`' error.
- `the schema is the one Go writes` holds the bytes of `looprail/looprail.schema.json`, which `looprail-dev gen` writes from Go.
- `the model holds every field of Go's structs` runs Go's specdump, as `internal/spec`'s field test does, and fails when a field of Go's structs has no row of the model, or a row no field. It needs `go`, which the dev shell gives, and `looprail-dev test blood` runs `go generate` first.
- `every example does what it says` runs `checked_examples` on all 347 examples, as Go's generator does before it writes a page, and `example_errors` gives the same errors. `the examples match the schema` takes every example too. `the schema agrees with the loader` holds 110 files, as TOML and as JSON, to the same verdict from the schema and from `looprail.spec.parse`.
- `the spec dump's inputs are Go's` runs Go's `TestSpecDumpInputs` into a scratch folder and holds every example and every TOML block of the LRPs, moved by `with_schemas` and `with_named_agents`, to Go's text. A drift in a ported example or in `declmove_tests.blood` fails there.
- `all holds every rule the loader raises` reads Blood's loader, every file under `internal/spec`, and fails on a rule id it names that `all_rules` lacks. A `RuleDef` that no `register` adds, or a third package's rules, would otherwise have no example and no row in the spec, and nothing would say so.
- `every since is checked` fails once a since of `looprail.spec.since_table()` names another version than its LRP's. The proof changed `step.when` to `0.2.0` in a scratch copy, which failed with `the since of step.when is 0.2.0, but LRP-0019 was implemented in 0.1.0`.
- `links resolve, check and combine as Go's do` holds Go's results for eight sets of pages, a non-ASCII heading and a link holding a no-break space among them.
- `internal/spec`'s differential test loads every example of the package too, in its corpus `specdoc`. Two are among its `expected_differences`, `whole-number-range` and `schema-pattern`, and `toml-syntax`'s rule is one whose text it never compares.

When the LRPs under `looprail/lrp` change, six things here read them:

- `the proposals are pages` reads `looprail.lrp.embedded()`, the pack in `blood/lrp/embed_gen.blood`, which `looprail-dev gen` writes.
- `the model holds every field of Go's structs` runs Go's specdump, which builds `lrp` from the `pack_gen.go` that `go generate` writes.
- `internal/spec`'s differential test counts the LRPs' TOML blocks in its corpus `lrp`.
- The tests of `lrp_examples_tests.blood` load the examples of LRP-0024 to LRP-0045, as Go's do, and pass on the pack that holds LRP-0049.
- `a breaking proposal needs its guide` reads `looprail/lrp/proposals` and `migrations` from the disk, as Go's test does, and renders the pages of a made-up set.
- `every page is the one Go writes` holds the record pages to Go's, which Go builds from the same pack.

## Where it differs from Go

- `embedded_records` builds the record pages on each call. Go builds them once with `sync.OnceValue`, and Blood has no package variable. `list`, `names` and `page_name` build them on each call too, in about 5 to 8 ms.
- `one` renders every page, as Go's `One` does, in about half a second, where Go's took under 35 ms in the same dump. A caller that serves pages per request holds them, as [What a later port will find](#what-a-later-port-will-find) says.
- Three examples show the Blood loader's error on the rule pages: `toml-syntax`, whose error holds code, so it leaves the sentence for a block of its own, `whole-number-range` and `schema-pattern`. Every other byte is Go's.
- The actions read only the form above. A string takes the escapes `\\`, `\"`, `\n`, `\t`, `\r` and `\u` with four hex digits, and an action that does not close fails as `unclosed action`, where Go's lexer names what it found. A number with a leading zero, which Go reads as octal, fails.
- `pages`, `one` and `all` need `looprail.scriptworker.Check` to load the examples of the builtin runtimes, which Go checks in its own process. A worker that does not start fails them at once, and one that writes no hello after its start timeout, 10 seconds.
- A missing template fails `open <name>: file does not exist`, as Go's `fs.ReadFile` of an embedded file does.
- The budget tests read Go's `[\pL\pN]` with the vendored `regex`, whose Unicode tables are 16.0.0, and split sentences by hand on Go's five ASCII blanks.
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
- `actions.blood`, which runs the templates' actions, as above: no template engine exists for Blood.
- `counts_lines` is Go's `\bline \d+`, matched by hand, as the vendored `regex`'s `\b` and `\d` are Unicode's.
- `trim_one_newline`, `trim_leading_newlines` and `trim_slashes` are Go's `strings.TrimPrefix`, `TrimLeft` and `Trim` of one byte, and `trim_suffix` is `TrimSuffix` on `std.text.strip_suffix`. `escape_angles` and `walks_before`, the order of `fs.WalkDir`, are Go's own code.

## Where the schema describes Go's loader

The schema is Go's, byte for byte, so where Blood's loader differs from Go's it describes Go. The review held 6,916 generated files, as TOML and as JSON, to the schema, Go's loader and Blood's. Each place they part needs the owner's decision, in the format's LRP or in the loader:

- A TOML file that starts with a byte order mark: the schema and Go take it, and Blood refuses it, as [Blood's TOML](blood-toml.md) says. A schema cannot see the mark.
- A JSON key written twice: the schema and Go take it, Go keeping the last, and Blood refuses it.
- Nesting: Blood's TOML reads at most 64 levels from the file's root, and its JSON at most 128. The schema and Go have no limit, and JSON Schema has no keyword for one.
- Key case and a table field given another value: the schema and Blood refuse both, and Go takes them. Blood agrees with the schema there.
- Both loaders read `config.tmpdirs.<name>.max_size = ""` as unset, and the schema refuses it: Go's `fields.go` lacks `Blank` there.

## What a later port will find

- `kinds_surface.blood` holds the four names `markdown.go` reads from `internal/run/kinds`, which has no port yet. Swap each for the port's own once it lands, and delete the file.
- A caller of `pages`, `one` or `all`, as `looprail spec` and the MCP tools will be, provides `looprail.scriptworker.Check`, the worker, as `looprail.spec.parse` needs it.
- The MCP server should build `pages()` once, on its first request for a page, and keep the list in its own state: the pages are fixed once the binary is built, and `one` costs half a second a call. `looprail spec` renders once per run, so it may call `one`.
- `described` is in `fields.blood`, beside the tables it checks, and `RULE_SECTION` and `no_example` in `check.blood`, where Go keeps them in `markdown.go` and `check.go`.
- `the model holds every field of Go's structs`, `the spec dump's inputs are Go's`, `all holds every package's rules` and `every page is the one Go writes` run or read Go. `looprail-dev test blood` runs `go generate` first, which `lrp`'s pack needs.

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
- A test file's functions share the package's names: a `fn shown` in `schemacheck_tests.blood` and another in `actions.blood` are `duplicate_definition`.
- `std.text.Char` has no `from_u32`: `std.text.Char.check(v)` gives an `Option<Char>`.
- `go test -overlay` adds a Go test to a Go package with nothing written into the checkout. With `go -C ../looprail`, the overlay's paths are relative to `looprail/`, as `dump_go_pages` writes them.
- `try` refuses a call that names two failures, as `one` does: `try { one(x)?; "" } catch { NoPage { name } => …, Failed { text } => … }` takes both.
