---
lrp: 16
title: Agents
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.1.0
supersedes:
migration:
---

## Motivation

Agent and agent-gate steps need to say which agent they prompt and with what. One step may want a fresh harness of its own; several may want to share one session, so the reviewer remembers the code it read, and fall back to another model when the first will not start or a live row hits a usage limit or another provider failure. The prompt itself is long text that belongs in a file of its own, checked like any template.

## Specification

- A step's `agent` selects a named agent with `name` or an inline harness with `provider`, `command` or both. `command` takes precedence. An inline harness starts fresh for each prompt. Optional `model` names a model offered by the harness.
- `[harnesses.<name>]` holds `command`, a non-empty argv, and adds a harness a provider may name, or replaces a built-in one in this file.
- `[agents.<name>]` is a named agent with two required fields: `lifetime`, `step`, `item` or `run`, how long its session lives; and `llm`, a non-empty list of `[[agents.<name>.llm]]` rows, the models it may run on, in order.
  - A row sets `provider`, `command` or both, and may set `model`, `endpoint`, `auth_env` and `config`.
  - A claude-agent-acp row's `model` may be a versioned id, `claude-<family>-<version>` or `<family>-<version>`, of the family `opus`, `sonnet` or `haiku`.
  - A provider is an ACP harness, or a backend looprail calls itself (`openrouter`, `openai`, `openai-compatible`, `ollama`, `goinfer` or `commandcode`).
  - A `commandcode` row cannot use `typesafe/jev` or `typesafe/jev-<version>`. These are decision models.
  - Use the first row that starts. On a usage limit, or another provider failure that [LRP-0039](#lrp-0039-provider-errors-switch-llm-rows) covers, the agent may continue with the next available row and the original brief plus the failure. All named agents skip rows with the exhausted `provider`, `model` and `command` combination for the rest of the run.
  - A row pinned for the run never switches. After the last row, failover applies as [LRP-0022](#lrp-0022-failure).
- A step that names an agent sets neither `provider`, `command`, `model` nor `lifetime`. Every named agent must be named by a step, here or in a looprail this one runs, and a looprail that defines the name again must define it the same.
- `brief` is the path of the step's prompt, relative to the looprail file. It is read at load, its references are checked, and its text, rendered as plain text, is the prompt.

The full text is [Agents](#agents), [Rules for named agents](#rules-for-named-agents) and [Rules for briefs](#rules-for-briefs).

## Examples

```toml
[agents.coder]
lifetime = "run"

[[agents.coder.llm]]
provider = "claude"
model = "claude-opus-5-5"
config = {
  effort = "high"
}

[[agents.coder.llm]]
provider = "codex"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = {
  name = "coder"
}
brief = "briefs/code.md"
```

## Compatibility

This LRP records a part of the format as it stood in 0.1.0, the first version of the spec, and changes no file.
