---
lrp: 51
title: Explicit inputs for looprail steps
author: Codex
status: draft
type: feature
since:
supersedes:
migration:
---

## Motivation

A ticket planner takes an issue number, a parent number and a flag that tells it to file the plan. A caller wants to use the same issue for both numbers and set the flag to true. Inheriting inputs by name supplies only the issue.

Today the caller builds a one-element array and uses `for_each`. That makes a single plan a list of results. An explicit mapping lets the caller pass arguments and read the plan directly. It also lets a wave pass each ticket number together with a base branch chosen by the caller.

## Specification

A step of `kind = "looprail"` may set `input` to an object. This extends the input rules of [LRP-0015](#lrp-0015-looprail-steps). The keys are literal names of the child's static inputs. Each value is a JSON value.

### Which arguments the child receives

| Caller writes | Once | With `for_each` |
| --- | --- | --- |
| No `input` | Inherit the caller's same-named inputs. | Take the item's same-named fields, with a scalar item supplied as `item`. |
| An `input` object | Render the object once for the call. | Render the object separately for each item that runs. |

An explicit object supplies the entire argument list. Omitted names use the child's defaults. Even `input = {}` disables inheritance. A supplied value, including JSON null, must satisfy its schema. The child evaluates its own derived inputs as usual.

Strings in values, including those in nested objects and arrays, follow the template rules of [script input](#lrp-0047-script-steps). A single reference preserves its type. A reference embedded in text produces text. Object keys are never templated. All references resolve in the caller.

### Checks and failures

- At load, reject a non-object `input`, a key naming an unknown or derived child input, or an omitted static input without a default. These checks apply to explicit mappings even if the call may run zero times.
- Check references at load under the caller's usual dependency and scope rules. Reject `env` references and any use of `each` without `for_each`.
- Reject literal values outside the child's schema and statically incompatible types. For example, an integer reference cannot supply a string. Check the rendered value against the full schema before each child starts, including constraints such as bounds that depend on the value.
- A missing referenced value or invalid rendered argument fails that call before the child runs. Name the calling step, argument and, for a repeated call, the item. The usual item failure rules apply. A skipped call renders no arguments.

### Iteration and outputs

Mapping arguments leaves the original item intact. Item dependencies and agent overrides still read that item. The entry handed to the next step still combines the original item and the child's outputs. Mapped arguments add no fields to the entry.

A call without `for_each` still exposes individual child outputs. With `for_each` it still exposes a list, even for one item. Repeating a call renders its mapping again with the values available to that attempt.

## Examples

The child declares integer inputs `issue` and `parent`, a boolean `create_issue` and an output `waves`. Previously the caller needed two steps.

```toml
[[step.arguments]]
kind = "script"
description = "Build one planning item."
runtime = "jq"
input = { issue = "{{ inputs.issue }}" }
script = '{items: [{issue, parent: .issue, create_issue: true}]}'
outputs = { items = { description = "The planning call.", schema = { type = "array", items = { type = "object" } } } }

[[step.plan]]
kind = "looprail"
description = "Plan the ticket."
needs = ["arguments"]
looprail = "plan.toml"
for_each = "{{ steps.arguments.outputs.items }}"
```

With the mapping, a consumer that needs `plan` can read `{{ steps.plan.outputs.waves }}`.

```toml
[[step.plan]]
kind = "looprail"
description = "Plan the ticket under its own issue."
looprail = "plan.toml"
input = { issue = "{{ inputs.issue }}", parent = "{{ inputs.issue }}", create_issue = true }
```

For a list of tickets, the caller can rename an item field and supply a shared base. The JSON step below runs once per ticket.

```json
{
  "kind": "looprail",
  "description": "Land each ticket on the selected branch.",
  "looprail": "ticket.toml",
  "for_each": "{{ state.tickets }}",
  "input": {"issue": "{{ each.number }}", "base": "{{ inputs.base }}", "close": false}
}
```

## Compatibility

Existing calls omit `input` and keep their meaning. A file using the field on a looprail step must declare a spec version that supports it. The child needs no change. When replacing a one-item loop with a single call, update consumers that previously read a list.
