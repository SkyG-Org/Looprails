---
lrp: 50
title: Inline briefs
author: Ariel Sosnovsky
status: implemented
type: change
since: 1.3.0
supersedes:
migration:
---

## Motivation

An agent or agent-gate step reads its prompt from a brief file beside the looprail. A short prompt, of a line or a paragraph, then costs a second file: the author keeps two files in step, a reader opens both to see what one step does, and a looprail cannot be passed on as one file. A script step already takes its script inline or from a file. An agent step should take its brief the same two ways.

## Specification

### `brief_text`

An agent or agent-gate step may set `brief_text`, a string that holds the brief's text in the looprail file itself.

- The step sets exactly one of `brief` and `brief_text`. `brief` is no longer needed by itself: one of the two is.
- `brief_text` is a brief's text in every way but where it is written. It is a template ([LRP-0018](#lrp-0018-templates-and-references)): its references are checked when the file loads, under the rules a brief file's references follow, and its text, rendered as plain text, is the prompt.
- A step with `brief_text` runs as one with `brief` does: the same note on its outputs, the same asking again, the same failover and the same hand-over to another llm row.
- `brief_text` is part of the looprail file, so a change to it is a change to the file: a run whose file changed since it stopped is not resumed as it was. It reads no file, and adds no brief to the ones a resume compares.
- No other kind may set `brief_text`.
- `[operator]` is unchanged: its `brief` stays a path.

### Load rules

The file fails to load in these cases.

- An agent or agent-gate step sets neither `brief` nor `brief_text`.
- An agent or agent-gate step sets both.
- `brief_text` is blank.
- `brief_text` holds a reference that a brief file could not hold. The error names `step.<name>.brief_text`.
- A step of another kind sets `brief_text`.

## Examples

A step with its brief inline:

```toml
[metadata]
name = "Fix"
description = "Fixes one issue."
spec_version = "1.3.0"

[inputs.static]
issue = {
  description = "The issue to fix.",
  schema = { type = "integer", minimum = 1 }
}

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief_text = """
Fix issue {{ inputs.issue }}.
Keep the change small, and say what you changed.
"""

[step.code.outputs]
summary = {
  description = "What the agent changed.",
  schema = { type = "string", minLength = 1 }
}
```

The same step in JSON:

```json
{
  "kind": "agent",
  "description": "An agent fixes the issue.",
  "agent": { "name": "coder" },
  "brief_text": "Fix issue {{ inputs.issue }}.\nKeep the change small, and say what you changed.\n"
}
```

One file may hold both ways, each on its own step:

```toml
[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief = "briefs/code.md"

[[step.review]]
kind = "agent-gate"
description = "An agent reviews the change."
needs = ["code"]
agent = { name = "coder" }
brief_text = "Review the change for issue {{ inputs.issue }}. Answer accept only when it fixes the issue."
accept = "accept"
```

A step that fails to load, since it sets both:

```toml
[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief = "briefs/code.md"
brief_text = "Fix the issue."
```

## Compatibility

Every file that loaded still loads and means the same: a step with `brief` is unchanged. A file that sets `brief_text` fails to load on a looprail older than the version that implements this LRP, naming the field, as any newer field does. An agent step with no `brief` failed to load before and still does, unless it sets `brief_text`.
