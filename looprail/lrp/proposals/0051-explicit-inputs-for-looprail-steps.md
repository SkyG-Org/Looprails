---
lrp: 51
title: Explicit inputs for looprail steps
author: Codex
status: implemented
type: feature
since: 1.3.2
supersedes:
migration:
---

## Motivation

**Add one optional field, `input`, to a step that calls another looprail.** It lets you pass arguments directly to the looprail you call.

Suppose you have issue 123. You want `plan-waves.toml` to plan that issue and file the work under the same issue. Today you need a separate step to build a list of one item and a `for_each` to pass it. With this proposal you can write the call directly.

```toml
[[step.plan]]
kind = "looprail"
description = "Plan the issue and file the work under it."
looprail = ".agents/looprails/plan-waves.toml"
input = {
  issue = "{{ inputs.issue }}",
  parent = "{{ inputs.issue }}",
  create_issue = true
}
```

Read each line of `input` from left to right. The name on the left belongs to the child, the looprail being called. The value on the right comes from the caller.

| Child input | Where the value comes from | Value the child receives |
| --- | --- | --- |
| `issue` | The caller's issue number | `123` |
| `parent` | The same issue number | `123` |
| `create_issue` | A constant in the call | `true` |

The child runs once. A later step can read its plan directly as `{{ steps.plan.outputs.waves }}`.

## Specification

### What gets passed

A step of `kind = "looprail"` may set `input` to an object. Its keys name the child's static inputs.

**If you omit `input`, the current rules stay in effect.** A single call passes the caller's inputs that match the child's by name. With `for_each`, the matching fields come from each item instead. A non-object item supplies the field `item`.

**Specifying `input` disables all implicit input passing by name.** This applies even to `input = {}`. LoopRail passes only the arguments listed in `input`. It never fills in omitted arguments from the caller's inputs or from a `for_each` item, even when the names match. An omitted argument uses the child's default. If it has no default, the call fails to load.

For example, suppose the caller has `base = "release"` and the child defaults to `issue = 0` and `base = "main"`. Assume all other child inputs have defaults.

| What you write on a single call | Child's `base` | Why |
| --- | --- | --- |
| Omit the field | `"release"` | The name matches. |
| `input = {}` | `"main"` | The empty object passes no arguments. |
| `input = { issue = 123 }` | `"main"` | Only `issue` is passed. The caller's `base` is ignored. |
| `input = { base = "staging" }` | `"staging"` | The call supplies a value. |

### Where values come from

Values can be constants or references to the caller's inputs, state or earlier step outputs. Inside `for_each`, they can also refer to the current item. The child computes its own derived inputs as usual.

The same [template rules as script inputs](#lrp-0047-script-steps) apply throughout nested objects and arrays. Keys are literal. A reference alone keeps its type. For issue 123, `"{{ inputs.issue }}"` passes the integer `123`, while `"Issue {{ inputs.issue }}"` passes the string `"Issue 123"`.

### Checks and failures

At load, reject an explicit `input` if any of these conditions holds, even when the step may run zero times.

- The field is not an object, a key names an unknown or derived child input, or a required child input is missing.
- A reference violates the caller's scope or dependency rules, refers to `env`, or uses `each` without `for_each`.
- A literal violates the child's schema or a reference has a known incompatible type.

Before each child starts, resolve the references and check every supplied value against the child's full schema. For example, an integer may still fall outside the permitted range. An explicit JSON `null` is a supplied value and must satisfy the schema.

A missing referenced value or invalid argument fails that call before the child starts. The error identifies the calling step, the argument and, for a repeated call, the item. A skipped call evaluates no arguments. Each new attempt evaluates them again.

## Examples

### Replacing a one-item loop

Here is the current workaround for the call in the motivation. The first step exists solely to pass three arguments to the second.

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
looprail = ".agents/looprails/plan-waves.toml"
for_each = "{{ steps.arguments.outputs.items }}"
```

Replace both steps with the single `plan` step above. Consumers that read the list `{{ steps.plan.outputs }}` now read individual outputs such as `{{ steps.plan.outputs.waves }}`.

### Calling once per ticket

Suppose `state.tickets` contains `[{"number": 123}, {"number": 456}]` and the caller's `base` is `"release"`. This JSON step calls `ticket.toml` twice.

```json
{
  "kind": "looprail",
  "description": "Land each ticket on the selected branch.",
  "looprail": "ticket.toml",
  "for_each": "{{ state.tickets }}",
  "input": {
    "issue": "{{ each.number }}",
    "base": "{{ inputs.base }}",
    "close": false
  }
}
```

| Call | `issue` | `base` | `close` |
| --- | --- | --- | --- |
| First ticket | `123` | `"release"` | `false` |
| Second ticket | `456` | `"release"` | `false` |

If a ticket also contains `"close": true` and you remove `close` from the mapping, the child uses its own default for `close`. To pass the ticket's value, write `close = "{{ each.close }}"` in TOML.

## Compatibility

Existing calls keep their meaning. Only the caller using the new field needs to declare a spec version that supports it.

The usual `for_each` rules for dependencies, agent overrides, failures and output order still apply. Dependencies and overrides use the original item. Each result entry contains the original item's fields plus the child's outputs. Passing `number` as `issue` above leaves `number` in the entry and adds no `issue` field by itself.

A single call exposes individual outputs. A call with `for_each` still returns a list, even when only one item runs.
