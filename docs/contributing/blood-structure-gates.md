# The Blood structure gates

This page covers `blood/internal/structure`, whose tests hold the Blood code under `blood/` to the rules Go's `looprail/internal/structure` holds the Go module to, and how to answer a failure. [The structure rules in Blood](blood-structure.md) lists the rules and what `blood` tells the gates. [The structure checks](structure.md) covers Go's gates.

The package holds only checks: nothing else uses it. `looprail-dev check blood-test` runs its tests with every other, and `looprail-dev test blood internal/structure` runs them alone.

## The gates

| Gate | Tests | Table | Fails on |
| ---- | ----- | ----- | -------- |
| The copy census | `no new copies`, `no new struct copies` | `blood/internal/structure/baseline.toml`, `[[function]]` and `[[struct]]` | A function body or a struct's fields in a second package that no entry lists, and a stale or wrong entry |
| The layer map | `layer rules hold` | `looprail/internal/structure/layers.toml`, Go's own | A use a rule denies that no exemption allows, and a wrong exemption or one neither tree needs |
| The vocabulary owners | `vocabulary has one owner` | `looprail/internal/structure/vocabulary.toml`, Go's own, and the baseline's `[[redeclared]]` | A constant of a held package whose value is one of its owner's, and a wrong row |
| The import table | `every package uses only what its Go package imports`, `the table of Go's imports is up to date` | `blood/internal/structure/goimports.txt` and `imports.toml` | A use of a looprail package that neither the Go package at the same folder imports nor an `[[allow]]` lists, and a stale table |

- Every gate reads what `blood --json map` and `blood --json show` answer, which leave the test files out.
- The other tests hold each gate's logic to invented tables and trees. A fixture test writes a small workspace and runs `blood --db` on it, with the store beside it.
- A failure prints each problem on the standard error, as Go's gate gives each with `t.Error`.
- A gate needs `blood` and, for `goimports.txt`, `go` and `env` on the PATH, as the dev shell gives them. It runs `go list` with `GOPROXY=off`: a module missing from the cache does not hide a package's imports. `looprail-dev test blood` runs `go generate` first, so CI's runners have Go while it is in the tree.
- Each test that runs `blood` has `@timeout(secs: 900)`, so a slow runner under ThreadSanitizer does not time out.

## Kept answers

The tests ask `blood` the same few questions, so they keep its answers under `$XDG_CACHE_HOME/looprail-structure/`, which looprail-dev points at its scratch folder, else `~/.cache`. The whole package then runs each command once, and a run with nothing changed asks `blood` nothing.

- An answer is kept for one command and one fingerprint: `blood --version`, which names its commit and its standard library, and the path and bytes of every `.blood` file of the workspace, test files and `vendor/` too. A change to any of them asks `blood` again, and drops the answers of the old fingerprint.
- The first test that needs an answer asks `blood` while the others wait on its lock file, so the tests that read one tree or one fixture share it.
- A fixture is written once, into a folder named by its files, and `workspace.blood` last, so a fixture that has it is whole.
- When no fingerprint can be taken or the folder cannot be written, a test asks `blood` itself, as it would with no cache.
- Delete the folder to start again. Nothing in the checkout changes.

## The copy census

A function counts when `blood map --outline` gives it 12 expressions or more. Two count as one body when `blood show` gives them one hash, which leaves out the name and the names of the parameters and locals, and keeps the types. A struct counts with 3 fields or more, its fields compared as printed without comments or white space.

```toml
[[function]]
places = [
  "internal/procgroup/procgroup.blood look_path",
  "internal/procpty/exec.blood look_path",
]
debt = "BS-01"
```

| Key | What it holds |
| --- | ------------- |
| `places` | Each place, its file from `blood/` and its name in its namespace, such as `Canceller.new` for a method |
| `debt` | The open issue whose fix removes the copies, as `#<number>`, or `BS-01` |
| `keep` | Why the copies are right by design |

It fails on what Go's census fails on: a group no entry lists, a place an entry lacks or no longer has, two entries for one group, and an entry with both `debt` and `keep` or neither.

## The layer map and the vocabularies

Both gates read Go's own tables in place, so one table holds both trees while Go is in the tree. A package's path is the same in both, as `blood/` mirrors `looprail/`.

- A layer exemption is stale only when neither tree has its edge. Go's gate fails on one that Go's tree lacks, so an edge Blood dropped keeps its exemption while Go has it.
- A vocabulary row skips a held package that only Go has, and holds it from the day it is ported. A row that names a package neither tree has fails.
- A constant's value is worked out from its source: string and integer literals, `<< >> * + - |`, parentheses and other constants. One that names a constant of the owner, directly or through others, passes. Any other expression, such as a call, has no value, as Go's gate gives a variable none.

```toml
[[redeclared]]
place = "internal/front/tui/state.blood PASSED"
debt = "BS-02"
```

A `[[redeclared]]` entry of `baseline.toml` lets one such constant pass, with exactly one of `debt`, an issue or `BS-02`, and `keep`. Go's gate has no such list: Go's tree had none to list. An entry whose constant no longer redeclares a value fails.

## The import table

`goimports.txt` is one line per Go package of `looprail/`: its folder, then the module's packages its non-test files import. Each `[[allow]]` of `imports.toml` is one Blood package:

```toml
[[allow]]
path = "internal/agent/mcp"
uses = ["internal/agent/rpc", "internal/httpclient"]
why = "the MCP layer Go takes from go-sdk, over the shared JSON-RPC connection and the guarded HTTP client"
```

A package may use its Go package's imports, `internal/gostd`, anything under `vendor/` and its `uses`. A package with no Go package needs an entry, with `uses = []` when it uses none. The gate fails on:

- A use none of those allows.
- A package with neither a Go package nor an entry.
- An entry for a package the workspace lacks, two entries for one package, and one with no `why`.
- A `uses` item the package no longer uses, or that its Go package imports already.
- `goimports.txt` unlike what `go list` gives while `looprail/go.mod` is there. The failure prints the file to write.

## Answering a failure

| Gate | Fix it by |
| ---- | --------- |
| The copy census | Calling one of the copies or using the other type, or moving it to a package every place can use |
| The layer map | Dropping the use, or moving the code that needs it out of the held package |
| The vocabulary owners | Naming the owner's constant, which the failure gives |
| The import table | Dropping the use, or adding it to the package's `[[allow]]` with why, which a reviewer accepts |

- When a fix removes a copy, a constant or a use, delete its place, entry or `uses` item too. Each gate fails on a stale one until you do.
- Never add a place to a `debt` entry, as [When keep is right](structure.md#when-keep-is-right) says of Go's baseline.
- A new Blood package with a Go package needs nothing: its Go package's imports hold it.
- After a change to Go's imports, write the file the failure prints into `goimports.txt`.
- After the cutover, when `looprail/` is gone, `goimports.txt` is frozen: it is all that is left of Go's imports, and the test that holds it to `go list` passes with nothing to check. Delete that test then, and move `layers.toml` and `vocabulary.toml`, which the layer and vocabulary gates read from `looprail/internal/structure/`, into `blood/internal/structure/`.

## Where the gates differ from Go's

- The census groups bodies by `blood show`'s hash, which keeps the signature's types and the text of each literal. Go's prints the body alone without white space, so a body under another signature, or a string with other spacing, is a copy in Go and none in Blood.
- A function counts from 12 expressions, as `blood map` counts them, where Go's counts from 40 characters of the printed body.
- A struct's field includes its attributes, its visibility and its default. Go's includes its tag. Blood has no embedded field, no type alias and no type defined from another, so none of Go's exceptions applies.
- The census's places name a file under `blood/`, and the baseline is Blood's own.
- The vocabulary gate works out a value from the source, where Go's type-checks the package. It reads constants only: Blood has no package variable.
- When the owner has two constants of a value, a failure names the first that `blood map` lists, where Go names the first of its files.
- `BS-01` and `BS-02` are findings no issue owns. The owner may file an issue and give its number to each entry instead.

## Traps

- `blood --frozen map` fails `the accepted catalog is unavailable` until `blood load` has run. Run `map` and `show` without it.
- `blood map --deps` lists 25 pairs unless `--limit` says more, and `map --all` is another listing, not every pair.
- A test that asks `blood` about a workspace of its own passes `--db` with a folder beside it, or it shares the checkout's store.
- A kept answer outlives the run. A gate that read something besides the `.blood` files and `blood` itself would need it in the fingerprint too.
