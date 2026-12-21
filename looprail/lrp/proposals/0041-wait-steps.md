---
lrp: 41
title: Wait steps
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.2.2
supersedes:
migration:
---

## Motivation

A run may need to wait for an external condition without occupying a work slot.

## Specification

### The fields

`kind = "wait"` needs `until` and may set `timeout`, `retries` and `retry_delay`.

| Field | Type | Default | Holds |
| ----- | ---- | ------- | ----- |
| `until` | table | Required | The condition: exactly one of `file`, `command`, `signal` and `api`. |
| `timeout` | duration | unset: no timeout | How long one attempt of the step may wait. More than `0s`. |
| `retries` | integer | `0`: one attempt | How many more times the step waits when an attempt fails. `0` to `100`. |
| `retry_delay` | duration | unset: no pause | The pause between two attempts. More than `0s`, and needs `retries` of 1 or more. |

- `timeout`, `retries` and `retry_delay` are the step fields of [LRP-0026](#lrp-0026-step-timeouts-and-retries), written the same way and with the same rules, which this LRP extends to the kind. They sit on the step, as on a `shell` or `api` step.
- The step also takes the fields of every step: `description`, `needs`, `cwd`, `when`, `for_each`, `on_fail`, `max_loops`, `failover`, `max_retries` and `state_update`.
- `description` names the condition the step awaits.
- No field sets how often a condition is checked, but for `until.api`, which has a `poll` of its own.
- In a JSON file `until` is an object with the same keys.

### Load rules

The file fails to load in these cases.

- `until` is unset or no table; it holds none of `file`, `command`, `signal` and `api`, or more than one; or it holds another key.
- `timeout`, `retries` or `retry_delay` would fail on a shell step.
- The step declares outputs and its condition has none, as the condition's LRP says.

These fail by the rule that a step may not set a field its kind does not have ([LRP-0006](#lrp-0006-steps)):

- `idle_limit`, `env`, `run`, `accept_exit` and `ask`.
- `failover = "agent"`, which only an agent or agent-gate step may set ([LRP-0022](#lrp-0022-failure)).
- `until` on a step of another kind.

### How a wait ends

A `wait` step starts as any step does: once its `needs` have settled, and when its `when` is true. One attempt of it then waits until one of four things happens.

| What happens | The step |
| ------------ | -------- |
| The condition holds | Passes. |
| The condition reports a failure, where its LRP has one | The attempt fails at once, not at the timeout. |
| `timeout` runs out | The attempt fails as timed out. |
| The run is stopped | Stops waiting. See [Resuming](#resuming-lrp-0041). |

A failed attempt is followed by another while the step has `retries` left, as [Retries](#retries-lrp-0041) says. The last attempt's result is the step's.

A `wait` step is not a gate: it sets no `accepted`, and it passes or fails.

### Retries

Each attempt waits afresh with the full `timeout`. Retry delays fall outside it. Each `for_each` item retries independently. After retries run out, ordinary failure handling applies. A loop or manual retry restores all attempts. See [LRP-0026](#lrp-0026-step-timeouts-and-retries).

Waits take no limit slots and have no `idle_limit`. Only the condition can provide outputs. A person cannot answer a wait. Only `until.signal` accepts a signal.

### Resuming

- A run stopped while a `wait` step waits leaves the step unsettled. Resumed, the step goes back to waiting on the same condition.
- What a condition does on resume is in its LRP.
- `timeout` carries on over a resume. The time the attempt under way waited before the run was stopped still counts, and the time the run was stopped does not. A step with `timeout = "12h"` that waited 5 hours has 7 hours left when its run resumes.
- The attempts already made still count too: a resumed step has the `retries` it had left.

## Examples

A step that waits, with the shared fields. The condition here is a file ([LRP-0042](#lrp-0042-wait-for-a-file)):

```toml
[[step.devqueue]]
kind = "wait"
description = "Waiting for the next batch device test"
needs = ["build"]
timeout = "12h"
on_fail = "build"
max_loops = 3
until = {
  file = ".looprail/device_result.json",
}
```

- With no file in 12 hours the step fails as timed out, and the run goes back to `build`, three times at most.

Files that fail to load:

- A `wait` step with no `until`, or `until = {}`.
- `until = { file = "done", signal = true }`: a wait has exactly one condition.
- `until = { socket = "/tmp/s" }`: `socket` is no condition.
- `timeout = "0s"`, and `retry_delay = "1m"` with no `retries`.

## Compatibility

Every file that loads today still loads and means the same. `wait` was not a kind, so no file used it, and `until` is a field of this kind alone.

A file that names the kind and declares an earlier version fails under the since rule of [LRP-0001](#lrp-0001-spec-versioning), naming the kind and both versions.

The kind and its first condition, `until.file`, are available together from 1.2.2. Unknown conditions fail at load.
