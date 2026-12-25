package specdoc

const (
	// exPlanWaves is the looprail the input examples call: issue, which it
	// requires, parent with a default, and the derived input slug.
	exPlanWaves = `[metadata]
spec_version = "1.0.0"
name = "plan-waves"

[inputs.static]
issue = { description = "The issue.", schema = { type = "integer", minimum = 1 } }
parent = { description = "The parent.", schema = { type = "integer" }, default = 0 }

[inputs.derived]
slug = "issue-{{ inputs.issue }}"

[[step.plan]]
kind = "shell"
description = "Plans."
run = ["echo {{ inputs.slug }} {{ inputs.parent }}"]
`
	// exCaller is the head of a caller with the inputs issue and title,
	// at the spec that brought input on a looprail step in.
	exCaller = "\n[metadata]\nspec_version = \"1.3.3\"\nname = \"batch\"\n\n[inputs.static]\nissue = { description = \"The issue.\", schema = { type = \"integer\" } }\ntitle = { description = \"The title.\", schema = { type = \"string\" } }\n" +
		"\n[[step.plan]]\nkind = \"looprail\"\ndescription = \"Plans the issue.\"\nlooprail = \"plan-waves.toml\"\n"
)

var exPlanFiles = map[string]string{"plan-waves.toml": exPlanWaves}

// callInputExamples show a looprail step's input (LRP-0051), and break each
// of its rules.
var callInputExamples = []example{
	{
		Name: "looprail-input", Section: "looprail-inputs",
		Title: "`input` passes plan-waves.toml issue 123, say, as both `issue` and `parent`. The caller's `base` is not passed: `input` passes nothing by name.",
		TOML: `
[metadata]
spec_version = "1.3.3"
name = "batch"

[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" } }
base = { description = "The branch.", schema = { type = "string" }, default = "release" }

[[step.plan]]
kind = "looprail"
description = "Plans the issue and files the work under it."
looprail = "plan-waves.toml"
input = {
  issue = "{{ inputs.issue }}",
  parent = "{{ inputs.issue }}"
}
`,
		Files: exPlanFiles,
	},
	{
		Name: "looprail-input-unknown", Rule: "looprail-input",
		Title: "A key of `input` names an input of the looprail it runs.",
		TOML:  exCaller + "input = { issue = \"{{ inputs.issue }}\", ticket = 7 }\n", Files: exPlanFiles,
		Err: `step.plan.input.ticket: plan-waves.toml has no input "ticket"; its static inputs are issue, parent`,
	},
	{
		Name: "looprail-input-required", Rule: "looprail-input",
		Title: "`input` passes nothing by name, so it lists every input with no default, even one the caller has of the same name.",
		TOML:  exCaller + "input = {}\n", Files: exPlanFiles,
		Err: `step.plan.input: leaves out "issue", which plan-waves.toml requires: it has no default, and an input passes nothing by name`,
	},
	{
		Name: "looprail-input-table", Rule: "looprail-input",
		Title:         "`input` is a table.",
		TOML:          exCaller + "input = \"{{ inputs.issue }}\"\n",
		Err:           `step.plan.input: must be a table of the looprail's input names to the values they take, such as { issue = "{{ inputs.issue }}" }`,
		SchemaRejects: true,
	},
	{
		Name: "looprail-input-env", Rule: "looprail-input-ref",
		Title: "`input` may not reference `env`.",
		TOML:  exCaller + "input = { issue = \"{{ inputs.issue }}\", base = \"{{ env.BRANCH }}\" }\n",
		Err:   "step.plan.input.base: {{ env.BRANCH }}: a looprail step's input may not reference env",
	},
	{
		Name: "looprail-input-each-outside", Rule: "looprail-input-ref",
		Title: "`input` references `each` only on a step with `for_each`.",
		TOML:  exCaller + "input = { issue = \"{{ each.number }}\" }\n",
		Err:   "step.plan.input.issue: {{ each.number }}: each is only valid in a step with for_each",
	},
	{
		Name: "looprail-input-literal", Rule: "looprail-input-type",
		Title: "A value with no reference passes the schema of the input it gives.",
		TOML:  exCaller + "input = { issue = 0 }\n", Files: exPlanFiles,
		Err: "step.plan.input.issue: the input issue of plan-waves.toml cannot take 0: 0 is below minimum 1",
	},
	{
		Name: "looprail-input-ref-type", Rule: "looprail-input-type",
		Title: "A reference alone keeps its type, which the input takes. A text that holds a reference is a string.",
		TOML:  exCaller + "input = { issue = \"{{ inputs.title }}\" }\n", Files: exPlanFiles,
		Err: "step.plan.input.issue: {{ inputs.title }} is a string, but the input issue of plan-waves.toml takes a whole number",
	},
}
