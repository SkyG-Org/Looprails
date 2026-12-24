# Blood's lrinfo beside Go's

This page covers the Blood port of `looprail/lrinfo` at `blood/lrinfo`: the spec's pages that `looprail spec` prints, a file's static inputs and steps, and `MD`, the Markdown renderer the site and the Spec page build on. It says what each Go name became, how it was held to Go, and what differs. [Where Blood differs from Go](blood-differences.md) links here.

## What each Go name became

| Go | Blood |
| -- | ----- |
| `SpecURI`, `SpecVersion`, `SpecIndex` | `SPEC_URI`, `SPEC_VERSION`, `SPEC_INDEX`, each the owner's constant |
| `ModelsEnv`, `MCPServersEnv` | `MODELS_ENV`, `MCP_SERVERS_ENV` in `kinds_surface.blood`, as literals until `internal/run/kinds` is ported |
| `Spec`, `SpecPageText`, `SpecAll`, `Migrations` | `spec`, `spec_page_text`, `spec_all`, `migrations`, and the same as methods of a `Spec` that `load_spec` builds |
| `SpecPages`, `SpecPageName`, `MigrationPage` | `spec_pages`, `spec_page_name`, `migration_page`. None builds a page |
| `Describe`, `Check`, `Outline` | `describe`, `check`, `outline`. `Checked.looprail` holds what Go embeds |
| `Input`, `Limit`, `Looprail` and their JSON tags | The same structs, and `json`, which `std.json` writes with Go's names and tags |
| `MD` | `md()`, which is `looprail.mdx.Options`: [Blood's Markdown beside Go's](blood-markdown.md) |
| `MD.HTML`, `Sections`, `Inline` | `html`, `sections`, `inline`, and `html_with`, `sections_with`, `inline_with` with Go's `Link` and `Rewrite` as closures |
| `Nav`, `Block`, `File` | `looprail.mdx.Nav`, `Block` and `File`. Go's two results are `mdx.Page` and `mdx.Sections` |
| `Esc`, `CodeOpen`, `CodeClose`, `Slot`, `Slug` | `esc`, `code_open`, `code_close`, `slot`, `slug` |

`imports.toml` lets `lrinfo` use `internal/mdx`, `internal/scriptworker`, `internal/spec/schema` and `internal/spec/tomldoc`, with the reason.

## The spec's pages

Go builds the pages once per process with `sync.OnceValues`. Blood has no package variable, and `specdoc.one` rebuilds every page, about half a second, on each call.

- `spec`, `spec_page_text` and `spec_all` each build the pages once, on their call. A program that prints one page, as `looprail spec` does, calls them.
- `migrations` builds them once for all its guides, and not at all when there is none. Go's builds them at most once a process.
- `load_spec` builds them into a `Spec`, whose `index`, `page_text`, `all` and `migrations` build nothing. A caller that serves several pages, as the MCP server and the site do, holds one.
- `Spec.all` calls `specdoc.combine`, which has no `pub`: Blood lets another package call a function with neither marker.
- Building the pages loads each invalid example, so each of them needs `looprail.scriptworker.Check`, as loading a file does.
- A name with no page fails `specdoc.NoPage`, apart from `specdoc.Failed`, so `looprail spec` can tell them apart as Go's `errors.As` does.

## The file's inputs and steps

- `describe` and `check` load with `looprail.spec`, so their errors are its texts, and they differ only where [Where Blood's spec differs from Go's](blood-spec-differences.md) says.
- `Input.default` and `Input.schema` are `looprail.spec.schema` values, which `schema.json_text` writes with members sorted as Go sorts them. `json` puts them in what `std.json` writes, by Go's field names and tags.
- No program in the repo reads that JSON, so `std.json`'s bytes stand, as the owner's rule says. They differ from `json.Marshal`'s where Go escapes `<`, `>` and `&`, and in a NaN default, which Go cannot encode and `std.json` writes as `null`.
- `outline` reads the text with `looprail.spec.tomldoc`, the loader's own reader, and matches keys as the loader does, exactly. So `Kind = "x"` names no field, and `[[STEP.a]]` no step, where BurntSushi matched both in any case.
- A `step.<name>` that is no array of tables, or a `kind`, `description` or `looprail` that is no string, fails the outline, as in Go. A `step` that is no table lists nothing, as in Go.
- A file that starts with a byte order mark fails the outline, as it fails the loader, where BurntSushi skips the mark.

## Markdown, and what stays ours

`MD` is Blood's one Markdown layer, `looprail.mdx` on the vendored `md`, as the owner's rule says. `lrinfo` keeps no Markdown code of its own: `markdown.blood` names `mdx`'s options and functions.

- `mdx` holds the code that `md` has no hook for, as [What stays ours, and why](blood-markdown.md#what-stays-ours-and-why) lists: the HTML writer over `md`'s events, the heading ids, the link rules and the raw HTML rules.
- Go's `MD{Rewrite: f}` keeps its own link rules. Blood takes `Rewrite` only beside a link closure, so a caller that rewrites prose writes the link rules it wants in that closure.

## Safety

GitHub issue #1792: with `Relative: true`, Go keeps a link to `/\host`, `\\host`, `\/host` or ` //host` as a path on the site, and a browser opens another host. Go's `Link` is trusted, so any `javascript:` it returns is drawn.

- `mdx` draws a link only to `http`, `https`, `mailto`, a fragment, or a path a browser keeps on the site, whatever a link closure returns.
- A path stays on the site when it starts with no blank, no two slashes, a backslash counting as one, and holds no control byte. A browser drops leading blanks, and every tab and line break inside an address, so a path with a control byte is refused.
- `hostile_tests.blood` renders 1,161 hostile inputs, 57 destinations in 19 ways to write a link and 78 others, in 16 renders each and one more for each section. Its checker fails on any tag, attribute, value, reference or href outside what the writer draws.
- `a link kept as relative stays on the site in a browser` holds each of #1792's forms, written several ways, to text alone, and a link closure that returns one to no link.

## How it was compared

A throwaway Go program, outside the checkout, rendered each input with Go's `lrinfo.MD` in eleven ways. A temporary Blood test rendered the same through `md()`, and a script compared them, on 2026-12-24. The ways are `{}`, `Relative`, files with slots and pictures, `--web`'s prose, `Sections` with a `Link` that keeps all, a `Link` that rewrites every href, `Sections` with `Relative`, and `Inline` in four of those.

| Corpus | Renders | Same in both |
| ------ | ------- | ------------ |
| Every Markdown file of `docs/`, `site/` and `looprail/lrp`, every spec page and `--all`: 246 documents | 1,476 in the six ways of a page | 1,458. The others are a second `## Vendored packages` in `blood.md`, a second `## The State view` in `site/mds/state-view.md`, and a `\|` in a code span in `blood-regex-errors.md` |
| `Inline` of each line of those documents that is not blank | 55,180 | 54,492. 596 are lines indented four spaces or a tab, and 92 bare links next to a quote or `=`, or ending in `'` |
| 11,999 hostile inputs of the reviewer's, each in all eleven ways | 132,495 HTML pieces | Python's `html.parser` read every one. Blood's held no tag, attribute or href outside what the writer draws; Go's held 4,497 links to a script, data or another host |

- The only page of the site whose anchors change is `site/mds/state-view.md`: its second `## The State view`, line 12, gets `the-state-view-1`. Go gave it the first one's id, so a link to `#the-state-view` still reaches the first.
- A `Link` that rewrites and a `rewrite` closure differ in each render, as [What a reader notices](blood-markdown.md#what-a-reader-notices) says of `rewrite`. No Go caller but a test passes `Rewrite`.
- A heading whose slug is empty keeps Go's `id=""`, or the bare prefix, and an `<a id>` anchor can share an id with another or with a heading, as in Go.
- `describe` of the repo's 170 looprail files gave Go's JSON, `<`, `>` and `&` aside, for the 90 that load, and failed for the 80 that Go fails. `outline` gave Go's steps for the 90.
- Inputs of each shape, doubled from 64 KiB to 1 MiB, rendered in time in proportion to their size: the slowest, 262,144 headings, in half a second.

## What a reader notices

A link to `/\host`, `\\host` or ` //host` with `Relative` is its text in Blood, where Go draws a link to that host, and `\/host` a link to `/host` on the site. Every other difference is a row of [What a reader notices](blood-markdown.md#what-a-reader-notices).

## Where the rest differs from Go

- An `outline` failure reads `toml: line N, <the loader's message>`, or `toml: step.a.kind: not a string`, where Go's reads BurntSushi's words with the last key. Go shows it to a person only.
- A key of a step in another case, as `Kind`, names no field, where Go took it, and of `kind` and `KIND` whichever its map gave last. The loader refuses such a file, as [Where Blood's spec differs from Go's](blood-spec-differences.md) says.
- The tests' spec pages check their scripts with the Go worker, which the tests build with `go build` into `TMPDIR`, in the folder `scriptworker`'s tests use. Go checks them in its own process.

## What a later port will find

- `kinds_surface.blood` holds `MODELS_ENV` and `MCP_SERVERS_ENV`. Name `looprail.run.kinds`' own once it lands, and delete the file.
- `sitegen/guide` passes its `href` as the link closure of `sections_with`, with a rewrite that returns its text. Its `Link` sees each link once, and the `src` of an `<img>` in a block no slot or picture draws, as Go's does on entering.
- A closure's href is drawn only when it is a web or mail link, a fragment or a path on the site. `sitegen`'s anchors and relative links all are.
- `sitegen/guide` names `Nav` and `Block` as `looprail.mdx`'s, so its `[[allow]]` lists `internal/mdx`. `sitegen/build`'s `MD{Relative: true}.HTML` is `md()` with `relative` set, and `.html(src).html`.
- `sitegen`'s Spec page and the MCP server hold one `Spec` from `load_spec`. They provide `looprail.scriptworker.Check`, as `ViaWorker` of a started worker does.
- `looprail spec` calls `spec`, `spec_page_text` or `spec_all` once, and tells `specdoc.NoPage` from `specdoc.Failed` to word its error as Go's `cli/spec.go` does.
- A caller that wants `Rewrite` with `MD`'s own link rules needs `mdx` to make those rules public, such as a `pub fn Options.link`. No Go caller but a test does that today.

## Traps

- `blood test` passes its environment to a test, so a temporary test can read a folder named by a variable, as the comparison did.
- `go test -overlay` adds a test to a Go package that is not internal, and nothing is written into the checkout. The package `lrp` needs `go generate`'s `pack_gen.go`, which `looprail-dev test blood` writes.
- An array literal in `std.test.assert_eq` against a `Vec` is refused as `[T; 3]`: give the `let` its `Vec<T>` type.
- BurntSushi/toml decodes a key that differs from a field's name only in case into that field, in the order of a Go map. A port that reads its struct by hand matches keys as `looprail.spec`'s loader does, exactly.
- `std.json`'s `omit_empty` refuses an `i64`, which has no empty value: `Limit.json` encodes an `Option<i64>`.
