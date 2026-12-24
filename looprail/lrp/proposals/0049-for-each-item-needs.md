---
lrp: 49
title: Needs between for_each items
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.3.1
supersedes:
migration:
---

## Motivation

A planner returns a list of work items, and some of them build on others: ticket 103 needs ticket 101 merged first. Which item needs which is known only once the planner has run, so `needs`, which names steps written in the file ([LRP-0006](#lrp-0006-steps)), cannot say it.

A `for_each` step starts all its items at the same time ([LRP-0020](#lrp-0020-for-each)). The only way to order them today is to split the list into batches and run one batch after another. An item then waits for the whole batch before it, even for items it does not need.

A file needs to say, per item, which other items of the same list must finish first, so each item starts as soon as those have.

## Specification

Step `needs` orders steps. Two new fields order the items inside one `for_each` step.

| Field        | Holds                                                                  | Resolves, per item, to        |
| ------------ | ---------------------------------------------------------------------- | ----------------------------- |
| `each_key`   | One reference, `{{ each }}` or `{{ each.<field> }}`: the item's name.  | A string or an integer.       |
| `each_needs` | One reference, `{{ each.<field> }}`: the keys of the items it needs.   | A list of strings or integers. |

### At load

- A step sets both fields or neither, and only with `for_each`. Any kind that takes `for_each` may set them.
- Each field is exactly one reference of the form its row shows, with nothing around it.
- When the items' shape is known, the types are checked as `each.<field>` is: the key a string or an integer, the needs a list of the key's type.

### When the step starts

The step reads its list once, as it does today, and checks it before any item runs. It fails, naming the items and running none, when:

- two items have the same key;
- an item needs a key that no item of the list has;
- an item needs itself, or items need each other in a cycle.

A key and a need are equal as `==` compares them in `when` ([LRP-0019](#lrp-0019-conditional-steps)): the integer `101` is not the string `"101"`.

### While it runs

- An item starts once every item it needs has passed or been skipped. This is the rule `needs` has for steps.
- An item whose `when` is false is skipped at once, whatever it needs, and counts as done for the items that need it.
- An item takes its slot of the limits only when it starts ([LRP-0023](#lrp-0023-limits)). Items that can start at the same moment take slots in item order.
- An item cannot read the outputs of the items it needs.

### When an item fails

- A failed item stops no other item. Every item that needs it, directly or through other items, does not run.
- Every other item runs to its end. The step then fails, and its failure names the failed items and the items that did not run.
- The step's failure is handled as any step's is ([LRP-0022](#lrp-0022-failure)). `on_fail` sends the run back, and the step then reads its list anew and runs every item.
- A person's `retry` runs the failed items and the items that did not run, in the order their needs give. Items that passed are not run again.
- A person's `skip` skips the step. The items that did not run stay that way.

### What does not change

- A `for_each` step without these fields runs as before.
- `steps.<name>.outputs` is the list of entries in item order, not in the order the items finished. The entry of an item that did not run holds the item's fields alone.
- A step that needs this one waits for all its items, as before.
- On a `looprail` step, an item's fields reach the looprail as before ([LRP-0015](#lrp-0015-looprail-steps)). The key and the needs are inputs of the looprail only if it names them as inputs.
- These fields add no cap on how many items run at once. The limits cap them as before, and a `looprail` step's items still take no slot.

## Examples

A planner returns five tickets, and `ticket` runs a looprail for each once the tickets it needs have passed:

```toml
[[step.plan]]
kind = "agent"
description = "Plans the tickets and which tickets each one needs done first."
agent = { name = "planner" }
brief = "briefs/plan.md"
outputs = {
  tickets = {
    description = "The tickets, each with the tickets it needs done first.",
    schema = {
      type = "array",
      items = {
        type = "object",
        required = ["issue", "needs"],
        properties = {
          issue = { type = "integer" },
          needs = { type = "array", items = { type = "integer" } }
        }
      }
    }
  }
}

[[step.ticket]]
kind = "looprail"
description = "Runs each ticket once the tickets it needs have passed."
needs = ["plan"]
for_each = "{{ steps.plan.outputs.tickets }}"
each_key = "{{ each.issue }}"
each_needs = "{{ each.needs }}"
looprail = "looprails/ticket.toml"
```

Say `plan` returns this list:

```json
[
  { "issue": 101, "needs": [] },
  { "issue": 102, "needs": [] },
  { "issue": 103, "needs": [101] },
  { "issue": 104, "needs": [101, 102] },
  { "issue": 105, "needs": [103, 104] }
]
```

- 101 and 102 start at once. 103 starts when 101 passes, without waiting for 102. 104 starts when both have passed, and 105 when 103 and 104 have.
- If 101 fails, 103, 104 and 105 do not run. 102 runs to its end, and the step then fails, naming 101 as failed and 103, 104 and 105 as not run.
- A `retry` then runs 101 again, and 103, 104 and 105 after it as their needs allow. 102 is not run again.

Each of these lists fails the step before any ticket runs:

```json
[
  { "issue": 101, "needs": [999] }
]
```

```json
[
  { "issue": 101, "needs": [102] },
  { "issue": 102, "needs": [101] }
]
```

The first needs a key no item has, and the second is a cycle.

The fields may have any names, and any kind that takes `for_each` may set them. Here each entry of `build` waits for the entries its `after` field names:

```toml
[[step.publish]]
kind = "shell"
description = "Publishes each package once the packages it is built on are published."
needs = ["build"]
for_each = "{{ steps.build.outputs }}"
each_key = "{{ each.name }}"
each_needs = "{{ each.after }}"
run = ["make publish-{{ each.name }}"]
```

## Compatibility

Existing files are unchanged: a `for_each` step that sets neither field loads and runs as before. Older versions reject `each_key` and `each_needs`.
