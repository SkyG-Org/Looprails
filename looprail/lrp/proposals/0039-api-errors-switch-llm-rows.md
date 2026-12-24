---
lrp: 39
title: API errors switch llm rows
author: Ariel Sosnovsky
status: implemented
type: change
since: 1.2.0
supersedes:
migration:
---

## Motivation

A named agent can continue on another row when a provider returns an HTTP error.

## Specification

### What switches rows

A prompt fails as `limited` when its row's harness reports either of these:

- a usage limit, as before;
- an API error: the provider's API answered with an HTTP status from 400 to 599, whatever the error's message says.

A failure with no API status, such as a harness that exits, an error that names no status, or a status below 400, is an ordinary failure, as before.

### What a limited failure does

Nothing else changes. An API error does everything a usage limit does under [LRP-0016](#lrp-0016-agents) and [LRP-0022](#lrp-0022-failure):

- The session closes, and its row is exhausted for the rest of the run.
- The next eligible row starts, with the original brief, the failure and a note that another model stopped at a usage limit or an API error.
- Switching counts toward neither loops nor `max_retries`, and a limited failure does not loop.
- After the last row, the step fails as `limited` and failover applies.
- A person's `retry` runs the last limited row again.

## Examples

An agent whose first row is a model behind `cmd acp`, with Claude after it:

```toml
[metadata]
spec_version = "1.2.0"
name = "docs"

[agents.investigator]
lifetime = "step"
[[agents.investigator.llm]]
command = ["cmd", "acp"]
model = "z-ai/glm-5.3-flash"

[[agents.investigator.llm]]
provider = "claude"
model = "sonnet"

[[step.investigate]]
kind = "agent"
description = "Finds the docs to change."
agent = { name = "investigator" }
brief = "briefs/investigate.md"
```

A 500 on the GLM row moves `investigate` to Sonnet without asking for a retry.

## Compatibility

Version 1.2.0 shipped as a MINOR change. Existing files still load, but an API error now counts as `limited` and bypasses ordinary failure loops. The next eligible row runs, or failover applies if none remains. This change in meaning is an exception to the MAJOR rule.
