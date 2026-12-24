# The --std protocol's schema in Blood

This page covers the second half of the port of `looprail/internal/protocol/events`: `protocol`, its walk of each line's fields, and `json_schema`, the JSON Schema of the `--std` protocol that Go commits as `looprail/looprail-std.schema.json`. [Porting a Go package to Blood](blood-porting.md) links here from "The --std protocol's events".

## How Blood describes a type

Go reflects each line's type at run time: `jsonschema.ForType` gives its schema, and `walk` its fields' JSON paths. Blood has no reflection, so each line's type derives `TypeSchema` at compile time, beside `std.Json`.

- `type_schema.blood` holds the trait and its deriver, `derive_type_schema`, a pure function of the type's `std.meta.Schema`. It writes the type's JSON Schema as text, which `TypeSchema.type_schema(Option<Step>.None)` returns.
- The trait's `@deriver` names `attr_owner: std.Json`, so the deriver reads each field's `std.Json` attributes: `rename` names a property, `omit_empty` leaves it out of `required` and takes null out of its types, and `raw` makes it an object.
- `schema.blood` reads that text into a flat list of `SchemaNode`, with each node's children after it. It adds the line's summary and each field's doc, then writes the definitions back as text from the last node to the first, so no walk recurses.
- `protocol.blood` walks the same nodes for `protocol`'s fields, as Go's `walk` walks the type.
- No field table is written by hand. The one list kept by hand is `time_fields`, the 13 fields Go holds as a `time.Time`: Blood holds a time as a `str`, and the schema gives each a `format` of `date-time`.
- `a time field is a date-time` fails when the list drifts: a field must be a date-time exactly when its doc says RFC 3339, and each listed field must be one. No attribute can mark a time where it is declared, as "Writing a deriver" says.

| Blood type | Go type | Schema |
| ---------- | ------- | ------ |
| `str`, `bool`, an integer, a float | the same | `string`, `boolean`, `integer`, `number` |
| `std.json.Value` | `any` | the empty schema, written `true` where it has no description |
| a struct | a struct | an object with a property per field, its additional properties left open |
| `Vec<T>` | a slice | null or an array |
| `Map<str, T>` | a map | an object whose additional properties are `T`'s schema, never null |
| `Option<T>` | a pointer to `T` | null or `T`'s one type; an `Option` of a `Map` stays the map |
| a field with `omit_empty` | `omitempty` | not required, and never null |

## What it matches

On 2026-12-24 `json_schema` wrote the same 128,478 bytes as Go's `JSONSchema`, which equal the committed file. `the schema is the one Go writes` holds the bytes and the JSON value equal. A Go test run beside the checkout through `go test -overlay` dumped Go's results, and Blood's agreed:

- `protocol` lists the same 30 lines, with the same 497 fields, summaries and details. 28 of the 30 examples are the same bytes, each object's members sorted as Go's `pretty` sorts them. The other two, the authorize event and reply, differ in `&` alone, as "Where it differs" says.
- The errors of a line with a field no doc names, and of a doc no field has, read as Go's.
- The walk of the 30 types finds Go's 491 paths. Each reply also has `id`, `from`, `from.pid` and `from.mode`, which Go's walk leaves out of an embedded `ReplyMeta` and `Protocol` adds back, so the lists are the same.

## Where it differs

- Go's `JSONSchema` undoes the escapes `json.Marshal` writes for `<`, `>` and `&`. `std.json` writes none, so Blood has no `unescapeHTML`, and its test holds that a string with the text of an escape keeps it.
- The example on the protocol's card writes `&` as it is, where Go's `pretty` writes `\u0026`, as `json.Marshal` escapes it. The authorize event's and reply's examples hold one, so the guide's protocol page, which the site builds from `protocol`, would show it so. `std.json` decides it.
- `schema` returns the document as a `std.json.Value`, where Go returns a `*jsonschema.Schema`.
- A new line's type adds a `TypeSchema` derive and a branch of `type_schema_of`, beside its `LineValue` variant. `each line has a type of its own` fails when two lines share one.
- `std.Json` has no field it always leaves out, so Go's `json:"-"` case of `TestOmitNullNamesFieldsAsJSONDoes` has no Blood case.
- Go's tests check values against the schema with jsonschema-go's validator. Blood has no validator of draft 2020-12, so the tests use `looprail.spec.schema`'s checker. It reads no `$ref` and no `null` type, so the test helper puts each `$ref`'s definition in its place and turns a type with null into `anyOf` of `const: null` and the other types. It changes the schema alone, never the line it checks, and fails on a keyword the checker does not know.
- The decoder decodes a line into the type of its entry's example, as Go's does, by `decode_like`. A test's own line can borrow an existing line's type, since Blood decodes only the types `LineValue` holds.

## Writing a deriver

- A trait with `@deriver(f)` can live in the package that derives it: `derive_type_schema` is in `looprail.protocol.events`, beside the types it describes.
- A deriver's errors show only when a derive uses it, as a test that reaches the type. A missing `?` on a call that can fail is refused there, naming the deriver's function that makes the call.
- `std.meta.Field.attrs` holds the attributes of one trait only: the derived trait's, or its `attr_owner`'s. A deriver cannot read both its own and `std.Json`'s.
- `Field.doc` holds the target's own fields' docs. The fields of a nested type the schema reaches have empty docs, and their attributes are there.
- A field's default that names a constant, such as `ZERO_TIME`, reads as `Default.Computed`, not as its value.
- A refined `str`, such as `type Stamp = str where …`, has no `std.Json` in an `Option`, so it cannot mark a time.
