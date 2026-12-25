---
lrp: 52
title: Conditional looprail steps
author: Codex
status: implemented
type: feature
since: 1.3.2
supersedes:
migration:
---

## Motivation

A person approves or declines a batch of tickets. To run a child looprail only on approval, the caller builds a list of one item on approval and an empty list on refusal. The reader has to inspect the list builder to see the condition. A caller that expects one report must also collect it from a list.

A `when` on the call would put the decision beside the work it controls. The same condition could select individual tickets in an actual list.

## Specification

A step of `kind = "looprail"` may set `when`. This lifts the exception in [LRP-0019](#lrp-0019-conditional-steps) and adds `when` to the common fields allowed by [LRP-0015](#lrp-0015-looprail-steps).

### At load

Use the same expression syntax, reference scope and type checks as for any other `when`. The expression belongs to the caller. A reference to a step output follows the caller's `needs` rules. An `each` reference requires `for_each`.

The child and every file it calls must still load. Even a literal false condition cannot hide a missing child, a cycle, an invalid override or a bad reference. A condition grants no other step fields.

### One call

Once the step's dependencies are satisfied, evaluate its condition before supplying arguments to the child.

- An absent or true condition runs the child as usual. Its outputs, failure and state updates follow the existing rules.
- A false condition skips the step. No child runs, no runtime input value is required for that call, and the step applies no state update. An error evaluating the condition follows the usual failure rules.
- A skipped step satisfies a downstream `needs`. Its status is `skipped`. Its individual outputs have no value. A consumer can guard on the call's status or read a state value that keeps its default on a skip.
- Each time the call is reached again through a loop, evaluate the condition again. A skip supplies no outputs from an earlier iteration.

### Repeated calls

With `for_each`, the caller reads the list and checks any item keys and dependencies before any item runs. Evaluate `when` separately for each original item. A false condition skips that item immediately. It contributes no child outputs or state updates.

An item that needs a skipped item may proceed once its other needs are satisfied, as in [LRP-0049](#lrp-0049-needs-between-for_each-items). A false condition cannot make a duplicate key, a missing dependency or a cycle valid.

An empty list or a list with every item skipped skips the step. Otherwise the usual rules for repeated steps govern entries, their order, state updates and failure. One selected item still gives a repeated step's list. The condition does not turn that list into an individual result.

## Examples

The caller and `batch.toml` both declare `tickets`. The caller also declares a boolean `approved`. Previously the caller could select zero or one call this way.

```toml
[[step.select]]
kind = "script"
description = "Prepare one batch on approval."
runtime = "jq"
input = { approved = "{{ inputs.approved }}", tickets = "{{ inputs.tickets }}" }
script = '{items: [select(.approved) | {tickets}]}'
outputs = { items = { description = "The approved batch, if any.", schema = { type = "array", items = { type = "object" } } } }

[[step.batch]]
kind = "looprail"
description = "Run the approved batch."
needs = ["select"]
looprail = "batch.toml"
for_each = "{{ steps.select.outputs.items }}"
```

With `when`, the child inherits `tickets` by name. It declares a string output called `report`. The consumer runs only when the child passed.

```toml
[[step.batch]]
kind = "looprail"
description = "Run the approved batch."
looprail = "batch.toml"
when = "{{ inputs.approved }}"

[[step.show]]
kind = "shell"
description = "Print the batch report."
needs = ["batch"]
when = "{{ steps.batch.status == 'passed' }}"
run = ["echo {{ steps.batch.outputs.report }}"]
```

In this JSON step, each ticket has a boolean `approved` and an integer `issue`. The child declares only `issue`. The caller can still test `approved`.

```json
{
  "kind": "looprail",
  "description": "Run each approved ticket.",
  "looprail": "ticket.toml",
  "for_each": "{{ state.tickets }}",
  "when": "{{ each.approved }}"
}
```

## Compatibility

Calls without `when` retain their meaning. The caller must declare a spec version supporting `when` on looprail steps. The child needs no change. The feature works with existing input inheritance. Replacing a zero-or-one list with a single conditional call changes how consumers read outputs.
