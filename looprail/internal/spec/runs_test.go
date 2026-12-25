package spec

import (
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

func TestWithOverrides(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"brief.md": "do it",
		"parent.toml": `[metadata]
spec_version = "1.0.0"
name = "p"
[[step.run]]
kind = "looprail"
description = "Runs run."
looprail = "child.toml"
[[step.run.override]]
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
