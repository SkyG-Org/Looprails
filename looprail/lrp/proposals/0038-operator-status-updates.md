---
lrp: 38
title: Operator status updates
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.1.2
supersedes:
migration:
---

## Motivation

Long runs need progress updates between step events.

## Specification

### `status_every`

`[operator]` takes one more field:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `status_every` | string | `10m` | How often the operator posts a status update without being asked: a duration as `stuck_after` takes it, more than zero, such as `5m` or `1h`, or `"off"`. |

`"off"` turns the routine status updates off, and changes nothing else of the operator: it still writes its notes, investigates failures, proposes answers and answers questions.

### A status update

Every `status_every`, for as long as the run goes, the operator posts a status update without being asked. It holds:

- a headline of one line;
- a paragraph of detail;
- what worries it, if anything;
- an estimate of the time left: a range with a confidence, `high`, `medium` or `low`, or that the estimate is unknown.

Updates identify the source of the time range and its confidence. If the operator gives no estimate, the update uses run timings when available and reports an unknown estimate otherwise.

### When one is posted

- An update is posted every `status_every`, and also when a step that ran a long time ends, so its estimate is revised without waiting for the next interval.
- An update is skipped when nothing changed in the run since the last one.
- None is posted while the run waits only for a person, nor after the run ended.

- An update is bounded on its own, apart from `[operator.budget]`, and its turns spend none of that budget. An update that runs out of its bound posts nothing.

### Load rules

`status_every` must be the string `"off"` or a positive duration string.

## Examples

An operator that posts a status update every five minutes:

```toml
[metadata]
spec_version = "1.1.2"
name = "tests"

[agents.watcher]
lifetime = "run"

[[agents.watcher.llm]]
provider = "claude"

[operator]
agent = { name = "watcher" }
status_every = "5m"

[[step.test]]
kind = "shell"
description = "Runs the tests."
run = ["make test"]
```

Forty minutes into the run, with three of its eight steps done, an update could read: "Tests running, 3 of 8 steps done. `test` has taken twice as long as `build`, which is usual for this loop. Nothing worries me. About 25 to 40 minutes left, medium confidence."

## Compatibility

Version 1.1.2 shipped as a feature but changed existing operators by default, an exception to the MAJOR rule. By default, operators post every ten minutes and when long steps end. Set `status_every = "off"` to retain the previous behaviour. Files without an operator are unaffected.
