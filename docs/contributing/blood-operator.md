# The operator folder in Blood

`blood/internal/run/operator` ports `looprail/internal/run/operator`: the operator folder of a run, its typed files, the turn journals and the tool server's command line. [Where Blood differs from Go](blood-differences.md) lists the other packages' differences, and [Porting a Go package to Blood](blood-porting.md) says how to port one.

## The files

A run folder Go wrote reads in Blood, and one Blood wrote reads in Go. On 2026-12-24 each port wrote a folder from the same 46 operations, and each read both folders back to the same values. A review then did the same with 35 operations of its own, every file kind, and five secrets: one with a quote, `<` and `&`, one a prefix of another, and one of the shell's special characters. All four reads gave the same values, and neither folder held a secret.

- `notes.md`, `title.txt`, `answers/<n>.md`, `reflection.md` and `scripts/<name>.star` hold the same bytes from both ports.
- `proposals/<n>.toml` holds one key a line, in the struct's order, as Go's BurntSushi/toml encoder lays it out. Each string is the vendored `toml`'s, which writes a control character's hex digits in capitals, as `\u007F`, where Go writes `\u007f`.
- `commands/<n>.json` is indented as Go's `json.MarshalIndent` does. It, `status.jsonl`, `turns/<n>/turn.json`, `lines.jsonl`, `tools.jsonl`, `question.json`, `current.json` and `scripts/<name>.<n>.json` hold Go's bytes but for `<`, `>`, `&`, U+2028 and U+2029, which std.json writes as they are and Go escapes.
- `turns/<n>/journal.jsonl` and `reports.jsonl` hold the same values in other bytes: a report keeps its members in the order written, where Go sorts them.

## Where it differs from Go

- A folder holds a `Hide`, the texts to replace and what each shows, where Go's holds a hide function. Blood stores no closure. `Hide.apply` replaces as Go's `strings.Replacer` of the same pairs does, which `redact.Exact` builds, and the `hidden` methods take a `Hide` too.
- A secret in a JSON string is hidden as the text the string decodes to, in a question's default, a proposed answer's value and a script run's input and result. Go hides those as their JSON text, in the forms `redact.Exact` gives, which are Go's escapes. Blood's encoder leaves `<`, `>` and `&` as they are, so Go's way would leave a secret such as `p"a<s` in view. Blood hides at least what Go hides, and a run's files can show a secret hidden where Go's showed it. A script run's JSON stays JSON where Go's would become a string.
- `Journal.since` returns a `Read`, with the entries read before an error, the next offset and the error. Go's `Since` returns all three, and Blood's failures give no value beside them.
- Go's `WithReply` and `ReplyOf` keep a reply's id in a `context.Context`. A `Call` holds it here.
- Go's `Handle`, `Stopper` and `Watcher` are interfaces that `oprun` implements. A Blood trait cannot do I/O, so they are left to `oprun`, and `Heard` is the value a front end hears in place of a `Watcher`'s calls.
- A Go `omitempty` integer or boolean is an `Option`, as in `internal/protocol/events`. A time is its RFC 3339 text, and `events.ZERO_TIME` stands for Go's zero time.
- A status's estimate refuses a time that is not RFC 3339, or falls outside 1678 to 2262, with an error of its own. Go's decoder refuses a bad time before the check, and Go's `time.Time` holds any year.
- A report in a journal entry nests at most 128 levels, as `@std.Json(raw)` reads it. `reports.jsonl` reads 10,000, as Go does.
- A proposal's TOML matches each key exactly, where BurntSushi/toml folds case. A value of the wrong type fails with an error of ours, such as `commands is not an array of strings`, and a broken document with the vendored `toml`'s.
- An error quotes a value as `std.text.push_quoted` does, not as Go's `%q`: a control character above U+007F, such as U+009B, stays as it is, where Go writes `\u009b`. The errors of std.json and of the file system are Blood's.
- A text file that is not UTF-8 reads with U+FFFD, as `std.text.from_utf8_lossy` gives it, where Go keeps the bytes. The package writes no file back from what it read, so no file it holds is changed that way.

## What is ours, and why

- `Folder.path` and `open` port Go's `filepath.Abs`, `Rel` and `Join`, and the check that a path stays in the folder rests on them. `clean` is `std.path.normalize`, which a review found equal to Go's `filepath.Clean` on 15,001 generated paths. `join` keeps Go's `Join`: `std.path.join` lets an absolute second path replace the first.
- `shell_referenced` and its sh quote scanner are looprail's own rules, ported line for line.
- `hide_json` walks a JSON text's tokens with no stack, so a report of any depth is hidden in one pass. `first_value` finds the first value of a report, as Go's `json.Decoder` reads one and drops what follows it.
- The folders are made by `fsx.mkdir_all` at 0755, and a numbered file is written aside by `fsx.create_temp_in`, which needs no `std.sys.Env`: a fork cannot reach it, and the tool server writes from forks. `text.trim_space` and `text.fields` are Go's `strings.TrimSpace` and `strings.Fields`, as `str.trim` trims ASCII white space alone.

## How parity was checked

A Go test, added to the Go package with `go test -overlay` so the checkout keeps no file, wrote 73,000 generated cases and Go's answers. A Blood test, in the package for that run alone, answered each, and the Go test compared the answers: none differed. The cases cover the sh rewrite of a hidden secret, titles, `Instead`, the TOML of a proposal, notes, transcripts, turn lines, `WithSecrets`, `EmptySecrets`, numbered names, `SecretNames`, `Path`, the hiding of a report and the `Replacer`.

A review wrote its own generator, with its own seeds, of 135,003 cases: the `Replacer` on random pairs and on `redact.Exact`'s, titles, reports, question values, a script run's JSON, the sh rewrite, `Clean`, `Join` and `Path`. Blood gave Go's answer to each, but where Go left a secret in view, as the item above says. With JSON that Blood's encoder wrote, 13,530 cases left no secret in view.

## Traps this port met

- `std.sys.Env` is not shareable: a fork that can reach `std.sys.Env.var`, even in a branch it never takes, is refused as `worker_violation`. Open a folder before the fork, and keep `std.sys.Env` out of what the fork calls.
- `s[a..b] == lit` traps with `utf8_boundary` when `b` falls inside a character. Compare bytes with `s.byte(i)` before you slice.
- A closure given as a parameter may do I/O under the callee's `needs`, as the claim that `allocate` calls makes a folder or links a file.
- `go test -overlay overlay.json` adds a throwaway Go test to a Go package, and a generated file the build lacks, such as `lrp`'s `pack_gen.go` and `docs.pack`, with nothing written under `looprail/`.
- Go's `json.Decoder.Decode` reads the first JSON value and leaves what follows: `"a"]` and `01` decode, where `json.Unmarshal` refuses them.
