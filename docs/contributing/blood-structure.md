# The structure rules in Blood

This page lists each rule that Go's `looprail/internal/structure` holds the Go module to, and says how the same rule holds the Blood code under `blood/`. [The structure checks](structure.md) says what Go's gates fail on. [The Blood structure gates](blood-structure-gates.md) says what `blood/internal/structure` fails on and how to answer it.

## What blood tells a check about the workspace

Blood has no library that parses Blood for a program of ours. So the gates ask `blood` itself, and read its JSON, never the text of a source. Each command runs in `blood/`, against the store looprail-dev gives it.

| Command | Gives | Leaves out |
| ------- | ----- | ---------- |
| `blood --json map --deps --limit N` | Each pair of folders where one's sources name the other's, as `{from, to, count}`, folders under `vendor/` too. The names are resolved, so a string or a comment that holds `looprail.x` is no reference | The test files, std, and any pair past the limit, which is 25 by default |
| `blood --json map --outline --limit N <dirs>` | Each definition of the non-test files: its full name, file, folder, kind, visibility, signature, and its count of expressions, branches, callers and callees | Its line, its body and its value. The test files |
| `blood --json map --sig` or `--docs` | The same, as the signatures or the doc comments | The same |
| `blood --json map --all` | Every definition of the workspace, `vendor/` too, with its doc comment | The test files' |
| `blood --json map --smells --hotspots` | Shallow folders, wrappers, definitions no code calls, and the definitions with the most callers, branches or expressions | Any measure of copies |
| `blood --json show <name>...` | Each definition's source as written, after a line `namespace <ns>;`, its file, and a `hash` | Its line |
| `blood --json check` | `ok`, and each diagnostic | Anything about structure |
| `blood lint` | Soundness, style and dead code, with `blood-lint.json` to allow a rule | No rule of imports, layers, copies or vocabularies |

- `show`'s hash of a function leaves out its name, the names of its parameters and locals, comments, doc and spacing. It keeps the types of the signature and each literal's text. Two functions that call functions of the same hash hash alike.
- `show`'s hash of a struct holds its name, so equal fields under two names hash apart. The census reads a struct's fields from its source instead.
- `--frozen` refuses to answer before `blood load` has accepted a catalog, so the gates run `map` and `show` without it. A test may run them while `blood test` runs: every check of this page passed so.
- No command gives a constant's value. The vocabulary gate works it out from `show`'s source.
- Blood has no `pkg.sig` file: `blood map --sig` stands for one.

## The rules

| Go's rule and test | What it protects | Held in Blood today by | In Blood |
| ------------------ | ---------------- | ---------------------- | -------- |
| The walk reads non-test files only, and skips `testdata`, `.` and `_` folders: `TestTheWalkSkipsTestFilesAndHiddenFolders` | That a gate judges the shipped code, not tests or fixtures | Blood's toolchain: `map` leaves out `_tests.blood`, and a folder no `members` glob takes is no package | Meaningful. The fixtures of `blood/internal/structure` hold the toolchain to it |
| A table entry has exactly one of `debt` and `keep`, and a debt names an issue: `TestAnEntryHasExactlyOneOfDebtAndKeep` | That nothing passes a gate without an owner or a reason | Nothing | Meaningful, for every Blood table. Implemented |
| A key no gate reads fails: `TestAKeyNoGateReadsFails`, `TestLayerAKeyNoRuleReadsFails` | That a misspelt `kep` does not pass unread | Nothing | Meaningful. Implemented, by walking the TOML as JSON |
| No function body is in a second package unless the baseline lists it: `TestNoNewCopies` and five fixture tests | That a helper is shared, not copied into a package that then drifts | Nothing | Meaningful: the port made 54 groups. Implemented on `show`'s hash |
| No struct's fields are in a second package unless the baseline lists them: `TestNoNewStructCopies` and four fixture tests | That a type is used, not copied | Nothing | Meaningful: three groups. Implemented on the fields of `show`'s source |
| Nothing under `internal/run/` or `internal/spec/` imports `internal/front/`, but the exempted edges: `TestLayerRulesHold` and seven more | That a front end attaches to the runner, never the other way round | Each ported package's import test, as long as each has one | Meaningful. Implemented on `map --deps`, from Go's `layers.toml` |
| A package a vocabulary holds declares none of its owner's values again: `TestVocabularyHasOneOwner` and two fixture tests | That one package owns a word or a limit, such as how a run ended | Nothing | Meaningful: `front/tui` declares `"passed"` and `"failed"` again. Implemented, from Go's `vocabulary.toml` |
| A package imports only the looprail packages its rule allows, in `internal/front/parity/layering_test.go`, outside this package | The front ends' and single packages' layers | Each Blood package's own import test, "it uses only the looprail packages Go's X imports" | Meaningful. One table now holds every package to it, beside the per-package tests |

- Go's structure tests check no naming, no doc comment and no file size. `looprail-dev check docs` holds Markdown to its limits, and `blood lint` holds Blood's style. Nothing checks that each `pub` item of Blood has a doc comment, though `map --docs` gives what such a check would read.
- `looprail-dev check blood-check`, `blood-lint`, `docs`, `tooling` and `blood parity` check types, style, docs, the workspace's members and test counts. None reads a rule of this table.
- The TLS roots scan of `blood/internal/httpclient`'s tests holds one package to one rule of its own, as each import test does.

## How each is checked on Blood

| Rule | Read with | How |
| ---- | --------- | --- |
| Test files and fixtures | `map --outline`, `map --deps` | Neither lists a definition of a test file. A fixture test writes a workspace into the cache and asks `blood --db` about it, with the store beside it |
| Debt and keep | The tables | Go's text, with `ST-01` for layers, `BS-01` for copies and `BS-02` for constants as findings no issue owns |
| Keys no gate reads | The vendored `toml`'s `json_into` | Each key path under the table, without list indexes, is held to the gate's keys, as `function.kep` |
| Function copies | `map --outline`, then one `show` of every `fn` | Grouped by hash, a group in two or more folders, a function of 12 expressions or more |
| Struct copies | `map --outline`, then `show` of every `struct` | The fields printed without comments or white space, one per comma or line, in order, the type's parameters first. 3 fields or more |
| Layers | `map --deps` | Each folder's uses outside `vendor/`, against the rules of `looprail/internal/structure/layers.toml` |
| Vocabularies | `map --outline`, `show` of every `const` | The value after `=` worked out: literals, `<< >> * + - \|`, parentheses and other constants. Any other is unknown, as a call |
| Imports | `map --deps`, `goimports.txt`, `imports.toml` | Each folder's uses outside `vendor/` and `internal/gostd`, against its Go package's imports and its `[[allow]]` |

## One table in place of the import tests

Each ported package carries a copy of the same test: it scans its own sources for `looprail.` and holds what follows to a list. `blood/internal/structure`'s import gate holds every package to the same rule from one place.

- `goimports.txt` lists each Go package and the module's packages it imports, as `go list -e` gives them, offline, on linux. A test fails while Go is in the tree and the file is stale, and prints the file to write.
- `imports.toml` lists, for each Blood package, what it may use beyond that, and why, and all that a package with no Go package may use. An entry that is no longer needed fails.
- `map --deps` sees a reference however it is written, and never a name in a string. So it is at least as strong as a text scan, which also misses a name that a line break splits.

**Proposal.** Delete the per-package import tests once this gate has run in CI for a while, and give `[[allow]]` a `deny` list, which it lacks now, where a per-package test is narrower than its Go package's imports. The owner decides. They are narrower now in these:

- `notify` refuses `procgroup` and `browser`, which Go's imports, as its port does without them.
- `protocol/events` and `front/render` refuse every other package, where Go's `events` imports `spec` and Go's `render` ten packages.
- `front/content` refuses `run/rundir`, which Go's imports.
- The table holds the packages that have no import test of their own too: the embedded-file packages `docgen/specdoc`, `front/mcpserver`, `front/web/simple`, `run/operator/oprun` and `sitegen/guide`, and `cmd/looprail`.
- `run/logs`'s test is named for Go's imports but allows `redact`, which Go's `logs` does not import. The table lists that use, with why.

## What the tree breaks

The Blood tree as it is breaks two rules. The baseline lists each, so the gates pass on the tree and fail on a new one:

- 54 groups of functions and 3 of structs, under `BS-01`. Most are JSON, number and quoting helpers copied between `askhuman`, `spec/schema`, `spec/tmpl`, `systemone` and `front/ts/tsbuild`, and `procgroup`'s process helpers copied into `procpty`. `mcpauth` and `install` made two of them, `headers_of` and `toml_array`, and a third place of `cause`.
- `internal/front/tui/state.blood`'s `PASSED` and `FAILED`, under `BS-02`: they spell out `"passed"` and `"failed"`, which the `run-end` row holds `front/tui` to `protocol/events` for.
