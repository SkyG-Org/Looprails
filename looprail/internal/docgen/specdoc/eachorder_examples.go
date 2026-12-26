package specdoc

const (
	// exChange is a looprail of one shell step, which a looprail step runs.
	exChange = "[metadata]\nspec_version = \"1.0.0\"\nname = \"change\"\n\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"
	exTop131 = "\n[metadata]\nspec_version = \"1.3.1\"\nname = \"x\"\n"
	// exPlanned is a step plan whose output parts lists items, each with an
	// integer id, the ids it needs, and a name, and the head of a step b
	// that needs it.
	exPlanned = "\n[[step.plan]]\nkind = \"shell\"\ndescription = \"Runs plan.\"\nrun = [\"true\"]\n\n[step.plan.outputs]\nparts = {\n  description = \"The parts.\",\n  schema = {\n    type = \"array\",\n    items = {\n      type = \"object\",\n      required = [\"id\", \"needs\"],\n      properties = {\n        id = { type = \"integer\" },\n        needs = { type = \"array\", items = { type = \"integer\" } },\n        name = { type = \"string\" },\n        ready = { type = \"boolean\" }\n      }\n    }\n  }\n}\n" +
		"\n[[step.b]]\nkind = \"shell\"\ndescription = \"Runs b.\"\nneeds = [\"plan\"]\nrun = [\"true\"]\n"
	exPlannedEach = exTop131 + exPlanned + "for_each = \"{{ steps.plan.outputs.parts }}\"\n"
)

// eachOrderExamples show each_key and each_needs (LRP-0049), and break each
// of their rules.
var eachOrderExamples = []example{
	{
		Name: "each-needs", Section: "for_each",
		Title: "Each item names the items it needs with `each_key` and `each_needs`, and starts once they have passed.",
		TOML: `
[metadata]
spec_version = "1.3.1"
name = "parts"

[[step.plan]]
kind = "shell"
description = "Lists the parts, each with the parts it needs built first."
run = ["./list-parts > $LOOPRAIL_OUTPUTS"]

[step.plan.outputs]
parts = {
  description = "The parts, each with the parts it needs built first.",
  schema = {
    type = "array",
    items = {
      type = "object",
      required = ["part", "needs"],
      properties = {
        part = { type = "integer" },
        needs = { type = "array", items = { type = "integer" } }
      }
    }
  }
}

[[step.build]]
kind = "shell"
description = "Builds each part once the parts it needs have passed."
needs = ["plan"]
for_each = "{{ steps.plan.outputs.parts }}"
each_key = "{{ each.part }}"
each_needs = "{{ each.needs }}"
run = ["make part-{{ each.part }}"]
`,
	},
	{
		Name: "each-needs-any-names", Section: "for_each",
		Title: "The fields may have any names, and the key may be a string.",
		TOML: `
[metadata]
spec_version = "1.3.1"
name = "publish"

[[step.build]]
kind = "shell"
description = "Lists the packages it built, each with the packages it is built on."
run = ["./build-all > $LOOPRAIL_OUTPUTS"]

[step.build.outputs]
packages = {
  description = "The packages built.",
  schema = {
    type = "array",
    items = {
      type = "object",
      required = ["name", "after"],
      properties = {
        name = { type = "string" },
        after = { type = "array", items = { type = "string" } }
      }
    }
  }
}

[[step.publish]]
kind = "shell"
description = "Publishes each package once the packages it is built on are published."
needs = ["build"]
for_each = "{{ steps.build.outputs.packages }}"
each_key = "{{ each.name }}"
each_needs = "{{ each.after }}"
run = ["make publish-{{ each.name }}"]
`,
	},
	{Name: "each-key-pair", Rule: "each-key-pair", TOML: exPlannedEach + "each_key = \"{{ each.id }}\"\n", Err: "step.b.each_key: is set without each_needs; set both or neither"},
	{Name: "each-key-no-for-each", Rule: "each-key-no-for-each", TOML: exTop131 + exShell + "each_key = \"{{ each }}\"\n", Err: "step.a.each_key: only a step with for_each may set it"},
	{Name: "each-key-form", Rule: "each-key-form", TOML: exPlannedEach + "each_key = \"part-{{ each.id }}\"\neach_needs = \"{{ each.needs }}\"\n", Err: "step.b.each_key: must be one reference, {{ each }} or {{ each.<field> }}, with nothing around it"},
	{Name: "each-needs-form", Rule: "each-needs-form", TOML: exPlannedEach + "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each }}\"\n", Err: "step.b.each_needs: must be one reference, {{ each.<field> }}, with nothing around it"},
	{Name: "each-key-type", Rule: "each-key-type", TOML: exPlannedEach + "each_key = \"{{ each.ready }}\"\neach_needs = \"{{ each.needs }}\"\n", Err: "step.b.each_key: {{ each.ready }} is a boolean; a key is a string or an integer"},
	{Name: "each-needs-type", Rule: "each-needs-type", TOML: exPlannedEach + "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each.name }}\"\n", Err: "step.b.each_needs: {{ each.name }} is a string; the needs are a list of integers"},
}
