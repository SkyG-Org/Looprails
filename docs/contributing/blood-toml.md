# Blood's TOML and JSON beside Go's

The Blood port reads a looprail with Blood's own readers as they are: the vendored `toml` (Blood v0.0.20) for a TOML file and `std.json` for a JSON one. Go's loader reads them with BurntSushi/toml v1.6.0 and `encoding/json`. This page lists every difference a survey found, so the owner can sign the LRP that makes the file format "what Blood's `toml` accepts". [The Blood rewrite](blood.md) covers the toolchain.

`blood/internal/spec/tomldoc` is the thin layer the spec's loader reads files through. It gives the value tree in document order, each key with its line and column, unknown keys found in document order and matched exactly, and syntax errors in plain words. It imitates neither Go library.

## What signing changes

Every difference below goes one way: at the cutover a looprail reads as Blood reads it, and what only Go does is dropped. No Go code changes before then.

- No existing looprail changes. The 183 TOML files in the repo and the 88 TOML blocks of its Markdown read the same in both: the same verdict and the same keys in the same order.
- In the ground truth, only the files written to probe a difference change, as [the next section](#real-world-impact-the-ground-truth) lists.
- An author meets a difference only by writing what the TOML specification forbids, by saving a file with a byte order mark, or by a key in the wrong case.

## How the lists were made

- 22,096 TOML documents went through both readers: the 728 TOML texts and the 33 converted JSON texts of the spec's ground truth (`toml.jsonl` of `specdump`), the 746 TOML files of toml-test that BurntSushi v1.6.0 ships, and 20,589 generated ones.
- The generated documents mix headers, dotted keys and inline tables at random, and try number forms, dates, escapes, key characters, CRLF, byte order marks, control characters, invalid UTF-8, deep nesting and byte-level mutations of the toml-test files.
- For each document the survey compared the verdict, the line of a refusal, and the whole value tree. An array of tables and an array of inline tables count as the same, since Blood's tree keeps no such kind.
- 3,073 JSON documents went through Go's `fromJSON` and `tomldoc.from_json`: the 44 JSON texts of the ground truth, 3,000 generated ones and 29 edge cases.

## Real-world impact: the ground truth

The ground truth holds 772 texts: 728 TOML and 44 JSON.

- No TOML text changes verdict or value. Blood also lists the same keys, in the same order, as Go's `MetaData.Keys`, which `dump_tests.blood` holds.
- One refusal changes line: `specdoc/toml-syntax`, an array the file ends inside, is on line 9 in Go and line 10 in Blood, which reports the end of the file.
- Two texts read otherwise because Go matches a key to a field ignoring case, and Blood matches it exactly. `spec/probe/key-in-other-case.toml` (`Kind`, `DESCRIPTION`) loads in Go, and gives unknown-field errors in Blood. `spec/probe/key-twice-in-other-cases.toml` sets `description` twice in Go, and gives `Description` as an unknown field in Blood.
- No JSON text changes value. Go wraps each step in a list of one, which the spec's decoder now does.
- Three JSON texts fail in Go's `fromJSON` and read in `tomldoc`: `specdoc/json-step`, `specdoc/json-step-entry` and `spec/probe/two-bad-steps.json`. Their step shape is checked by the spec's decoder instead.
- Eleven JSON texts give their unknown keys in another order, since Go reads them in its encoder's order and Blood in the file's. They are `spec/fixture/stateFile.json`, `spec/fixture/updateFile.json` and `spec/fixture/childWithOutputs.json`, and in `looprail/internal/spec/migrate/testdata/1.0.0`, `items-to-object`, `schema-from-type`, `shell-boolean` and `state-default`, each `before.json` and `after.json`.

## Documents Go accepts and Blood refuses

495 documents. BurntSushi lets through several redefinitions the TOML specification forbids, and some of them drop a value silently.

| Blood's error | Count | Example | What Go does |
| ------------- | ----- | ------- | ------------ |
| `cannot extend an inline table or array` | 216 | `x = {a = 1}` then `x.b = 2` | Adds `b` to the inline table |
| `duplicate key` | 147 | `a.b.c = 1` then `a.b = 2` | Keeps the table `a.b` and drops `a.b = 2` |
| `duplicate key` | | `a.b = 1.5` then `a = [[1],[2]]` | Replaces the table `a` with the array, dropping `a.b` |
| `table is defined more than once` | 82 | `[fruit]`, `apple.color = "red"`, then `[fruit.apple]` | Reopens the table the dotted key defined |
| `cannot extend an array of tables with a dotted key` | 5 | `[[a.b]]`, `[a]`, then `b.y = 2` | Adds `y` to the last table of `a.b` |
| `cannot extend an already-defined table with a dotted key` | 5 | `[a.b.c]`, `z = 9`, `[a]`, then `b.c.t = "x"` | Adds `t` to `a.b.c` |
| `value nests deeper than 64 levels` | 14 | `x = [[[…]]]` 65 deep | Reads any depth |
| `document nests deeper than 64 levels` | 4 | `[a.a.a…]` with 65 parts | Reads any depth |
| `a key nests deeper than 64 levels` | 4 | `k.k.k… = 1` with 65 parts | Reads any depth |
| `invalid character at the start of a key` | 7 | A UTF-8 byte order mark, `EF BB BF`, before `a = 1` | Skips the mark |
| `input is not valid UTF-8` | 6 | A UTF-16 mark, `FF FE` or `FE FF`, before `a = 1` | Skips the mark and reads the rest |
| `offset hour must be in 00..23` | 3 | `x = 1979-03-31T18:48:45+24:29` | Takes an offset hour of 24 |
| `offset minute must be in 00..59` | 2 | `x = 1985-06-18T17:04:07+12:60` | Takes an offset minute of 60 |

- 17 of the 495 are toml-test's invalid files, which BurntSushi's own test run skips. The rest are generated.
- A file saved with a byte order mark is the one case a person is likely to meet.

## Documents Blood accepts and Go refuses

Five documents, all generated.

| Example | Blood | Go |
| ------- | ----- | -- |
| `x = 49E1262` | Reads infinity | `49E1262 is out of range for float64` |
| `x = 18:35:60` | Reads a local time with second 60 | Refuses a second of 60, as `time.Parse` does |

Blood also takes a second of 60 in a date and time that ends a UTC month, where Go refuses any.

## Values read otherwise

31 documents, all derived from toml-test files.

- A CR LF line end inside a multi-line string reads as LF in Blood, and as CR LF in Go: `s = """` then `a` and CR LF, then `b"""` gives `a\nb` in Blood. TOML lets a reader normalize it. 8 documents.
- `-nan` reads as a NaN with no sign in Blood, and with the sign bit set in Go. 23 documents.
- Every other value, whole numbers in all bases, floats to the last bit, the four date kinds and every escape, reads the same.

## Refusals on another line

541 of the documents both refuse give another line. The column, the text and the key are the spec's own anyway.

- An array, an inline table or a string the file ends inside: Blood gives the line after the last one, where the file ends. Go gives the last line. For example `x = [1,` and a line end.
- A table header not closed on its line: Blood gives the header's line, and Go the line after.
- A line-ending backslash with text after it: Blood gives the backslash's line, and Go the line after.

## JSON looprails

`tomldoc.from_json` reads a JSON looprail with `std.json.Value` and turns it into the tree a TOML file gives.

| Case | Go's loader | Blood |
| ---- | ----------- | ----- |
| Order of keys | Its encoder's: each object's keys sorted, plain values before tables | The order written |
| A key twice in one object | The last value | Refused, as TOML refuses a duplicate key and `std.json.decode` a field written twice. `std.json.Value` keeps both |
| A number | `int64` when it is one, else `float64`, else `json-number` | The same, through `Value.as_i64` and `as_f64` |
| `null` | `json-null`, the first in Go's random map order | `JsonError.Null`, the first in the file. Both name it with array indexes, such as `a[1].b` |
| `null` as the whole file | Reads as an empty looprail | `JsonError.NotObject` |
| An empty file | `EOF` | A syntax error |
| Text after the object | `json-shape`, after nulls and numbers are checked | A syntax error, before them |
| Invalid UTF-8 in a string | Each byte read as U+FFFD | Refused |
| A lone surrogate escape | U+FFFD | U+FFFD |
| Nesting | 10,000 levels | 128 levels, `std.json.MAX_DEPTH` |
| `step` not an object, or a step not an object or a list of one | Refused by `fromJSON` | Read; the spec's decoder checks it |
| `inputs` not an object | `json-shape`, from `jsonOrder` | Read; the spec's decoder checks it |
| A key matched to a field | Ignoring case | Exactly |

In the generated JSON, 665 of the 3,073 documents change verdict, each under a row of this table. Go refuses and Blood reads 474: 241 with an `inputs` that is not an object, 208 with a `step` that is not an object and 25 with a step of the wrong shape. Blood refuses and Go reads 191: 186 with a key written twice, 4 with invalid UTF-8 or 10,000 levels of nesting, and the file `null`. Where both refuse, the first error found can differ, as the rows on nulls and text after the object say.

## Rules whose text is the spec's own

The messages of these rules come from what Blood's readers report, in the spec's own words, so a test of them compares the rule, the field and the line with Go's, never the text.

| Rule | Text |
| ---- | ---- |
| `toml-syntax` | `line N: column C in KEY: found X where Y goes; HINT`, from `tomldoc.SyntaxError.message`. Each error Blood's parser reports for a document has its own `Problem` case, words and hint. |
| `toml-type` | The spec decoder's own, which names the key's dotted path and what it holds |
| `json-object` | `std.json`'s syntax error, or what the file's value is |
| `json-shape` | `std.json`'s syntax error for text after the object |

For example, `x = hello world` fails with `` line 1: column 5 in `x`: found `hello` where a value goes; write a value after the =, such as "text", 1, true or ["a"], and quote text ``.
