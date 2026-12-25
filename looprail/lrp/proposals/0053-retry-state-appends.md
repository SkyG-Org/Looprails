---
lrp: 53
title: Apply each successful item's state appends once
author: Codex
status: draft
type: breaking
since:
supersedes:
migration: 2.0.0
---

## Motivation

A batch records the tickets it completes. Ticket 101 passes, 102 is skipped and 103 fails. A person retries the batch and 103 passes. Today the list can read `[101, 101, 103]` even though 101 ran once. A later step that processes this list can act on ticket 101 twice.

The proposed result is `[101, 103]`.

## Specification

For a `for_each` step, apply the `state_update.append` entries of each successful item once per execution of the step. An execution includes retries and continuations that keep item results. A new visit to the step through an `on_fail` loop starts a new execution.

- When a person retries failed items, keep the outputs of items that passed. Do not repeat their already applied appends. Apply the appends of each newly successful item once.
- Continuing an interrupted execution follows the same rule. If a successful item's updates were still pending at interruption, apply them once when due. A completed append stays completed even if another step has since changed the list.
- A skipped item contributes no append. An item that never ran contributes none. Keeping a result does not remove its output from the step's entries.
- Preserve existing entries. Within each attempt apply newly due updates in original item order, regardless of completion order. If item 2 succeeds before a retry makes item 1 succeed, the list records 2 then 1. The step's output entries remain in original item order.
- Count items, not distinct values. Two items emitting the same value both contribute it. Preserve repeated values within an array and all declared append operations.
- On a fresh execution through `on_fail`, apply successful items' updates again, even for keys seen on an earlier execution. Keep the usual rules for automatic retries, item dependencies and the selection of items to rerun.

This changes how retained results affect state. It provides no guarantee about external actions performed by an item that runs again.

## Examples

The caller has an integer array state named `completed`, initially empty. Each successful child returns its ticket number as `ticket`.

```toml
[[step.batch]]
kind = "looprail"
description = "Run approved tickets."
looprail = "ticket.toml"
for_each = "{{ state.tickets }}"
each_key = "{{ each.id }}"
each_needs = "{{ each.needs }}"
when = "{{ each.approved }}"
state_update = { append = [{ completed = "{{ outputs.ticket }}" }] }
```

The declaration is unchanged in both formats. The equivalent JSON update is `{"state_update":{"append":[{"completed":"{{ outputs.ticket }}"}]}}`.

| Event | Previous completed list | Proposed completed list |
| --- | --- | --- |
| 101 passes, 102 skips, 103 fails | [101] | [101] |
| Retry succeeds for 103 | [101, 101, 103] | [101, 103] |
| A new loop runs 101 and 103 successfully | [101, 101, 103, 101, 103] | [101, 103, 101, 103] |

## Compatibility

This breaks the documented rule that a retained item on a step with `each_key` and `each_needs` contributes its outputs again on a person's retry. Consumers counting those repeated contributions will see fewer entries. Calls without retained results keep their behavior.

## Migration

Review consumers of appended lists before adopting spec 2.0.0. Use an explicit attempt counter if the workflow needs to count attempts. The migration guide covers the author checks.
