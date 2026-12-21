---
lrp: 25
title: The operator
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.3.0
supersedes:
migration:
---

## Motivation

A run can use an operator to explain failures and propose fixes for a person to approve.

## Specification

### The `[operator]` table

A file opts in with a top-level `[operator]` table. A file without it has no operator.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `enabled` | bool | | Off turns the operator off for this file. On when the table is present and the field is left out. |
| `agent` | agent | yes | Harness and model, in the shape of a step's `agent`: an inline agent or `{ name = "<name>" }` for a named agent. |
| `brief` | string | | A brief file next to the looprail. Its text is added to the default brief that ships with looprail; it does not replace it. |
| `stuck_after` | duration | | How long a running step may go without activity before the operator checks on it. `30m` when unset. |
| `budget` | budget | | Caps on one turn of the operator, in the fields below. |

#### Operator budget fields

Written as `[operator.budget]`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `max_turn_seconds` | int | | Wall time for one investigation, answer or reflection. 300 when unset. |
| `max_tokens_per_investigation` | int | | Tokens one investigation may spend. 200000 when unset. |

### How the operator runs

- The operator works in the run's folder and environment, outside the step order. It can write only to its own area.
- Its turns take slots of its own limit key, `operator`. They take none of the agent slots the steps share, and its tokens are not added to the run's totals or limits.
- The operator investigates each failure once. If its first fix fails, it may revisit the original failure and propose one more fix. Each turn ends when its budget runs out.
- It starts when the run starts and stops when the run ends, or after a reflection. The run never waits for it: a note lands when it is ready, and an investigation runs while the failure question is open, so other steps keep going.
- Several failures at once are investigated newest first, with one response when the causes match.
- If the operator fails, the failure question remains open. A failed fix never opens a separate investigation.
- The top-level `[operator]` covers all children. Child declarations are validated but ignored, even when the parent declares no operator.
- Secrets are handled as for every step: `{{ env.<NAME> }}` values are hidden from everything the run records, so from everything the operator reads and writes.

### What it does on each event

| Event | What the operator does |
| --- | --- |
| run started | Writes a start note. |
| step ended | Summarizes the result and lists issues. |
| failure question posted | Explains the likely cause, recommends an answer and may propose a fix. |
| step outcome `limited` | Writes a note that says whether a usage limit or a 4xx or 5xx API error stopped the step. For a limit, it gives the reset time and recommends resume once it has passed. For an API error, it recommends resume once the provider recovers, or a fix to the request. |
| no activity for `stuck_after` | Checks the step and writes a note if it is stuck. It never cancels. |
| a person asks a question | Answers about the run. |
| run ended | Writes a final note. A reflection becomes available. |

### Fix steps

- A fix step is a `shell` step with its commands or an `agent` step with its brief, and a description. Proposing one adds the choice `fix` to the open question, and the question shows the full command or brief.
- Answering `fix` adds a step `fix-<n>` to this run only. The file is unchanged. Answering `fix` with text runs an edited version: the text replaces the command or brief, and the run records it as edited by a person.
- The fix step runs like any step: same working folder, same environment. If it passes, the failure question is asked again with `retry` recommended, and a person answers it; nothing retries on its own. If it fails, the person gets its log, and the operator may investigate the failure again, as [LRP-0037](#lrp-0037-operator-reach-commands-and-a-second-fix-step) says.

### Reflection and questions

- After a run, a person can request a reflection with suggested changes to the file and briefs. Only a reflection can propose making a fix permanent. Changes apply to a new run.
- A person can put a question to the operator of a running or ended run, and gets its answer.

For read access and command approval, see [LRP-0037](#lrp-0037-operator-reach-commands-and-a-second-fix-step).

## Examples

The spec's `change` example with an operator. The steps do not change.

```toml
[metadata]
spec_version = "0.3.0"
name = "change"
description = "One change, coded, reviewed and fixed."

[inputs.static]
issue = { type = "int", description = "The issue.", min = 1 }

[operator]
agent = { command = ["claude-agent-acp"], model = "sonnet" }
brief = "briefs/operator.md"
stuck_after = "30m"

[operator.budget]
max_turn_seconds = 300
max_tokens_per_investigation = 200000

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { command = ["claude-agent-acp"], model = "opus" }
brief = "briefs/code.md"

[[step.test]]
kind = "shell-gate"
description = "Passes when the tests pass."
needs = ["code"]
run = ["make test"]
accept_exit = [0]
on_fail = "code"
max_loops = 2
```

When `test` fails twice and the run asks a person, the operator reads the test log, finds a fixture that was never copied, and attaches to the question: what happened, the likely cause, `retry` as the recommended answer, and a fix step `cp testdata/fixture.json .tmp/` as the choice `fix`. The person answers `fix`, then `retry`.

`briefs/operator.md`, added to the default brief:

```markdown
This repo's tests need the fixtures in testdata/. A test that cannot find one
is a setup problem, not a code problem.
```

## Compatibility

Adds a top-level table and changes the meaning of no 0.2.0 file. A file without `[operator]` runs exactly as before. A file with it fails to load on a looprail older than the version that implements this LRP, naming the field, as any newer field does.
