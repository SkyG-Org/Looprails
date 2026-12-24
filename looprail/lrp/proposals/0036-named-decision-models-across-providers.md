---
lrp: 36
title: Named decision models across providers
author: Ariel Sosnovsky
status: implemented
type: breaking
since: 1.1.0
supersedes:
migration: 1.1.0
---

## Motivation

A decision model needs a provider and model for each row so a step can try another provider without changing its questions.

## Specification

### An llm row

`[[decision-models.<name>.llm]]` has three fields:

| Field | Type | Required | Holds |
| ----- | ---- | -------- | ----- |
| `provider` | string | yes | A preset, `typesafe`, `commandcode`, `opencode`, `openrouter`, `openai` or `google`, or the name of a `[decision-providers.<name>]` of the same file. |
| `model` | string | yes | The model, as the provider names it. It has no default. |
| `endpoint` | string | no | An `http` or `https` URL that the row's requests go to, in place of its provider's. The provider's key and wire format still apply. |

A row with no `model`, or an empty one, fails to load. So does a row whose `provider` is neither a preset nor a `[decision-providers.<name>]` of the file, and a row whose `endpoint` is not an `http` or `https` URL with a host. `jev` is no longer a provider. A row that names it fails, and the message says it is now `typesafe`.

### A provider of the file

`[decision-providers.<name>]` adds a provider beside the presets:

| Field | Type | Required | Holds |
| ----- | ---- | -------- | ----- |
| `format` | string | yes | The wire format it speaks: `system-one`, `openai-decisions` or `gemini-decisions`. |
| `endpoint` | string | yes | The `http` or `https` URL a request is sent to. |
| `auth_env` | string | no | The environment variable that holds its key, sent as `Authorization: Bearer <key>`. When it is unset, no key is sent. |

- The name must not be empty, hold `"`, `{` or `}`, or be the name of a preset.
- `format` must be one of the three formats, and `endpoint` an `http` or `https` URL with a host.
- `auth_env` must be a variable's name: letters, digits and `_`, not starting with a digit.
- An llm row of the file must name it.

A row of a decision model names a provider of its own file. A looprail that runs another and defines the same decision model must give it the same rows, the providers they name included.

### The presets

| Preset | Key variable |
| --- | --- |
| `typesafe` | `TYPESAFE_API_KEY` |
| `commandcode` | `COMMAND_CODE_API_KEY` |
| `opencode` | `OPENCODE_API_KEY` |
| `openrouter` | `OPENROUTER_API_KEY` |
| `openai` | `OPENAI_API_KEY` |
| `google` | `GEMINI_API_KEY` |

Each row uses the named environment variable when tried. Model names are passed unchanged. Rendered `state` is JSON for objects and arrays and text otherwise. Each question includes its `instructions`.

A step's outputs keep the shapes [LRP-0011](#lrp-0011-decision-model-steps) gives them, whichever provider answers. A `choice`'s `<question>_probabilities` list its criteria by value, sorted by name, and a `score`'s list its levels, lowest first. When a provider's answer gives no probabilities for a question that sets `probabilities = true`, that answer does not fit.

### Failover

A step tries the rows of its decision model in order, and moves to the next row when the provider is the problem:

- it cannot be reached;
- it is overloaded, which it may retry a few times before moving on;
- its key is rejected, or the key's variable is not set;
- it does not offer the model;
- its answer does not fit the questions.

The step fails without trying the next row when the provider rejects the request or the model refuses to answer. It also fails when every row has failed. Its error names each row it tried and why that row failed. A key never appears in a step's log, error or outputs.

### Limits

`[limits.decision-model.<provider>]` takes a preset or a `[decision-providers.<name>]` of the file. A call counts against the limit of the provider of the row that makes it. The step takes the slot when it tries the row and gives it back when the call ends, so a step that falls over takes the second row's slot only after the first row's is free.

### Caps checked at load

A provider takes so many questions at once, and so many criteria for a choice. A step's questions are checked at load against the caps of the provider of every row of its decision model, since any row may answer:

| Provider | Questions | Criteria of a choice |
| -------- | --------- | -------------------- |
| `typesafe` | no cap | 255 |
| `commandcode` | 100 | no cap |
| `openai` | 400 | no cap |

A provider of the file has no cap. Every score already needs 2 to 10 `levels`, which each provider takes.

## Examples

```toml
[metadata]
spec_version = "1.1.0"
name = "triage"
description = "Triages a support message."

[inputs.static]
message = { description = "The message.", schema = { type = "string" } }

[[decision-models.triage.llm]]
provider = "typesafe"
model = "jev-1.14.0"

[[decision-models.triage.llm]]
provider = "openrouter"
model = "google/gemini-decision-1"
endpoint = "https://openrouter.ai/api/alpha/decisions"

[[decision-models.triage.llm]]
provider = "openai"
model = "gpt-6-luna"

[[decision-models.triage.llm]]
provider = "local"
model = "jev-latest"

[decision-providers.local]
format = "system-one"
endpoint = "http://localhost:8080/v1/systemone"
auth_env = "LOCAL_KEY"

[limits.decision-model.openrouter]
max_parallel = 20

[[step.triage]]
kind = "decision-model"
description = "Triages the message."
decision-model = { name = "triage" }
state = "{{ inputs.message }}"

[step.triage.questions.is_urgent]
type = "yes-no"
instructions = "Does the message need an answer today?"

[step.triage.questions.dept]
type = "choice"
instructions = "Which team should answer it?"
criteria = { billing = "charges and payments", shipping = "delivery" }
probabilities = true

[step.triage.questions.anger]
type = "score"
instructions = "How angry is the writer?"
levels = ["Calm", "Frustrated", "Very angry"]
```

Given `TYPESAFE_API_KEY`, the step asks TypeSafe first. When TypeSafe cannot be reached, or the key is not set, it asks OpenRouter's alpha route, then OpenAI, then the local server. Whichever row answers, the step sets `is_urgent`, `dept`, `dept_confidence`, `dept_probabilities`, `anger` and `anger_confidence`.

A file at 1.0.0, before:

```toml
[[decision-models.judge.llm]]
provider = "jev"

[limits.decision-model.jev]
max_parallel = 4
```

After, at 1.1.0:

```toml
[[decision-models.judge.llm]]
provider = "typesafe"
model = "jev-latest"

[limits.decision-model.typesafe]
max_parallel = 4
```

The JSON form differs only in syntax.

## Compatibility

A breaking change shipped in 1.1.0, an exception to the MAJOR rule in [LRP-0033](#lrp-0033-version-bump-by-type). Rows naming `jev` or missing `model`, and limits keyed by `jev`, now fail to load. Limits count calls against the row used. Other files are unaffected.

## Migration

Rename `jev` to `typesafe`, in each llm row and in `[limits.decision-model]`. Give each row that names no `model` `jev-latest`. Set `spec_version` to 1.1.0. The full steps are in the [migration guide to 1.1.0](#migrating-to-110).
