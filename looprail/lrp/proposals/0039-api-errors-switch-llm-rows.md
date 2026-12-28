---
lrp: 39
title: Provider errors switch llm rows
author: Ariel Sosnovsky
status: implemented
type: change
since: 1.2.0
supersedes:
migration:
---

## Motivation

A named agent can continue on another row when its provider fails: at a usage limit, on an HTTP error of its API, or on an error its harness returns over ACP.

## Specification

### What a provider error is

A provider error is a failure of a row's harness or of the provider behind it, not of the step's work. A prompt ends in one in any of these ways:

- a usage limit, as before;
- an API error: the provider's API answered with an HTTP status from 400 to 599, whatever the error's message says;
- an ACP error: the harness answered the prompt with an error over ACP that carries no HTTP status;
- another failure of the harness during the prompt, such as a harness that exits.

A failure of the work itself, such as a gate's rejected verdict, is not a provider error.

### What switches rows

A provider error may move a named agent to its next available row, as a usage limit does under [LRP-0016](#lrp-0016-agents). LoopRail or a person decides whether it does.

- A usage limit or an API error fails the prompt as `limited`. The agent then continues on the next available row, unless a person decides that it does not.
- An ACP error or another failure of the harness may move the agent in the same way. When it does not, it is an ordinary failure, as before.

### What a switch does

Nothing else changes. A switch after any provider error does what a switch after a usage limit does under [LRP-0016](#lrp-0016-agents) and [LRP-0022](#lrp-0022-failure):

- The session closes, and its row is exhausted for the rest of the run.
- The next available row starts, with the original brief, the failure and a note that another model stopped at a provider error.
- Switching counts toward neither loops nor `max_retries`, and a limited failure does not loop.
- After the last row, a usage limit or an API error fails the step as `limited` and failover applies.
- A person's `retry` runs the last limited row again.

A row whose prompt fails as `limited` may be exhausted for the rest of the run even when the agent does not switch.

## Examples

An agent whose first row is Codex, with Claude after it:

```toml
[metadata]
spec_version = "1.2.0"
name = "docs"

[agents.investigator]
lifetime = "step"
[[agents.investigator.llm]]
provider = "codex"

[[agents.investigator.llm]]
provider = "claude"
model = "sonnet"

[[step.investigate]]
kind = "agent"
description = "Finds the docs to change."
agent = { name = "investigator" }
brief = "briefs/investigate.md"
```

A 500 from the API behind the Codex row can move `investigate` to Sonnet, and the move spends no `retry`. An ACP error on that row with no HTTP status can move it in the same way.

## Compatibility

Version 1.2.0 shipped as a MINOR change. Existing files still load, but an API error now counts as `limited` and bypasses ordinary failure loops. The agent may continue on the next available row, or failover applies if none remains. This change in meaning is an exception to the MAJOR rule.

An ACP error or another failure of the harness that does not switch rows stays the ordinary failure it was, so this wording changes no file.
