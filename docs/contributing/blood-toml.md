# Blood's TOML and JSON beside Go's

The Blood port reads a looprail with Blood's own readers as they are: the vendored `toml` (Blood v0.0.20) for a TOML file and `std.json` for a JSON one. Go's loader reads them with BurntSushi/toml v1.6.0 and `encoding/json`. This page lists every difference a survey found, so the owner can sign the LRP that makes the file format "what Blood's `toml` accepts". [The Blood rewrite](blood.md) covers the toolchain.

`blood/internal/spec/tomldoc` is the thin layer the spec's loader reads files through. It gives the value tree in document order, each key with its line and column, unknown keys found in document order and matched exactly, and syntax errors in plain words. It imitates neither Go library. [Reading time](#reading-time) gives how long it takes beside Go's loader.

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

## Reading time

`tomldoc` reads a looprail in time in proportion to its keys, whatever its shape. Three of its functions once took time in proportion to the square of something in the file, and each has a test in `size_tests.blood`.

| Function | Was quadratic in | Now |
| -------- | ---------------- | --- |
| `Lines.pos` | The keys of one line: it counted each key's column from the start of its line | It counts from a table of the characters before each block of 64 bytes |
| `Doc.unknown` | The keys refused: it compared each key with every key refused before it | The refused paths are a set, and each key looks up its own prefixes |
| `from_json` | The keys of one object: it compared each key with every key before it, to refuse one written twice | The keys of the object are a set |

- The tree, every key, its line and column, every refusal and the unknown keys under three tests of what is known came out byte for byte the same before and after. That held for the 358 TOML and JSON files under `looprail/` and `.agents/looprails`, 100 generated files of non-ASCII keys and long lines, and the files below at 1,000 and 2,000.
- Each test of `size_tests.blood` takes well under a second natively. The old code would take over 900 seconds on it, natively and far longer under ThreadSanitizer, so each test's `@timeout(secs: 900)` stops a return of the old code.

### How it was measured

- Each shape below is a looprail file with N of one thing, for N of 1,000, 2,000, 4,000, 8,000 and 16,000. Blood is a native build, not ThreadSanitizer, of a throwaway binary in a scratch workspace. Go is `spec.Parse` through a throwaway `go test -overlay`.
- The figures are one run each, in milliseconds, on a 32-core machine that other work kept busy, so they are rough. ">60000" is a run stopped after a minute.
- Blood's loader ran with a script check that finds no problem, as no shape holds a script.

| Shape | What N counts |
| ----- | ------------- |
| `keys` | Keys of one `[step.s.headers]` table |
| `inline_tables` | Inline tables, one a line, in a form's `properties` |
| `form_one_line` | The same, all on one line |
| `inline_one_line` | Keys of one inline `headers` table on one line |
| `array`, `array_one_line` | Strings of one `run`, one a line or all on one line |
| `aot` | `[[agents.operator.llm]]` headers |
| `aot_generic` | `[[t]]` headers of a file with no `[metadata]` |
| `steps` | Shell steps |
| `dotted` | Outputs of one step, each set by two dotted keys |
| `outputs_inline` | Outputs of one step, each an inline table on its own line |
| `headers` | `[state.v]` tables |
| `longstr`, `comments` | Lines of one multi-line string, and comment lines |
| `unknown_keys` | Unknown keys at the top of the file |
| `json_keys` | Keys of one JSON `headers` object |

`tomldoc.parse`, or `from_json` for `json_keys`, before and after, where it changed. Every other shape stayed within the noise of the machine and grows in proportion to N.

| Shape | 1,000 | 2,000 | 4,000 | 8,000 | 16,000 |
| ----- | ----- | ----- | ----- | ----- | ------ |
| `form_one_line` | 6 → 1 | 22 → 2 | 77 → 5 | 275 → 12 | 1060 → 27 |
| `inline_one_line` | 0 → 0 | 2 → 0 | 7 → 1 | 26 → 2 | 103 → 6 |
| `json_keys` | 1 → 0 | 3 → 0 | 14 → 0 | 56 → 1 | 156 → 3 |
| `Doc.unknown` of `unknown_keys`, each refused | 5 → 0 | 22 → 0 | 88 → 0 | 366 → 0 | 1467 → 1 |

The whole load, Blood after the fix against Go. Blood's `dotted`, `outputs_inline` and `unknown_keys` are still quadratic, in the spec's decoder, as [the next section](#left-to-the-specs-decoder) says.

| Shape | 1,000 | 2,000 | 4,000 | 8,000 | 16,000 |
| ----- | ----- | ----- | ----- | ----- | ------ |
| `keys` | 2 / 3 | 4 / 6 | 7 / 11 | 16 / 23 | 24 / 113 |
| `inline_tables` | 16 / 52 | 28 / 109 | 61 / 202 | 126 / 694 | 284 / 1551 |
| `form_one_line` | 14 / 39 | 28 / 81 | 60 / 178 | 130 / 597 | 291 / 1572 |
| `inline_one_line` | 1 / 7 | 3 / 7 | 6 / 15 | 13 / 32 | 25 / 131 |
| `array` | 0 / 1 | 0 / 2 | 1 / 4 | 2 / 8 | 7 / 18 |
| `array_one_line` | 0 / 0 | 0 / 1 | 1 / 3 | 2 / 7 | 5 / 18 |
| `aot` | 6 / 13 | 12 / 20 | 22 / 43 | 45 / 85 | 94 / 164 |
| `aot_generic` | 1 / 4 | 2 / 6 | 4 / 10 | 8 / 20 | 17 / 43 |
| `steps` | 12 / 26 | 27 / 91 | 55 / 177 | 109 / 486 | 216 / 1205 |
| `dotted` | 100 / 30 | 405 / 53 | 1627 / 99 | 6619 / 180 | 37509 / 501 |
| `outputs_inline` | 106 / 42 | 419 / 91 | 1674 / 164 | 6802 / 330 | >60000 / 788 |
| `headers` | 6 / 24 | 14 / 61 | 24 / 126 | 55 / 457 | 105 / 1038 |
| `longstr` | 0 / 0 | 0 / 1 | 0 / 2 | 0 / 4 | 1 / 8 |
| `comments` | 0 / 0 | 0 / 0 | 0 / 1 | 0 / 3 | 1 / 6 |
| `unknown_keys` | 6 / 15 | 28 / 62 | 100 / 212 | 418 / 899 | 1567 / 3306 |
| `json_keys` | 1 / 9 | 2 / 15 | 7 / 24 | 13 / 44 | 25 / 174 |

Before the fix, Blood's whole load of `inline_tables` and `form_one_line` took about 11 seconds at 16,000, and of `headers` 2.1 seconds, all in `Doc.unknown`.

### Left to the spec's decoder

Two functions outside `tomldoc` are quadratic. Each fix below, tried in a scratch copy, made its shapes grow in proportion to N.

| Function | Quadratic in | Fix | After, at 4,000, 8,000 and 16,000 |
| -------- | ------------ | --- | --------------------------------- |
| `Validator.output` in `steps.blood` | The outputs of one step: `let s = f.steps[i].clone()` copies the step, with every output, for each output it checks | Read the step's `kind`, `field` and `owns_output(name)` from `f.steps[i]` in place, without the clone | `dotted` 94, 190, 331; `outputs_inline` 194 at 8,000 and 467 at 16,000 |
| `undecoded` in `decode.blood` | The keys reported: each key's name is compared with every name `reported` holds | Make `reported` a `Set<str>`, and look up each prefix of the name that ends before a `.`, and the whole name | `unknown_keys` 7, 12, 20 |
