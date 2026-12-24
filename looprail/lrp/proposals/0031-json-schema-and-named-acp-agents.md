---
lrp: 31
title: JSON Schema declarations and named ACP agents only
author: Ariel Sosnovsky
status: implemented
type: breaking
since: 1.0.0
supersedes: 5, 30, 35
migration: 1.0.0
---

## Motivation

A common schema lets authors describe nested values consistently across inputs, outputs and state. The same major release removes deprecated agent forms.

## Specification

### Where a schema goes

- An input (`[inputs.static.<name>]`), a declared output (`[step.<name>.outputs]`, one key per output) and a state entry (`[state.<name>]`) each hold `schema`, a TOML table, or JSON object, that is a JSON Schema for the value. It is required.
- `description` stays beside `schema`, and is required where it is today. `default` stays beside `schema` on an input and a state entry, and nowhere else.
- `type`, `values`, `min`, `max`, `min_length`, `max_length` and `items` are no longer fields of a declaration. The item field, a declaration inside `items`, is gone: a list's items are the `items` keyword of an `array` schema.
- `[outputs.<name>]` of a file ([LRP-0024](#lrp-0024-outputs-of-a-looprail)) declares nothing and is unchanged. It takes the schema of what its `from` names.
- The outputs a kind sets itself (`answer`, `verdict`, a decision-model step's, `status_code`, `body`, `text`) and a step's `status`, `loops` and `accepted` keep their meaning.

### The schemas looprail reads

A schema is JSON Schema draft 2020-12. `$schema` may be left out; when set, it must be `https://json-schema.org/draft/2020-12/schema`. In TOML a `$` key is quoted: `"$schema" = "..."`.

| Keywords | Allowed |
| -------- | ------- |
| `type`, `enum`, `const`, `multipleOf`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `minLength`, `maxLength`, `pattern`, `minItems`, `maxItems`, `uniqueItems`, `minContains`, `maxContains`, `minProperties`, `maxProperties`, `required`, `dependentRequired` | Yes, as 2020-12 defines them |
| `properties`, `patternProperties`, `additionalProperties`, `propertyNames`, `items`, `prefixItems`, `contains`, `allOf`, `anyOf`, `oneOf`, `not`, `if`, `then`, `else`, `dependentSchemas`, `unevaluatedItems`, `unevaluatedProperties` | Yes, holding schemas that follow these same rules |
| `$comment`, `title`, `examples`, `deprecated`, `readOnly`, `writeOnly`, and `description` below the top | Yes, as annotations that check nothing. A nested `description` is shown to an agent with its property |
| `$ref`, `$defs`, `definitions`, `$id`, `$anchor`, `$dynamicRef`, `$dynamicAnchor`, `$vocabulary` | No: a schema is self-contained, and nothing is fetched or resolved |
| `default`, anywhere in the schema | No: an input's or a state entry's `default` stands beside `schema`, and nothing fills in a default inside a value |
| `description` at the top of the schema | No: it stands beside `schema` |
| `format`, `contentEncoding`, `contentMediaType`, `contentSchema` | No: they would check nothing |
| Any other key | No: it fails, so a misspelt keyword does not pass unchecked |

- The top of `schema` is a table. A boolean schema, `true` or `false`, may stand where a keyword holds a schema, as in `additionalProperties = false`.
- `type` is one of `string`, `integer`, `number`, `boolean`, `array` and `object`, or a list of them. `null` is not a type here, and `enum` and `const` hold no null: no value in a looprail is null.
- `pattern` and `patternProperties` are regular expressions in RE2 syntax: no back-references and no look-around.
- An empty schema, `schema = {}`, takes any value.

### Load rules for a schema

A schema fails to load when it breaks the 2020-12 meta-schema (`minLength = -1`, `required = "x"`), or any of these:

- a keyword this LRP does not allow, or one it does not know;
- a keyword that applies only to a type the schema's own `type` excludes, as `minLength` with `type = "integer"`, or `items` with `type = "object"`;
- a lower bound above its upper bound on the same schema: `minimum` and `maximum`, `minLength` and `maxLength`, `minItems` and `maxItems`, `minContains` and `maxContains`, `minProperties` and `maxProperties`;
- an empty `enum`;
- a `pattern` that is not RE2.

A keyword that takes a whole number takes a float such as `2.0` too, as 2020-12 counts it whole. A `default` must check out against `schema`. An error names the field down to the keyword: `inputs.static.issue.schema.minimum`, `step.review.outputs.findings.schema.items.properties.title.minLength`.

### Required values and defaults

- An input with no `default` is required, as today. A step must set every output it declares and none it does not, as today. Neither is written with `required`, which applies inside an `object`.
- A state entry starts from its `default`. With none, it starts from the empty value of its `type`: `""`, `false`, `0`, `0.0`, `[]` or `{}`. A state entry needs a `default` when its `type` is not exactly one type, or when that empty value fails its schema, as with an `enum` or a `minLength` of 1.
- An item of a list holds the properties its schema's `required` names. The migration table writes every field `items` named into `required`, which is what `items` meant.
- `additionalProperties` is left to the author. Left out, an object may hold properties its schema does not name, as an item may today.

### Checking a value

Every value looprail takes is checked against its schema before it is used: an input before any step runs, an output before the step passes, a state change before it is applied, and a default when the file loads. A value that fails changes nothing, and the error names the first rule it breaks.

- **Numbers.** JSON Schema's rules hold: a number with no fraction is an `integer` whatever its form, so `2.0` and `2e0` pass `type = "integer"`. A value that passes `integer` is handed on as a whole number, so `{{ ... }}` renders `2.0` as `2`. Whole numbers from -2^63 to 2^63-1 are held exactly; any other number is a 64-bit float. TOML's integers and floats are the same JSON numbers.
- **Text.** Some values arrive as text: a shell step's `KEY=value` line in `$LOOPRAIL_OUTPUTS` and `$LOOPRAIL_STATE_UPDATES`, and an input a caller gives as text. When `type` is `"string"`, the text is the value. When `type` names no `string`, the text is read as JSON, so a boolean is `true` or `false` and a list or an object is JSON. Otherwise, with `type` left out or naming `string` among others, the text is read as JSON when that is JSON and passes the schema, and is the text itself when it is not.
- **Inputs** may have any schema. An `array` or `object` input given as text is JSON, by the rule above.
- **Append.** `append` to a state entry ([LRP-0029](#lrp-0029-run-state)) takes a list of entries; it is allowed when the entry's `type` is `"array"`, and the list it leaves must pass the whole schema, `maxItems` and `uniqueItems` among it.

### What a reference knows of its type

Load-time checks of references ([LRP-0018](#lrp-0018-templates-and-references)) read a schema's top level only:

- Its type is its `type` when that is one type, the type of every `enum` or `const` value when they share one, and unknown otherwise. `integer` and `number` compare as numbers.
- A `when` that compares a value whose schema has `enum` or `const` with a string checks the string against them.
- `for_each` needs a reference whose type is `array`, or unknown. `each` takes the schema's `items`, and `each.<field>` is checked against that schema's `properties` when it names any.
- No reference reaches inside an `object` value. It renders as JSON, as a list does.

### An agent step

The prompt gives the agent each output with its schema and description, and the JSON object the agent ends with is checked against them. The state tools check a change against the entry's schema, and a failed check names the entry and the rule.

### Run state

`[state.<name>]` ([LRP-0029](#lrp-0029-run-state)) takes `description`, `default` and `schema`, by the rules above. Everything else LRP-0029 sets out, reading, changing, lasting across runs and looprails, holds as written. Its rule that an `enum` with no `default` fails becomes the rule that a state entry with no empty value needs one.

### Agents by name only

An `agent` table holds `name` and nothing else, on a step, on a `looprail` step's override ([LRP-0015](#lrp-0015-looprail-steps)) and on `[operator].agent` ([LRP-0025](#lrp-0025-the-operator)).

- `agent.provider`, `agent.command` and `agent.model` are no longer fields. The inline agent they made, with its fresh session per prompt, is gone.
- `name` is required, and names an `[agents.<name>]` table as [LRP-0016](#lrp-0016-agents) sets out. What was inline moves onto one `llm` row of that agent, and `lifetime = "step"` is the session an inline agent had.
- `[agents.<name>]`, `lifetime`, the llm rows and `[harnesses]` hold as LRP-0016 wrote them, apart from the rows below.

### ACP harnesses only

An llm row runs an ACP harness: its `provider` is `claude`, `codex`, `grok`, `pi` or `goose`, or a `[harnesses.<name>]` of the file, or the row sets `command`.

- `ollama`, `openai`, `openrouter`, `openai-compatible`, `commandcode` and `goinfer` are no longer providers. A row that names one fails, unless the file has a `[harnesses]` table of that name or the row sets `command`, where `provider` is only a label.
- `endpoint` and `auth_env` are no longer fields of an llm row, whatever the row runs. An ACP harness says in its own configuration where it calls and where its key is.
- `model` is the model as the harness names it. The path to a `.gguf` file has no meaning of its own, and a harness that does not offer it fails the row as it does any model.
- The `api` step kind stays as it is, since it is no LLM provider, and so do the decision-model providers of [LRP-0011](#lrp-0011-decision-model-steps), such as `jev`.

Files declaring 0.x require migration to 1.0.0. Values that fail schema validation identify the offending path and constraint.

## Examples

Before, at 0.10.0:

```toml
[inputs.static]
issue = { type = "int", description = "The issue to fix.", min = 1 }
mode = { type = "enum", description = "How hard to check.", values = ["fast", "full"], default = "fast" }

[step.review.outputs]
findings = {
  type = "list",
  description = "One item per problem.",
  items = { title = { type = "string", min_length = 1 }, line = { type = "int", min = 1 } }
}
```

After, at 1.0.0:

```toml
[inputs.static]
issue = { description = "The issue to fix.", schema = { type = "integer", minimum = 1 } }
mode = { description = "How hard to check.", schema = { type = "string", enum = ["fast", "full"] }, default = "fast" }

[step.review.outputs]
findings = {
  description = "One item per problem.",
  schema = {
    type = "array",
    items = {
      type = "object",
      required = ["title", "line"],
      properties = { title = { type = "string", minLength = 1 }, line = { type = "integer", minimum = 1 } }
    }
  }
}
```

The same output in a JSON file, where `schema` is plain JSON Schema:

```json
{"step": {"review": {"outputs": {"findings": {
  "description": "One item per problem.",
  "schema": {"type": "array", "items": {"type": "object", "required": ["title", "line"],
    "properties": {"title": {"type": "string", "minLength": 1}, "line": {"type": "integer", "minimum": 1}}}}
}}}}}
```

What the old types could not say, at 1.0.0:

```toml
[state.labels]
description = "The labels the pull request gets, at most three."
schema = { type = "array", items = { type = "string", pattern = "^[a-z-]+$" }, maxItems = 3, uniqueItems = true }
```

At 1.0.0, `inputs.static.issue.type` is invalid. Use `schema.type = "integer"` instead of `"int"`.

An inline agent and a backend looprail called itself, at 0.10.0:

```toml
[agents.local]
lifetime = "step"

[[agents.local.llm]]
provider = "ollama"
model = "gemma4"
endpoint = "http://127.0.0.1:11434/v1"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { provider = "claude", model = "opus" }
brief = "briefs/code.md"

[[step.review]]
kind = "agent"
description = "Reviews the fix."
needs = ["code"]
agent = { name = "local" }
brief = "briefs/review.md"
```

After, at 1.0.0, with the inline agent named and the model reached through `pi`:

```toml
[agents.local]
lifetime = "step"

[[agents.local.llm]]
provider = "pi"
model = "ollama/gemma4"

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"
model = "opus"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief = "briefs/code.md"

[[step.review]]
kind = "agent"
description = "Reviews the fix."
needs = ["code"]
agent = { name = "local" }
brief = "briefs/review.md"
```

At 1.0.0 the first example fails at `step.code.agent.provider`, `agents.local.llm[0].provider` and `agents.local.llm[0].endpoint`.

## Compatibility

No 0.x file loads: each fails on `spec_version`, pointing to the migration guide to 1.0.0. A file that used named agents on ACP harnesses changes only its declarations. A file moved by the guide's table means what it meant, with these differences:

- An inline agent becomes a named agent with `lifetime = "step"`, which keeps its session through the `on_fail` retries of its step, where an inline agent started afresh for every prompt.
- A model that ran on a removed backend runs through an ACP harness, with that harness's tools, limit slot and model names.

- A boolean written as text is `true` or `false`. Text such as `1`, `t` or `TRUE`, which a `bool` took before, fails.
- An input may be any type, an `array` or `object` among them.

## Migration

Move declarations into `schema`, name inline agents and replace removed providers and fields before setting `spec_version` to `1.0.0`. See the [migration guide to 1.0.0](#migrating-to-100).
