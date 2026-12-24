# Where Blood's spec differs from Go's

This page lists every difference an author can see between `blood/internal/spec` and Go's loader, `looprail/internal/spec`. Each comes from a decision of the owner: Blood's libraries are taken as they are, a looprail file is bounded where Go's reading is not, and where Go picks at random Blood picks one order. The LRP that specifies the format must record each before the cutover. [Blood's spec beside Go's](blood-spec.md) describes the package, and [Blood's TOML and JSON beside Go's](blood-toml.md) what its readers take otherwise.

## The table

| What an author writes | What Go does | What Blood does | Why |
| --------------------- | ------------ | --------------- | --- |
| A key in another case, such as `Kind = "shell"` | BurntSushi matches keys ignoring case, and loads it as `kind` | `unknown-field`: a key matches a field exactly | Blood's TOML reader, as it is |
| Several keys the format does not have | Reports them in the order of BurntSushi's `md.Keys()` | Reports them in the order the document writes them | Blood's TOML reader, as it is |
| A table field given another value, such as `env = 1`, `step = ["a"]` or a human step's `input.schema = [1]` | Leaves the map empty and says nothing, or names the keys of an inline table in it unknown fields. A form's `schema` left empty so makes its loader panic | `toml-type` at the field | One decoder of the tree against the field table |
| A key in an inline array of tables under a value that decodes itself, such as `until = { file = [{ x = 1 }] }` | Calls it an unknown field too, as BurntSushi marks only tables and `[[…]]` arrays decoded. Under `body`, which holds any value, the error is wrong | The value's own: its check still fails the file, as no field there takes a list of tables | One decoder of the tree |
| Several values of the wrong type | Names one at random, in its map order | The first in document order. A `toml-type` message gives the key's line even where Go gives none, as for `[step.a]` | Blood picks one order |
| A JSON file | `File.fields`, and errors of the same check, such as unknown fields, come in the order of the TOML `fromJSON` writes: each object's keys sorted, plain values first | Both come in the order the file writes them | Blood reads JSON as it is, and writes no TOML from it |
| A JSON key written twice in one object | Keeps the last value | `json-object`. `json-encode` is never raised, as no TOML text is written from JSON | `std.json`, as it is |
| A JSON number | An `any` holds it as written, a `json.Number` | An integer or a float, as `toml.Value` holds numbers | The vendored `toml`'s value, as it is |
| A value shown in a message, as `whole-number` and an enum's values show one | `json.Marshal`'s text: `<`, `>` and `&` escaped, `1e+300`, a table's keys sorted, a local date in the host's zone | The vendored `toml`'s JSON writer, or `spec/schema`'s: HTML left alone, `1e300`, a table's keys in the file's order | Blood's writers, as they are |
| A date default of an input or a state entry, or a date as a schema's `type` | A `time.Time`, which matches no JSON type: it fails a `string` schema, under `{}` a run gets the time, and as a `type` it breaks `schema-keyword-value` | The date's text: it passes a `string` schema, a run gets the text, and as a `type` it breaks `schema-type` | `spec/schema`'s `Value` has no time |
| A date default of a human step | `human-default` shows `"1979-05-27T00:00:00-05:00"`, the time in the host's zone, and so does the model's `input.default` | `"1979-05-27"` | `askhuman` gets the date as its text |
| A form's `schema` with `<`, `>` or `&` | `input.schema_json` writes them as `<`, `>` and `&` | Writes them as they are | `spec/schema`'s JSON writer |
| A form with no `schema`, or one that is no table, such as `true` or `[1]` | The loader panics in `humanOutputs`, once the graph holds | `human-form` for no schema, `toml-type` for no table | Go's panic is a bug |
| A pattern, in a form or in a schema, that the vendored `regex` refuses or reads otherwise than RE2 | `schema-pattern` or `human-form` with `regexp`'s reason | The same rule with the vendored `regex`'s reason, and its matching | The owner took `regex` as it is: [the regular expression differences](blood-differences.md#regular-expressions) |
| A list under `until` written as an array of tables, such as `[[step.w.until.command]]` | `until`'s decoder gets a `[]map[string]any`, and says it is `a list, not a list` | Reads it as the list it is | `toml.Value` has one kind of list |
| `[[runtimes.<name>.command]]`, an array of tables, or a JSON command that is a list of objects | `runtimeCommand` calls it no list | `entry 0 is not a string`, as an inline list of tables gives on both sides | `toml.Value` has one kind of list |
| `[[mcp-servers.<name>.auth.scopes]]`, an array of tables | `mcp-servers-auth` at `auth.scopes` | `mcp-servers-auth` at each item, as `auth.scopes[0]` | `toml.Value` has one kind of list |
| A decision model's or a decision provider's `endpoint`, or an MCP server's `auth.client.issuer` | `net/url` takes it | Refuses, with `decision-endpoint` or `mcp-servers-auth`, what `strict_url`'s rules below refuse | `std.url` alone takes texts Go refuses, which can name another host |
| A URL with a password, in a message | Shows the password, but only of a URL Go refuses | Shows it as `xxxxx`, as `url.URL.Redacted` does | Blood refuses more URLs |
| A brief or a script file that is no UTF-8 | Keeps the bytes | Reads each byte that is no character as U+FFFD | A Blood `str` is UTF-8 |
| A brief, a script file or a looprail a step runs that is a FIFO, a device, a folder or over 64 MiB | Waits on a FIFO for a writer, reads `/dev/null` as an empty file, which breaks `metadata-required`, and reads `/dev/zero` until memory runs out | `brief-read`, `script-source` or `file-read` at once | Blood bounds what a file can make it read |
| A path that cannot be read | `file-read`, `brief-read` or `script-source` say why in the C library's text, in lower case | Say why as `std.sys` does, such as `No such file or directory`. `script-source` says `read` for a folder and `open` otherwise, as Go | `std.sys`'s texts |
| A relative path that climbs with `..` out of a working folder reached through a link | `filepath.Abs` starts from `Getwd`, and cleans against the link's path | Starts from `std.sys.Fs.resolve(".")`, the real path. Otherwise both give the same path | `std.sys` has no working folder of its own |
| A looprail that runs more than 1,000 looprails deep, or more than 10,000 in all, each run counted | No bound: files that each run the next from two steps load 2^n looprails, a chain of 10,000 takes 5 seconds and 1.7 GB, and one of 100,000 runs out of memory | `looprail-invalid` at the step that passes the bound, nested in each looprail above it, ending `it is more than 1000 looprails below the file loaded, …` or `… run more than 10000 looprails in all` | Blood bounds the work of one load |
| A for_each over the entries of a for_each step whose own for_each comes back to a step it passed | `itemShape` recurses until the goroutine's stack runs out, and looprail crashes | `unreachable` there, the error Go would give if it did not crash | Go's crash is a bug |
| A table of values of which more than one fails to render | `render_value` fails with one at random, in map order | Fails with the first in the order the file writes them | Blood picks one order |
| A decision-model step whose questions give outputs | Merges them in its map's random order | Takes them in the order of their names | Blood picks one order |
| A `--set-file` that is no JSON, or nests over 128 deep | `not JSON` in `encoding/json`'s words | `not JSON, at byte <n>`, counted as `std.json` counts | `std.json`, as it is |
| A `--set @<agent> command=[…]` that is no JSON array of strings | `encoding/json`'s reason after `command is not a JSON array of strings: ` | Our reason there. Both refuse what Go refuses | `std.json`, as it is |
| A value `change_state` refuses to append | Quotes a string as `strconv.Quote` does | Writes it as `spec/schema` writes JSON | `spec/schema`'s writer |
| A pin out of range of an agent's or a decision model's rows | `Step.DecisionLimitKeys` and the agent's limit key index past the list | `File.agent_limit_key` gives `""`, and `File.decision_limit_keys` skips the row | Go's panic is a bug |

## The rules of a URL

`std.url` is a WHATWG reader. `strict_url` adds looprail's own rules to it, and a URL that breaks one breaks `decision-endpoint` or `mcp-servers-auth`:

- It holds no space, control byte or `\`, and each `%` starts an escape of two hex digits.
- Its scheme is followed by `//`.
- Its host, after any user and before any port of digits, is a name of ASCII letters, digits, `-`, `.`, `_` and `~`, or an IPv6 address in brackets. `std.url` reads that host as it is written, in lower case.

Of 33,839 generated URLs, Blood took none that Go refuses, and Blood's HTTP client read each it took with the host and port `std.url` gives. Blood refuses some URLs Go takes:

- A space or a control byte in the path, the query or the fragment, a bad escape in the query, and a host with `%`, a sub-delimiter such as `!` or `=`, a letter outside ASCII, or no name before its port, as in `https://:80`.
- What `std.url` refuses: a port above 65535, and an IPv6 zone, as in `http://[fe80::1%25en0]`.
- A shorthand IPv4 address, such as `127.1`, which `std.url` reads as `127.0.0.1`.

## What no author sees

- Go keeps each decoded text in a memo, and `Files` keys a file by its absolute path. Blood decodes again on each load, and `Files` keys a path by `std.path.normalize`, so a file named once relative and once absolute is read twice.
- Go's `upstream`, the steps each step needs through others, grows with the square of a chain of needs. Blood asks the graph instead, so 16,000 chained steps load in 0.27 seconds, where Go takes 20. [Blood's spec beside Go's](blood-spec.md#performance-against-go) gives the times.
