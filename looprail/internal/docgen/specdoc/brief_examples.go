package specdoc

const (
	exTop130 = "\n[metadata]\nspec_version = \"1.3.0\"\nname = \"x\"\n"
	exAgentA = "\n[[step.a]]\nkind = \"agent\"\ndescription = \"Runs a.\"\nagent = {\n  name = \"coder\"\n}\n"
)

// briefExamples show the two ways a step gives its brief (LRP-0050), and
// the rules of brief_text.
var briefExamples = []example{
	{
		Name: "brief-text", Section: "briefs",
		Title: "A step with its brief inline, over several lines.",
		TOML: `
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
`,
	},
	{
		Name: "brief-text-json", Section: "briefs", JSON: true,
		Title: "The same step in JSON, its lines joined with `\\n`.",
		TOML: `
{
  "metadata": { "name": "Fix", "description": "Fixes one issue.", "spec_version": "1.3.0" },
  "inputs": {
    "static": {
      "issue": { "description": "The issue to fix.", "schema": { "type": "integer", "minimum": 1 } }
    }
  },
  "agents": { "coder": { "lifetime": "step", "llm": [{ "provider": "claude" }] } },
  "step": {
    "code": {
      "kind": "agent",
      "description": "An agent fixes the issue.",
      "agent": { "name": "coder" },
      "brief_text": "Fix issue {{ inputs.issue }}.\nKeep the change small, and say what you changed.\n"
    }
  }
}
`,
	},
	{
		Name: "brief-both-ways", Section: "briefs",
		Title: "One file may hold both ways, each on its own step.",
		TOML: `
[metadata]
name = "Fix"
description = "Fixes one issue and reviews it."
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
brief = "briefs/code.md"

[[step.review]]
kind = "agent-gate"
description = "An agent reviews the change."
needs = ["code"]
agent = { name = "coder" }
brief_text = "Review the change for issue {{ inputs.issue }}. Answer accept only when it fixes the issue."
accept = "accept"
`,
		Files: map[string]string{"briefs/code.md": "Fix issue {{ inputs.issue }}.\n"},
	},
	{
		Name: "brief-and-brief-text", Section: "briefs", Rule: "brief-source",
		Title: "A step sets `brief` or `brief_text`, not both.",
		TOML: `
[metadata]
name = "Fix"
spec_version = "1.3.0"

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"

[[step.code]]
kind = "agent"
description = "An agent fixes the issue."
agent = { name = "coder" }
brief = "briefs/code.md"
brief_text = "Fix the issue."
`,
		Files:         map[string]string{"briefs/code.md": "Fix the issue.\n"},
		Err:           "step.code.brief_text: an agent step sets brief or brief_text, not both",
		SchemaRejects: true,
	},
	{Name: "brief-source-neither", Rule: "brief-source", TOML: exTop130 + exAgentA + exCoder, Err: "step.a.brief: an agent step needs brief, the path of a file that holds its brief, or brief_text, the brief's text", SchemaRejects: true},
	{Name: "brief-source-empty", Rule: "brief-source", TOML: exTop130 + exAgentA + "brief = \"\"\n" + exCoder, Err: "step.a.brief: is empty; give the path of a file that holds the brief, or set brief_text", SchemaRejects: true},
	{Name: "brief-source-blank", Rule: "brief-source", TOML: exTop130 + exAgentA + "brief_text = \"  \"\n" + exCoder, Err: "step.a.brief_text: is blank", SchemaRejects: true},
	{Name: "brief-text-reference", Rule: "no-such-input", TOML: exTop130 + exAgentA + "brief_text = \"Fix {{ inputs.issue }}.\"\n" + exCoder, Err: `step.a.brief_text: {{ inputs.issue }}: no input is named "issue"`},
	{Name: "brief-text-shell", Rule: "kind-has-no", TOML: exTop130 + exShell + "brief_text = \"Fix it.\"\n", Err: "step.a.brief_text: a shell step has no brief_text", SchemaRejects: true},
}
