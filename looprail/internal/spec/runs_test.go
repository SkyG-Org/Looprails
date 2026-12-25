package spec

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func writeFiles(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func loadWithRuns(t *testing.T, dir, name string) (*File, error) {
	t.Helper()
	f, err := Load(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	return f, f.LoadRuns(dir)
}

const shellStep = "\n[[step.s]]\nkind = \"shell\"\ndescription = \"Runs s.\"\nrun = [\"true\"]\n"

func TestLimitsResolvePerKeyAcrossRuns(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"parent.toml": `[metadata]
spec_version = "1.0.0"
name = "p"
[limits.agent.claude-agent-acp]
max_parallel = 2

[[step.one]]
kind = "looprail"
description = "Runs one."
looprail = "a.toml"

[[step.two]]
kind = "looprail"
description = "Runs two."
looprail = "b.toml"
`,
		"a.toml": `[metadata]
spec_version = "1.0.0"
name = "a"
[limits.agent.claude-agent-acp]
max_parallel = 5
[limits.shell]
max_parallel = 2
` + shellStep,
		"b.toml": `[metadata]
spec_version = "1.0.0"
name = "b"
[limits.shell]
max_parallel = 4
[[step.run]]
kind = "looprail"
description = "Runs run."
looprail = "c.toml"
` + shellStep,
		"c.toml": `[metadata]
spec_version = "1.0.0"
name = "c"
[limits.decision-model.typesafe]
max_parallel = 3
[limits.shell]
max_parallel = 9
` + shellStep,
	})
	f, err := loadWithRuns(t, dir, "parent.toml")
	if err != nil {
		t.Fatal(err)
	}
	got := ResolveLimits(f.Limits, f.ChildLimits(), map[string]int{"agent.codex-acp": 1})
	want := map[string]int{"agent.claude-agent-acp": 2, "shell": 4, "decision-model.typesafe": 3, "agent.codex-acp": 1}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("limits %v, want %v", got, want)
	}
	if files := f.Files(); len(files) != 3 || files["c.toml"] == "" {
		t.Errorf("files %v", files)
	}
}

func TestLoadRunsErrors(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"loop.toml":    "[metadata]\nspec_version = \"1.0.0\"\nname = \"loop\"\n[[step.run]]\nkind = \"looprail\"\ndescription = \"Runs run.\"\nlooprail = \"loop2.toml\"\n",
		"loop2.toml":   "[metadata]\nspec_version = \"1.0.0\"\nname = \"loop2\"\n[[step.run]]\nkind = \"looprail\"\ndescription = \"Runs run.\"\nlooprail = \"loop.toml\"\n",
		"noagent.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"n\"\n" + shellStep,
		"over.toml": `[metadata]
spec_version = "1.0.0"
name = "o"
[[step.run]]
kind = "looprail"
description = "Runs run."
looprail = "noagent.toml"
[[step.run.override]]
match = { label = "x" }
agent = { name = "fast" }
[agents.fast]
lifetime = "step"
[[agents.fast.llm]]
provider = "codex"
`,
		"missing.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"m\"\n[[step.run]]\nkind = \"looprail\"\ndescription = \"Runs run.\"\nlooprail = \"nowhere.toml\"\n",
	})
	for name, want := range map[string]string{
		"loop.toml":    "loop.toml runs itself",
		"over.toml":    "step.run.override: noagent.toml has no agent or agent-gate step",
		"missing.toml": "step.run.looprail: nowhere.toml is not valid",
	} {
		_, err := loadWithRuns(t, dir, name)
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v, want %q", name, err, want)
		}
	}
}

// An override matches the item as it is, whether or not the step sets
// input, which passes nothing by name.
func TestWithOverrides(t *testing.T) {
	for _, input := range []string{"", "input = {}\n"} {
		t.Run(strings.TrimSpace(input), func(t *testing.T) { testWithOverrides(t, input) })
	}
}

func testWithOverrides(t *testing.T, input string) {
	dir := writeFiles(t, map[string]string{
		"brief.md": "do it",
		"parent.toml": `[metadata]
spec_version = "1.3.3"
name = "p"
[[step.run]]
kind = "looprail"
description = "Runs run."
looprail = "child.toml"
` + input + `[[step.run.override]]
match = { label = "needs-evidence" }
agent = { name = "fast" }
[agents.fast]
lifetime = "step"
[[agents.fast.llm]]
provider = "codex"
model = "gpt-5.5"
`,
		"child.toml": `[metadata]
spec_version = "1.0.0"
name = "c"
[[step.code]]
kind = "agent"
description = "Runs code."
agent = { name = "coder" }
brief = "brief.md"
[agents.coder]
lifetime = "step"
[[agents.coder.llm]]
provider = "claude"
model = "claude-opus-5-5"
` + shellStep,
	})
	f, err := loadWithRuns(t, dir, "parent.toml")
	if err != nil {
		t.Fatal(err)
	}
	run := f.Steps[0]
	if got := run.WithOverrides(map[string]any{"label": "bug"}); got != run.Child {
		t.Error("an item no override matches got a changed looprail")
	}
	got := run.WithOverrides(map[string]any{"label": "needs-evidence"})
	code := got.Step("code")
	if code.Agent.Name != "fast" {
		t.Errorf("code agent %+v", code.Agent)
	}
	if run.Child.Step("code").Agent.Name != "coder" {
		t.Error("the override changed the loaded looprail")
	}
	if len(got.Steps) != len(run.Child.Steps) || got.Step("s") == nil {
		t.Error("the override changed the steps")
	}
}

func TestPassedInputs(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"parent.toml": `[metadata]
spec_version = "1.0.0"
name = "p"
[inputs.static]
tag = { description = "The tag.", schema = { type = "string" } }
other = { description = "Not the child's.", schema = { type = "string" } }
[inputs.derived]
branch = "release/{{ inputs.tag }}"
[[step.list]]
kind = "shell"
description = "Lists."
run = ["true"]
[step.list.outputs]
items = { description = "The items.", schema = { type = "array" } }

[[step.once]]
kind = "looprail"
description = "Runs once."
looprail = "child.toml"

[[step.each]]
kind = "looprail"
description = "Runs each."
looprail = "child.toml"
for_each = "{{ steps.list.outputs.items }}"
needs = ["list"]
`,
		"child.toml": `[metadata]
spec_version = "1.0.0"
name = "c"
[inputs.static]
tag = { description = "The tag.", schema = { type = "string" } }
branch = { description = "The branch.", schema = { type = "string" } }
missing = { description = "Has a default.", schema = { type = "string" }, default = "x" }
` + shellStep,
	})
	f, err := loadWithRuns(t, dir, "parent.toml")
	if err != nil {
		t.Fatal(err)
	}
	if got := f.Step("once").PassedInputs(f); !reflect.DeepEqual(got, []string{"tag", "branch"}) {
		t.Errorf("once passes %v, want [tag branch]", got)
	}
	if got := f.Step("each").PassedInputs(f); got != nil {
		t.Errorf("a for_each block passes %v, want none", got)
	}
	if got := f.Step("list").PassedInputs(f); got != nil {
		t.Errorf("a step passes %v, want none", got)
	}
}

// callChild is the looprail the explicit-input tests call: four inputs with
// defaults and one derived input.
const callChild = `[metadata]
spec_version = "1.0.0"
name = "child"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer", minimum = 0 }, default = 0 }
parent = { description = "The parent.", schema = { type = "integer" }, default = 0 }
create_issue = { description = "Files an issue.", schema = { type = "boolean" }, default = false }
base = { description = "The base.", schema = { type = "string" }, default = "main" }
[inputs.derived]
slug = "issue-{{ inputs.issue }}"
` + shellStep

// strictChild requires issue, which Batch also has.
const strictChild = `[metadata]
spec_version = "1.0.0"
name = "strict"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" } }
` + shellStep

// callParent is Batch in TOML, with one looprail step whose looprail, extra
// lines and input the test fills in.
func callParent(version, looprail, extra, input string) string {
	return fmt.Sprintf(`[metadata]
spec_version = %q
name = "Batch"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" }, default = 123 }
base = { description = "The base.", schema = { type = "string" }, default = "release" }
title = { description = "A title.", schema = { type = "string" }, default = "t" }
[[step.list]]
kind = "shell"
description = "Lists."
run = ["true"]
[step.list.outputs]
items = { description = "The items.", schema = { type = "array", items = { type = "object", properties = { number = { type = "integer" } } } } }

[[step.plan]]
kind = "looprail"
description = "Plans."
looprail = %q
needs = ["list"]
%sinput = %s
`, version, looprail, extra, input)
}

// callParentJSON is callParent in JSON: extra is the JSON members of the
// step before input, each followed by a comma.
func callParentJSON(version, looprail, extra, input string) string {
	return fmt.Sprintf(`{
  "metadata": {"spec_version": %q, "name": "Batch"},
  "inputs": {"static": {
    "issue": {"description": "The issue.", "schema": {"type": "integer"}, "default": 123},
    "base": {"description": "The base.", "schema": {"type": "string"}, "default": "release"},
    "title": {"description": "A title.", "schema": {"type": "string"}, "default": "t"}
  }},
  "step": {
    "list": {"kind": "shell", "description": "Lists.", "run": ["true"], "outputs": {"items": {"description": "The items.", "schema": {"type": "array", "items": {"type": "object", "properties": {"number": {"type": "integer"}}}}}}},
    "plan": {"kind": "looprail", "description": "Plans.", "looprail": %q, "needs": ["list"], %s"input": %s}
  }
}`, version, looprail, extra, input)
}

// loadCall loads parent, written in the folder with the children, and the
// looprails it runs, and returns the file or the first error.
func loadCall(t *testing.T, name, parent string) (*File, error) {
	t.Helper()
	dir := writeFiles(t, map[string]string{"child.toml": callChild, "strict.toml": strictChild})
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(parent), 0o644); err != nil {
		t.Fatal(err)
	}
	f, err := Load(path)
	if err != nil {
		return nil, err
	}
	return f, f.LoadRuns(dir)
}

type callForm struct {
	name   string
	parent func(version, looprail, extra, input string) string
	// input turns the TOML and JSON forms of an input into this form's.
	pick func(toml, json string) string
}

var callForms = []callForm{
	{"batch.toml", callParent, func(toml, _ string) string { return toml }},
	{"batch.json", callParentJSON, func(_, json string) string { return json }},
}

// An explicit input loads in TOML and in JSON, passes nothing by name, and
// keeps {} apart from an unset input.
func TestCallInputLoads(t *testing.T) {
	for _, form := range callForms {
		t.Run(form.name, func(t *testing.T) {
			for _, c := range []struct {
				toml, json string
				want       map[string]any
			}{
				{
					`{ issue = "{{ inputs.issue }}", parent = "{{ inputs.issue }}", create_issue = true }`,
					`{"issue": "{{ inputs.issue }}", "parent": "{{ inputs.issue }}", "create_issue": true}`,
					map[string]any{"issue": "{{ inputs.issue }}", "parent": "{{ inputs.issue }}", "create_issue": true},
				},
				{`{}`, `{}`, map[string]any{}},
			} {
				f, err := loadCall(t, form.name, form.parent("1.3.3", "child.toml", "", form.pick(c.toml, c.json)))
				if err != nil {
					t.Fatalf("%s: %v", c.toml, err)
				}
				s := f.Step("plan")
				if !s.HasCallInput() || !reflect.DeepEqual(s.CallArguments(), c.want) {
					t.Errorf("%s: the arguments are %#v, want %#v", c.toml, s.CallArguments(), c.want)
				}
				if got := s.PassedInputs(f); got != nil {
					t.Errorf("%s: a step with input passes %v by name, want none", c.toml, got)
				}
			}
		})
	}
}

// A for_each step's input may reference each, and a later step reads the
// step's outputs as a list.
func TestCallInputWithForEach(t *testing.T) {
	for _, form := range callForms {
		t.Run(form.name, func(t *testing.T) {
			extra := form.pick("for_each = \"{{ steps.list.outputs.items }}\"\n", `"for_each": "{{ steps.list.outputs.items }}", `)
			input := form.pick(`{ issue = "{{ each.number }}", base = "{{ inputs.base }}" }`, `{"issue": "{{ each.number }}", "base": "{{ inputs.base }}"}`)
			f, err := loadCall(t, form.name, form.parent("1.3.3", "child.toml", extra, input))
			if err != nil {
				t.Fatal(err)
			}
			var refs []string
			for _, r := range f.Step("plan").FieldRefs() {
				refs = append(refs, r.Field+" "+r.Ref.String())
			}
			want := []string{"for_each steps.list.outputs.items", "input.base inputs.base", "input.issue each.number"}
			if !reflect.DeepEqual(refs, want) {
				t.Errorf("the step's references are %v, want %v", refs, want)
			}
		})
	}
}

// The steps that run a looprail without input keep taking its inputs by
// name.
func TestCallInputUnsetPassesByName(t *testing.T) {
	f, err := loadCall(t, "batch.toml", strings.Replace(callParent("1.0.0", "child.toml", "", ""), "input = \n", "", 1))
	if err != nil {
		t.Fatal(err)
	}
	if s := f.Step("plan"); s.HasCallInput() || !reflect.DeepEqual(s.PassedInputs(f), []string{"issue", "base"}) {
		t.Errorf("a step without input passes %v, want [issue base]", s.PassedInputs(f))
	}
}

// What a looprail step's input may not hold fails at load, in TOML and in
// JSON, naming the step and the argument.
func TestCallInputErrors(t *testing.T) {
	cases := []struct {
		name, looprail, toml, json string
		extraTOML, extraJSON       string
		version                    string
		field, rule, msg           string
	}{
		{name: "unknown", toml: `{ nope = 1 }`, json: `{"nope": 1}`, field: "step.plan.input.nope", rule: "looprail-input", msg: `child.toml has no input "nope"; its static inputs are issue, parent, create_issue, base`},
		{name: "derived", toml: `{ slug = "x" }`, json: `{"slug": "x"}`, field: "step.plan.input.slug", rule: "looprail-input", msg: `"slug" is a derived input of child.toml`},
		{name: "string for integer", toml: `{ issue = "abc" }`, json: `{"issue": "abc"}`, field: "step.plan.input.issue", rule: "looprail-input-type", msg: `the input issue of child.toml cannot take "abc": "abc" is not a whole number`},
		{name: "below minimum", toml: `{ issue = -1 }`, json: `{"issue": -1}`, field: "step.plan.input.issue", rule: "looprail-input-type", msg: `the input issue of child.toml cannot take -1: -1 is below minimum 0`},
		{name: "reference of another type", toml: `{ issue = "{{ inputs.title }}" }`, json: `{"issue": "{{ inputs.title }}"}`, field: "step.plan.input.issue", rule: "looprail-input-type", msg: `{{ inputs.title }} is a string, but the input issue of child.toml takes a whole number`},
		{name: "text for integer", toml: `{ issue = "#{{ inputs.issue }}" }`, json: `{"issue": "#{{ inputs.issue }}"}`, field: "step.plan.input.issue", rule: "looprail-input-type", msg: "renders as a string"},
		{name: "list for boolean", toml: `{ create_issue = ["{{ inputs.base }}"] }`, json: `{"create_issue": ["{{ inputs.base }}"]}`, field: "step.plan.input.create_issue", rule: "looprail-input-type", msg: "holds an array"},
		{name: "required left out", looprail: "strict.toml", toml: `{}`, json: `{}`, field: "step.plan.input", rule: "looprail-input", msg: `leaves out "issue", which strict.toml requires`},
		{name: "not a table", toml: `5`, json: `5`, field: "step.plan.input", rule: "looprail-input", msg: "must be a table"},
		{name: "env", toml: `{ base = "{{ env.HOME }}" }`, json: `{"base": "{{ env.HOME }}"}`, field: "step.plan.input.base", rule: "looprail-input-ref", msg: "may not reference env"},
		{name: "each without for_each", toml: `{ issue = "{{ each.number }}" }`, json: `{"issue": "{{ each.number }}"}`, field: "step.plan.input.issue", rule: "looprail-input-ref", msg: "each is only valid"},
		{name: "unknown item field", toml: `{ issue = "{{ each.nope }}" }`, json: `{"issue": "{{ each.nope }}"}`, extraTOML: "for_each = \"{{ steps.list.outputs.items }}\"\n", extraJSON: `"for_each": "{{ steps.list.outputs.items }}", `, field: "step.plan.input.issue", rule: "looprail-input-ref", msg: "nope"},
		{name: "unneeded step", toml: `{ base = "{{ steps.plan.outputs.x }}" }`, json: `{"base": "{{ steps.plan.outputs.x }}"}`, field: "step.plan.input.base", rule: "looprail-input-ref", msg: "steps.plan.outputs.x"},
		{name: "older spec", version: "1.3.2", toml: `{}`, json: `{}`, field: "step.plan.input", rule: "spec-since", msg: "`input` on a looprail step needs spec_version 1.3.3"},
	}
	for _, form := range callForms {
		for _, c := range cases {
			t.Run(form.name+"/"+c.name, func(t *testing.T) {
				looprail, version := c.looprail, c.version
				if looprail == "" {
					looprail = "child.toml"
				}
				if version == "" {
					version = "1.3.3"
				}
				_, err := loadCall(t, form.name, form.parent(version, looprail, form.pick(c.extraTOML, c.extraJSON), form.pick(c.toml, c.json)))
				var errs Errors
				if !errors.As(err, &errs) {
					t.Fatalf("loads with %v, want %s at %s", err, c.rule, c.field)
				}
				for _, e := range errs {
					if e.Field == c.field && e.Rule == c.rule && strings.Contains(e.Msg, c.msg) {
						return
					}
				}
				t.Errorf("fails with %v, want %s at %s holding %q", errs, c.rule, c.field, c.msg)
			})
		}
	}
}

// callerOf is a caller at spec v whose looprail step w runs child with
// the step's extra fields, as TOML, or as JSON when json is set.
func callerOf(v, child, extra string, json bool) (string, string) {
	if json {
		return "caller.json", `{"metadata": {"spec_version": "` + v + `", "name": "caller"},
"inputs": {"static": {"go": {"description": "Whether to run it.", "schema": {"type": "boolean"}}, "who": {"description": "Who.", "schema": {"type": "string"}}}},
"step": {"w": {"kind": "looprail", "description": "Runs the child.", "looprail": "` + child + `"` + extra + `}}}`
	}
	return "caller.toml", "[metadata]\nspec_version = \"" + v + "\"\nname = \"caller\"\n" +
		"[inputs.static]\ngo = { description = \"Whether to run it.\", schema = { type = \"boolean\" } }\nwho = { description = \"Who.\", schema = { type = \"string\" } }\n" +
		"[[step.w]]\nkind = \"looprail\"\ndescription = \"Runs the child.\"\nlooprail = \"" + child + "\"\n" + extra
}

func TestALooprailStepMaySetWhen(t *testing.T) {
	good := "[metadata]\nspec_version = \"1.0.0\"\nname = \"child\"\n" + shellStep
	bad := "[metadata]\nspec_version = \"1.0.0\"\nname = \"child\"\n[[step.s]]\nkind = \"shell\"\ndescription = \"Runs s.\"\n"
	for _, c := range []struct {
		name, v, child, when string
		// field and msg are the error, or empty for a file that loads.
		field, msg string
	}{
		{"a condition", "1.3.2", "good.toml", "{{ inputs.go }}", "", ""},
		{"an older spec", "1.3.1", "good.toml", "{{ inputs.go }}", "step.w.when", "`when` on a looprail step needs spec_version 1.3.2; this file declares 1.3.1"},
		{"no true or false", "1.3.2", "good.toml", "{{ inputs.who }}", "step.w.when", "is not a true or false expression"},
		{"each without for_each", "1.3.2", "good.toml", "{{ each.go }}", "step.w.when", "each is only valid in a step with for_each"},
		{"a false condition over a missing child", "1.3.2", "nowhere.toml", "{{ false }}", "step.w.looprail", "nowhere.toml is not valid"},
		{"a false condition over a broken child", "1.3.2", "bad.toml", "{{ false }}", "step.w.looprail", "bad.toml is not valid"},
	} {
		for _, json := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, json %v", c.name, json), func(t *testing.T) {
				extra := "when = \"" + c.when + "\"\n"
				if json {
					extra = `, "when": "` + c.when + `"`
				}
				name, text := callerOf(c.v, c.child, extra, json)
				dir := writeFiles(t, map[string]string{"good.toml": good, "bad.toml": bad, name: text})
				f, err := Load(filepath.Join(dir, name))
				if err == nil {
					err = f.LoadRuns(dir)
				}
				if c.field == "" {
					if err != nil {
						t.Fatalf("it fails: %v", err)
					}
					if f.Steps[0].WhenExpr == nil {
						t.Error("the step's when was not parsed")
					}
					return
				}
				if err == nil || !strings.Contains(err.Error(), c.field+": ") || !strings.Contains(err.Error(), c.msg) {
					t.Errorf("got %v, want %s: %s", err, c.field, c.msg)
				}
			})
		}
	}
}

func TestALooprailStepStillMayNotSetTheOtherCommonFields(t *testing.T) {
	for _, c := range []struct{ field, toml, json string }{
		{"cwd", `cwd = "sub"`, `"cwd": "sub"`},
		{"failover", `failover = "human"`, `"failover": "human"`},
		{"on_fail", `on_fail = "w"`, `"on_fail": "w"`},
		{"max_loops", `max_loops = 2`, `"max_loops": 2`},
		{"max_retries", `max_retries = 2`, `"max_retries": 2`},
	} {
		for _, json := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, json %v", c.field, json), func(t *testing.T) {
				extra := "when = \"{{ inputs.go }}\"\n" + c.toml + "\n"
				if json {
					extra = `, "when": "{{ inputs.go }}", ` + c.json
				}
				name, text := callerOf("1.3.2", "good.toml", extra, json)
				dir := writeFiles(t, map[string]string{"good.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"child\"\n" + shellStep, name: text})
				_, err := Load(filepath.Join(dir, name))
				if want := "step.w." + c.field + ": a looprail step has no " + c.field; err == nil || !strings.Contains(err.Error(), want) {
					t.Errorf("got %v, want %q", err, want)
				}
			})
		}
	}
}
