---
lrp: 23
title: Limits
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.1.0
supersedes:
migration:
---

## Motivation

Steps that are ready run at the same time, and a for_each step can start dozens of agents at once. A harness's rate limits, a machine's cores or a provider's quota need a cap per sort of step that the file can set.

Idle sessions must leave slots available for other steps.

## Specification

- `[limits]` holds `shell`, a limit for shell and shell-gate steps; `agent.<command>`, a limit per harness, keyed by `agent.command[0]` exactly as written; and `decision-model.<provider>`, a limit per decision model provider, which must be `jev`.
- A limit has one field, `max_parallel`, at least 1: how many such steps, or for_each items, of this run run at once. A key nobody sets has no cap. Human and looprail steps take no slot.
- A step that names an agent counts against the harness of its agent's pinned `llm` row, or of its first row; a row over HTTP has no key. It takes its slot when it starts and gives it back when it settles, as a step with an inline harness does.
- A named agent's session stays live between steps for as long as its `lifetime` says, but holds no slot while idle. A step that resumes a live session waits for a free slot like any other step, then gets the same session, with its conversation. One step at a time uses a session, and a step waiting for a session another step uses holds no slot while it waits.
- With looprail steps, a key this file sets wins, a key it leaves unset takes the largest value any looprail it runs sets, and a limit given for the run when it starts wins over both. There is one pool of slots per key for the whole run.

The full text is [Limits](#limits) and [Rules for limits](#rules-for-limits).

## Examples

```toml
[limits.shell]
max_parallel = 4

[limits.agent.claude-agent-acp]
max_parallel = 2
```

```toml
[agents.coder]
lifetime = "item"

[[agents.coder.llm]]
provider = "claude"

[agents.reviewer]
lifetime = "step"

[[agents.reviewer.llm]]
provider = "claude"

[limits.agent.claude-agent-acp]
max_parallel = 4
```

## Compatibility

This LRP records a part of the format as it stood in 0.1.0, the first version of the spec, and changes no file.

Existing files still load. Idle sessions no longer count toward `max_parallel`.
