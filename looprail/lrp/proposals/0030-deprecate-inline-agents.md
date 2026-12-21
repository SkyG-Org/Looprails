---
lrp: 30
title: Deprecate inline agents
author: Ariel Sosnovsky
status: superseded
type: change
since: 0.9.0
supersedes:
migration:
---

## Motivation

An inline agent, `provider` or `command` on the step, starts a fresh session per prompt, has no llm rows, and is gone when a failure needs a summary. A named agent has both, and steps can share its session. New files should use named agents. This LRP marks the inline form deprecated. Files still load and mean the same; a warning is the only difference.

## Specification

An inline agent is an `agent` table that sets `provider`, `command` or both, and no `name`. It stands on a step, on a `looprail` step's override ([LRP-0015](#lrp-0015-looprail-steps)) and on `[operator].agent` ([LRP-0025](#lrp-0025-the-operator)).

Deprecated, in each of those places:

| Place            | Use instead                      |
| ---------------- | -------------------------------- |
| `agent.provider` | a row of the named agent's `llm` |
| `agent.command`  | a row of the named agent's `llm` |
| `agent.model`    | `model` on a row of that `llm`   |

`agent.name`, named agents, their llm rows and `[harnesses]` remain available.

The replacement is `agent = { name = "<name>" }` with an `[agents.<name>]` table, as [LRP-0016](#lrp-0016-agents) requires. The inline `provider`, `command` and `model` move onto one `llm` row.

No load rule changes. A file that sets an inline agent loads and runs as before: the same harness, the same session, the same `agent.<command[0]>` limit. The rules that reject a bad one reject it as before.

Each use of a deprecated field produces a non-blocking warning identifying the field, its replacement and the deprecation version. Warnings for child files identify the child.

## Examples

Deprecated in 0.9.0:

```toml
[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { provider = "claude", model = "opus" }
brief = "briefs/code.md"
```

Checking it warns that `agent.provider` and `agent.model` are deprecated since 0.9.0.

The same step, warning of nothing:

```toml
[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"
model = "opus"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief = "briefs/code.md"
```

An override and an operator move the same way, each pointing at a named agent of its own.

## Compatibility

Every file that loads today loads and means the same. A file with an inline agent gets a warning and nothing else. A file that uses named agents, or sets no agent, is unchanged. The warning applies to a file of any version this looprail loads.
