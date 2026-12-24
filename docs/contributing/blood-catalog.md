# The catalog in Blood

This page covers `blood/internal/spec/catalog`, the Blood port of `looprail/internal/spec/catalog`. It finds the looprail files of a project and of the home folder, loads each, and says where each one's logins stand, for `looprail list`, `looprail validate`, the MCP server's tools and the front ends. It says how the port reads a folder, which code is its own and why, how parity with Go was proven, and what still differs. [Porting a Go package to Blood](blood-porting.md) covers what every port follows.

## How it reads a scope

Go reads one folder per scope, `<dir>/.agents/looprails`, and never its subfolders. The port reads it the same way, with no recursion and no walk below it.

| What | Go and Blood |
| ---- | ------------ |
| The folder | `.agents/looprails` of the project folder, then of the home folder. The home's is left out when both name one absolute folder, and so is the project's with `global` |
| Which names | Each entry whose extension, lowered, is `.toml` or `.json`. Hidden names count: `.x.toml` is a looprail, and `.toml` is a looprail of no file name |
| The order | The entries' names sorted by their bytes, as Go's `os.ReadDir` gives them |
| Links | Followed: a link to a file is listed under the link's path. A link to a folder, a dangling link and a link that loops are left out, as is a folder |
| A scope with no folder | Empty |
| A scope that cannot be read | The listing fails, as `open <dir>: <reason>`, for a folder that is a file, a FIFO, unreadable or a loop |
| A file that does not load | Listed with its errors, named by its `[metadata] name` when that reads, else by its file name |

- A folder is read once and its names sorted once. Each looprail's name is looked up once in a map to find the clashes, so many files of one name cost no more than many names.
- A looprail file, and each looprail it runs, is read only when it is a regular file of at most the spec's `MAX_RUN_BYTES`, 64 MiB, so no read waits or grows without bound. `name_of` reads the same way.
- The looprails a file runs are loaded by spec's `Files.load_runs`, Go's `Files.LoadRuns`. Their servers and harnesses are walked with a stack of their own, in Go's order: the file's own first, then each looprail step's looprail, depth first.
- The listing reads the logins from the grants `mcpauth` keeps and the records `harnessauth` keeps, and nothing else. `Listing.logins` needs only `std.sys.Fs` and `std.sys.Clock`, so the compiler proves it starts no process and opens no socket.

## The code that stays its own

| Code | Why |
| ---- | --- |
| The scope, the clashes, `find` and `places` | They are looprail's own logic, ported from Go line by line |
| `name.blood` | Go reads the one `[metadata] name` field with its decoders, which match a key that differs in case. The vendored `toml` and `std.json` decode no such struct, so the port reads that one field from their trees as Go's decoders do. TOML stops at a value of the wrong kind, and JSON skips it |
| `inputs.blood` | `events.fields` still takes its own `SpecInput`, not spec's `Input`. Each default and schema keyword becomes `std.json`'s value through the JSON that `spec/schema` writes of it. It goes once `events` takes spec's `Input` |
| `ListedJson`, `ListingJson` and `ValidationJson` | `Listed` and `Validation` hold what the JSON leaves out, so `json` derives `std.Json` on a copy |

## How parity was proven

A throwaway Go test, added to `looprail/internal/spec/catalog` by `go test -overlay` from a folder outside the checkout, ran each case through Go's `List` with `Logins`, `JSON`, `WriteText`, `Places`, `Files`, `NameOf`, `Validate` and `Find`. A temporary Blood test ran the same cases, and a script compared the two answers, the JSON as parsed values.

- The cases were 450 generated pairs of project and home trees from three seeds, with the repo's own `.agents/looprails` as the project of some and a folder of `docs/examples`, through a link, as a scope of others. Probes added a chain of 1,000 looprails, names that are no UTF-8 or hold a newline, and a FIFO.
- The trees held odd names and cases, links of every kind, subfolders, unreadable files and folders, and scopes that are files, loops or missing. They held a home that is the project, children that load, fail or run themselves, defaults of every kind, servers with auth, and harness records and grants that Go wrote.
- Of 12,703 answers, 8,776 were the same bytes. Every other one is a difference this page lists: std's text of a reason, the spec's own errors that [Blood's spec beside Go's](blood-spec.md) lists, a default JSON cannot write, and a file with a byte order mark or a JSON key written twice.
- Titles, descriptions and input descriptions holding escape sequences and control characters were written alike in all 193 texts that held one.
- Listing 50,000, 100,000 and 200,000 other files took 32, 59 and 141 ms. 500, 1,000 and 2,000 files of one name took 18, 39 and 54 ms.

## Where Blood differs from Go

- A file of a scope, or one `validate` is given, that is no regular file, such as a FIFO or a device, or that holds more than 64 MiB, fails to load with `file-read`. Go's read waits on a FIFO for ever, and reads any size. `name_of` gives such a file its file name.
- A scope folder that is a FIFO fails at once, where Go's open of it waits for a writer.
- The reason in `open <path>: <reason>` is std's text, as the spec writes it, such as `Permission denied`, where Go writes the C library's in lower case.
- The JSON is `std.json`'s. It escapes no `<`, `>` or `&`, writes numbers its own way and keeps a schema's keys in the file's order. A listing whose errors nest 1,000 deep, as a long chain of looprails gives, is written compact, with the same value.
- An input's default or schema that JSON cannot hold, as an infinite float or one nested deeper than 128 levels, is `null`. Go's listing then writes no JSON at all, only a newline, which a caller of the MCP tools or of `looprail list --json` cannot read. A listing that stands is the right answer for them.
- A file whose name is not UTF-8 is not listed, as `std.sys.Fs.list` leaves it out. Go lists it. An author or user sees this.
- `name_of` reads a JSON file only when it is UTF-8, where Go's decoder takes any bytes. It reads a TOML file with a byte order mark as no name, where Go's decoder skips the mark, so `list` and `find` name that file by its file name. Where a TOML table has two keys for `name` that differ in case, Go takes one at random, and Blood the one written exactly, else the first.
- A harness's `checked` is the RFC 3339 text its record keeps, written as it is. Go reads it as a time and writes it again.
- `write_text` gives the text, where Go's `WriteText` writes to an `io.Writer`. `list`, `find` and `files` fail with a `DirError`, whose `missing` is Go's `fs.ErrNotExist`. Go's callers drop the value beside such an error.

## What Go does that a person may not want

- `looprail list` writes a looprail's title, description, input and step descriptions and file names to the terminal as they are, escape sequences and control characters too. A looprail file of a cloned project can so clear the screen, set the window's title or write the clipboard. Blood writes them alike. Neutralising them is a change for every command that prints a file's text, at the terminal, for the owner to decide.
- Go's `List` and `Find` wait for ever on a FIFO in a scope or on a scope folder that is one, and `Validate` on a FIFO it is given.

## Traps

- `std.sys.write_text` replaces a file through a rename, which is slow for many files: a test that makes 100,000 took minutes. Make empty files with `std.sys.Fs.open` and `OpenHow.CreateNew`, then close them, in about a second.
- A throwaway Go test can join a Go package with `go test -overlay`, from a folder outside the checkout. `lrp` builds only with its generated `pack_gen.go` and `docs.pack`: when the checkout has none, build them in the scratch folder with `go build ./internal/packfs/pack`, run with `GOPACKAGE=lrp`, and map them in the overlay too.
- Go's `os.ReadDir` of a path that is a file fails with `open <path>: not a directory`, not at the read of its entries.
- A package's import test that scans for `looprail.` also finds a field named `looprail`, as in `h.looprail.clone()`. Skip a match that follows a dot or a letter.
