---
lrp: 35
title: Deprecate the non-ACP providers
author: Ariel Sosnovsky
status: superseded
type: change
since: 0.10.0
supersedes:
migration:
---

## Motivation

Authors need a migration path from direct providers to harnesses.

## Specification

### What is deprecated

A provider is a non-ACP provider when an llm row sets it and sets no `command` ([LRP-0016](#lrp-0016-agents)). Deprecated, in `[[agents.<name>.llm]]` and anywhere else `provider` sets one of these names:

| Deprecated                         | Use instead                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| `provider = "ollama"`              | an ACP harness: `pi` or `goose`, or a `[harnesses.<name>]` table                 |
| `provider = "openai"`              | the same                                                                         |
| `provider = "openrouter"`          | the same                                                                         |
| `provider = "openai-compatible"`   | the same                                                                         |
| `provider = "commandcode"`         | the same                                                                         |
| `provider = "goinfer"`             | the same                                                                         |
| `endpoint`                         | nothing: an ACP harness takes none, and its own configuration says where it calls |
| `auth_env`                         | nothing: an ACP harness reads its key where its own configuration says           |
| `model` as the path to a `.gguf` file | `model` as the ACP harness names it                                           |

`model` remains available on harness rows.

An llm row that sets `command` runs that harness, and its `provider` is only a label ([LRP-0016](#lrp-0016-agents)). Such a row is not deprecated by this LRP, whatever the label says.

### The warning

No load rule changes. A file that sets a deprecated provider or field loads and runs as before: the same backend, the same replies, the same limits. The rules that reject a bad one reject it as before.

From 0.10.0, each deprecated provider or field produces a non-blocking warning identifying its location and replacement.

## Examples

Deprecated in 0.10.0, a named agent on `ollama`:

```toml
[agents.local]
lifetime = "step"

[[agents.local.llm]]
provider = "ollama"
model = "gemma4"
endpoint = "http://127.0.0.1:11434/v1"

[[step.hello]]
kind = "agent"
description = "Says hello."
agent = { name = "local" }
brief = "briefs/hello.md"
```

The same agent on `pi`, warning of nothing:

```toml
[agents.local]
lifetime = "step"

[[agents.local.llm]]
provider = "pi"
model = "ollama/gemma4"

[[step.hello]]
kind = "agent"
description = "Says hello."
agent = { name = "local" }
brief = "briefs/hello.md"
```

Or on `goose`, with `provider = "goose"` and the model name goose offers. Or on a harness of the file's own:

```toml
[harnesses.amp]
command = ["amp-acp"]

[agents.local]
lifetime = "step"

[[agents.local.llm]]
provider = "amp"
```

A `.gguf` row moves the same way. This one warns of its provider and of its `model`:

```toml
[[agents.local.llm]]
provider = "goinfer"
model = "models/qwen3-0.6b-q8_0.gguf"
```

## Compatibility

Existing files still load and retain their meaning. A file with a deprecated provider gets a warning and nothing else. A file that uses only ACP harnesses, `[harnesses]` or `command`, or that sets no agent, is unchanged, as is a file that uses an `api` step or a decision model. The warning applies to a file of any version this looprail loads.
