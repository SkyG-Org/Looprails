# Blood's specdoc beside Go's

This page covers the Blood port of `looprail/internal/docgen/specdoc`, the generator of the looprail file-format reference: the model of every table and field, the JSON Schema of the format, the worked examples, the links between the pages and the pages of the LRPs. It says what is ported, how it is held to Go, where it differs, and what the batches still to come will find. [Where Blood differs from Go](blood-differences.md) links here.

## Who owns which file

The package is ported in four batches. Batches SD1 and SD2 are in, and SD3 and SD4 build on them.

| Batch | Go files | Blood files |
| ----- | -------- | ----------- |
| SD1, the model and the schema | `model.go`, `fields.go`, `spec.go`, `metaschema.go`, `links.go`, `proposals.go` | `model.blood`, `fields.blood`, `spec.blood`, `metaschema.blood`, `value.blood`, `links.blood`, `proposals.blood`, `page.blood`, `kinds_surface.blood` |
| SD2, the examples | `examples.go` | `examples.blood` |
| SD3, the other examples and their checks | the six `*_examples.go`, `check.go` | to come |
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
| Each example's name, section, title, text, files and expectation, and the message and rules loading it gives | 71 examples | none |
| Each record page's name, path, title, summary and body, for the embedded LRPs | 51 pages | none |
| `anchorsOf`, `anchorPages`, `resolveLinks`, `checkLinks` and `combine` on sets of pages | 311 sets | none, once a link's target stops at Go's five ASCII blanks |

The review ran the comparison again on branch `blood` after its merge of `main`, which changed 34 of the 51 record pages, and found no difference.

The permanent tests hold what the comparison found:

- `the schema is the one Go writes` holds the bytes of `looprail/looprail.schema.json`, which `looprail-dev gen` writes from Go.
- `the model holds every field of Go's structs` runs Go's specdump, as `internal/spec`'s field test does, and fails when a field of Go's structs has no row of the model, or a row no field. It needs `go`, which the dev shell gives, and `looprail-dev test blood` runs `go generate` first.
- `the section examples do what they say` loads each example, as Go's `checkExamples` holds it. `the schema agrees with the loader` holds 110 files, as TOML and as JSON, to the same verdict from the schema and from `looprail.spec.parse`.
- `links resolve, check and combine as Go's do` holds Go's results for eight sets of pages, a non-ASCII heading and a link holding a no-break space among them.
- `internal/spec`'s differential test loads every example of the package too, in its corpus `specdoc`. None of the 71 here is among its `expected_differences`, so none differs by one of the loader's recorded differences.

When the LRPs under `looprail/lrp` change, three things here read them:

- `the proposals are pages` reads `looprail.lrp.embedded()`, the pack in `blood/lrp/embed_gen.blood`, which `looprail-dev gen` writes.
- `the model holds every field of Go's structs` runs Go's specdump, which builds `lrp` from the `pack_gen.go` that `go generate` writes.
- `internal/spec`'s differential test counts the LRPs' TOML blocks in its corpus `lrp`.

## Where it differs from Go

- `embedded_records` builds the record pages on each call. Go builds them once with `sync.OnceValue`, and Blood has no package variable.
- The links and the headings are found with the vendored `regex`, whose captures are leftmost-first as Go's are. Its `\s` is Unicode's, where Go's is five ASCII blanks, so the link pattern names those five. It then read every record page and every set of pages as Go's `regexp` does.
- `Page.text` is a `str`, where Go's `Text` is a `[]byte`, and `combine` returns the text alone: Go's error is always nil.
- `Example.files` is a list of pairs, where Go's is a map. Loading writes them all before it reads, so the order changes nothing there. A page shows them sorted by name, as Go's `markdown.go` does, so SD4 sorts them.
- The tests' JSON Schema checker is Go's `schemacheck_test.go`, ported. Go decodes the instance with `encoding/json`, so every number is a `float64`: here a float with no fraction is an integer, and a pattern is matched by the vendored `regex`.
- The tests read TOML with the vendored `toml` and `looprail.spec.to_schema`, where Go's use BurntSushi, and write it as JSON with `toml.encode_json`, which keeps `2.0` a float, as Go's `keepFloats` does.

The code kept beside Blood's libraries, and why:

- `value.blood`'s `kw_` helpers and member edits stand for Go's map literals, `maps.Copy` and `delete`.
- `find_all` and `replace_group` turn the vendored `regex`'s captures into Go's `FindAllStringSubmatch` and `ReplaceAllString` with `$1`.
- `trim_newlines` is Go's `strings.TrimRight(s, "\n")`, on `std.text.rskip_bytes`: `std.text.trim_end` trims all white space.
- `proposal_number` is Go's `%04d`, cut from `looprail.lrp.id`, whose padding is private.

## Where the schema describes Go's loader

The schema is Go's, byte for byte, so where Blood's loader differs from Go's it describes Go. The review held 6,916 generated files, as TOML and as JSON, to the schema, Go's loader and Blood's. Each place they part needs the owner's decision, in the format's LRP or in the loader:

- A TOML file that starts with a byte order mark: the schema and Go take it, and Blood refuses it, as [Blood's TOML](blood-toml.md) says. A schema cannot see the mark.
- A JSON key written twice: the schema and Go take it, Go keeping the last, and Blood refuses it.
- Nesting: Blood's TOML reads at most 64 levels from the file's root, and its JSON at most 128. The schema and Go have no limit, and JSON Schema has no keyword for one.
- Key case and a table field given another value: the schema and Blood refuse both, and Go takes them. Blood agrees with the schema there.
- Both loaders read `config.tmpdirs.<name>.max_size = ""` as unset, and the schema refuses it: Go's `fields.go` lacks `Blank` there.

## What SD3 and SD4 will find

- `Example` and `section_examples()` are in `examples.blood`. SD3 adds its examples as functions of their own and joins them in Go's order, as Go's `examples` is `slices.Concat` of the lists, `sectionExamples` first.
- `examples_tests.blood` holds `load_example`, Go's `load` and `loadIn`, for the tests, and `spec_tests.blood` holds the `NoScripts` check, which fails a load that reaches a script. SD3's script examples need the real worker, or Go's answers, as `internal/spec`'s `GoCheck` gives them.
- SD3 ports `check.go`: `checkExamples`, `ruleExamples`, `normalize`, `checkSince` and `noExample`. `the section examples do what they say` and `the examples match the schema` then take every example.
- No test here fails on a changed since in `internal/spec`'s `since.blood`: Go's `checkSince`, which SD3 ports, holds it.
- `described` is in `fields.blood`, beside the tables it checks, where Go keeps it in `markdown.go`.
- `page.blood` holds `Page`, `PageDef`, `INDEX_NAME` and `cell`, which Go declares in `pages.go` and `markdown.go`. SD4 takes that file over and keeps those names and fields.
- `kinds_surface.blood` holds the four names `markdown.go` reads from `internal/run/kinds`, which has no port yet. Swap each for the port's own once it lands, and delete the file. `install`'s `schema_url()` and `TOMBI_GLOB` are ported already.
- `Model` keeps Go's `order` and its tables by name, `Model.table`, for the renderer's `{% table %}`. `Model.schema` takes the model by reference and changes nothing, where Go's changes the model it writes.
- `resolve_links`, `check_links` and `combine` take the pages SD4 renders, and `record_defs` gives the record pages in the order of the index.
- The remaining Go tests of the package belong to SD3 and SD4: the pages, the budget, the LRPs' examples and the dump's inputs.

## Notes from the port

- `regex.find(m, s)` is a free function, and `m.captures_all(s)` a method of `regex.Matcher`: `m.find(s)` is refused as `dot_call`. A `Captures`' `group(i)` gives the span of group `i`.
- An array literal bound by a `let` is a fixed array, `[str; 6]`, which a `Vec<str>` parameter refuses: give the `let` its type.
- `not` and `where` can name a field.
- `r[0..1].to_owned()` on a slice of a borrowed `str` inside an interpolation is refused as `dot_call`: bind it first, as `let head: str = r[0..1].clone()`.
- A function another package declares with neither `pub` nor `priv` can be called from this one, but Blood's guide calls that a gap: `looprail.spec.schema.json_text`, which `encode` calls, is `pub`.
- A test helper declared `priv` in one `_tests.blood` file is refused from another: leave the marker off.
