---
lrp: 12
title: Human steps
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.1.0
supersedes:
migration:
---

## Motivation

A human step lets a person decide how a run proceeds.

## Specification

- `kind = "human"` needs `ask`, a template rendered as plain text, and may set `choices`, a non-empty list of answers, none blank or listed twice. It declares no outputs, and sets `answer`, a string: the reply.
- Selecting a choice sets `answer` to that choice. A person may also reply with text.
- The reply `stop`, in any case, ends the run at once, with no failover.

The full text is [`human` steps](#human-steps).

## Examples

```toml
[[step.merge]]
kind = "human"
description = "Asks a person whether to merge."
needs = ["review"]
ask = "Merge {{ inputs.branch }}?"
choices = ["merge", "wait"]
```

## Compatibility

This LRP records a part of the format as it stood in 0.1.0, the first version of the spec, and changes no file.
