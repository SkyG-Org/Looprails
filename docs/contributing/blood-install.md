# The install in Blood

This page covers `blood/internal/install`, the port of `looprail install`. It edits files a person owns, in their home folder and their projects, for each agent harness: Claude Code, Codex, Grok, goose and pi. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What it writes, and how

Each harness's config is another program's file, so the Blood port writes the bytes Go writes for the same file. Comments, key order, spacing and every unrelated value come out as Go leaves them.

| File | What Go does | What Blood does |
| ---- | ------------ | --------------- |
| `.mcp.json`, `~/.claude.json`, pi's `mcp.json`, `.claude/settings.json` | Splits the object into members whose values keep their text, sets its own members, then writes the whole file again with `json.Indent` | The same, in `json.blood`: Go writes the file again, so Blood does too, byte for byte |
| `.codex/config.toml`, `.grok/config.toml` | Checks the file with BurntSushi/toml, then edits the `[mcp_servers.looprail]` table as text | Checks it with the vendored `toml`, then makes Go's text edit |
| `tombi.toml` | Checks it with BurntSushi/toml, then edits the `[[schemas]]` entry as text | Checks it with the vendored `toml`, then makes Go's text edit |
| goose's `config.yaml` | Edits it with go.yaml.in/yaml/v3, which keeps its comments | Held, as the next section says |
| `SKILL.md` and pi's extension | Writes each whole, with its marker | The same |
| `~/.looprail/install/manifest.json`, `config.json`, `notice.json` | `json.MarshalIndent` | `std.json`, whose bytes are its own. Each build reads the other's |

Every file goes through `write`, a port of Go's `write`, `writeOnce` and `sameStat`:

- A symlink is followed to its target, as Go's `filepath.EvalSymlinks` does. A dangling link and a loop are not followed, so the link is replaced or the write fails, as in Go.
- `read_file` reads it, with its links followed, and refuses a FIFO, a device or a socket without reading it, and a file over 256 MiB. Go's `os.ReadFile` waits on a FIFO and reads `/dev/zero` without end, and its rename would then put a file in a device's place. Every file install, `check` and the manifest read goes through it.
- The file keeps its permission bits, or gets `0644` when it is new, but not its owner, as in Go. It is written to a temp file beside it and renamed over it with `fsx.replace_if`, which parts it from its other hard links, as in Go.
- Just before the rename the file is read with `stat` again. When its size or time changed, the merge runs again on the new content, three times at most, and then the write fails with Go's text.
- A file that cannot be read, parsed or edited is left untouched and reported failed. A second run changes nothing.

## goose is held

Blood's `yaml` cannot edit a file in place: it drops comments and refuses some files Go reads. The port of goose's edit waits for the owner's choice, so `goose_surface.blood` holds the seam.

- `goose_yaml`, `goose_part` and `goose_marker` have Go's signatures. The first two fail with `GOOSE_NOT_PORTED`, and the write path leaves the file as it was and reports it failed.
- `goose_want` is ported, since it needs no YAML: a test holds its checksum to Go's.
- `GOOSE_HELD` in `check_tests.blood` turns the seam on in the tests. While it is on, the tests hold goose's file to the seam and every other file to Go's assertions. The goose tests already hold Go's bytes for the files Go's tests use, for when it is off.
- To land the port, replace `goose_surface.blood`, turn `GOOSE_HELD` off and run the tests. No YAML library is vendored yet.

## What is ours, and why

- `json.blood` reads, writes and indents JSON. `std.json` refuses text that is not UTF-8, which Go keeps byte for byte, and gives no member's value as written. Go also writes each key it decodes again, HTML escaped, and U+2028 and U+2029 escaped in each value its encoder writes. The reader walks with a stack of its own, and takes the 10,000 levels Go's decoder takes.
- `std.json.format_pretty_into` wrote the bytes of Go's `json.Indent` for each of 3,610 valid files of the review's differential. It refuses text that is not UTF-8, and nesting thousands deep that Go indents, so `json.blood` keeps its indenter until the owner accepts those refusals.
- `canonical` gives the text Go's encoder writes for a decoded value, with its keys sorted. The checksums of the markers and the manifest hash it, so both builds name the same sums.
- A number in a value's canonical text is written by `std.text.push_f64_shortest`, not in Go's layout. No answer depends on it: install compares values only with strings and lists of them, and every checksum it stores or writes is of those alone.
- Go's line patterns are matched by hand, as the porting page says of a fixed regular expression. Their `\s` is ASCII, where the vendored `regex`'s is Unicode's.
- `decode_rune` reads a byte as Go's `utf8.DecodeRune` does: each byte that starts no character is one U+FFFD. `std.text.from_utf8_lossy` gives one U+FFFD for a whole bad sequence.
- `trim_space` is Go's `strings.TrimSpace`. `internal/text` holds one, but Go's install does not import it.
- `os_error` writes an operation's failure as Go's does, such as `stat /x: too many levels of symbolic links`.
- `eval_symlinks` is Go's `EvalSymlinks`: `std.sys.Fs.resolve` follows a dangling link to its missing target, so it runs only once `stat` finds the path.

## How parity was checked

On 2026-12-24 a throwaway Go program outside the checkout ran Go's code, and a scratch test ran Blood's, on the same files:

- 5,860 generated files, from two seeds, through every format, each part and each marker: 40,506 results. They were JSON, TOML and `tombi.toml` with comments, CRLF, a byte order mark, no last newline, tabs and bytes that are not UTF-8. They held the entry missing, the same, with other values or written twice, other servers, nesting from 9,997 to 10,002 levels, and random mutations.
- Every result was the same bytes, or the same refusal, but the 24 of six Codex files, in each seed, that Go reads and Blood's `toml` refuses. A refusal's text after `it is not valid JSON:` or `it is not valid TOML:` is each library's own.
- A review then ran 12,000 files of its own generator, from two more seeds, through each merge, part, marker and settings want. The byte order mark is now read, and the only other results that differ are the checksums of entries that hold a number, and the files whose inline table a dotted key extends, which Codex's own reader refuses too.
- 1,300 generated homes and projects ran `install` and `check` in sequences, with read-only files and folders, links, dangling links, loops, folders in a file's place, unreadable files and manifests. The reports and every file's bytes and mode were the same but in 4, each such a TOML file.
- In 200 more, each build checked the files the other installed, and both reports were the same. The notice and settings files were read both ways.

`the formats write the bytes Go writes` holds eight of those files to Go's bytes, so CI checks them with no Go.

## What install deletes

`stale` deletes a skill or extension file install wrote that this build no longer writes. Each is a plain file, never a link or a folder, and its folder is removed after it only when it is empty.

- A file found in a looprail folder of a skill or extension counts only when it carries the marker, or holds no comments and the manifest lists it. The walk enters no linked folder, as Go's `fs.WalkDir` does not.
- A file the manifest lists for a harness this build no longer knows counts only at a clean absolute path, with no `..`, whose folder is reached through no link. Go deletes one at any path the manifest names, even a relative one, so a manifest edited by hand could have it delete a file anywhere. A home folder reached through a link keeps such a file, which a person removes by hand.

## Traps

- `std.sys.Fs.resolve` follows a link whose target is missing, and gives the target's path. Go's `EvalSymlinks` fails there, so test the path with `stat_follow_os` first.
- `std.sys.Fs.read` of a folder fails `IsDir`, which Go's `os.ReadFile` reports as `read`, not `open`.
- `std.json.format_pretty` keeps each number and escape as written, as `json.Indent` does. It takes a `str` only, so it cannot keep bytes that are not UTF-8.
- A closure passed to a function may write a local it captures and call the functions its callee's `needs` allow, as `write`'s merge does.
