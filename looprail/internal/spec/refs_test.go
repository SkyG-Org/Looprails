package spec

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

const refsLooprail = `[metadata]
spec_version = "1.0.0"
name = "refs"
[inputs.static]
tag = { description = "The tag.", schema = { type = "string" } }
deep = { description = "Whether to go deep.", schema = { type = "boolean" }, default = false }
dir = { description = "Where to work.", schema = { type = "string" }, default = "." }

[[step.list]]
kind = "shell"
description = "Lists."
cwd = "{{ inputs.dir }}/src"
run = ["echo {{ inputs.tag }}"]
[step.list.outputs]
items = { description = "The items.", schema = { type = "array" } }
token = { description = "A token.", schema = { type = "string" } }

[[step.call]]
kind = "api"
description = "Calls."
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
when = "{{ inputs.deep && steps.list.status == 'passed' }}"
method = "POST"
url = "https://example.com/{{ inputs.tag }}"
headers = { Authorization = "Bearer {{ env.API_TOKEN }}" }
body = { token = "{{ steps.list.outputs.token }}", n = ["{{ each.name }}"] }

[[step.tool]]
kind = "mcp"
description = "Calls a tool."
needs = ["list"]
command = ["server", "--tag={{ inputs.tag }}", "{{ env.SERVER_KEY }}"]
tool = "look"
arguments = { what = "{{ steps.list.outputs.token }}", deep = { on = "{{ inputs.deep }}" } }

[[step.gate]]
kind = "shell-gate"
description = "Gates."
needs = ["list"]
run = ["test {{ steps.list.outputs.token }}"]
accept_exit = [0]

[[step.review]]
kind = "agent-gate"
description = "Reviews."
needs = ["gate"]
agent = { name = "claude" }
brief = "review.md"
accept = "pass"

[[step.judge]]
kind = "decision-model"
description = "Judges."
needs = ["review"]
decision-model = { name = "triage" }
state = "{{ steps.review.outputs.verdict }} for {{ inputs.tag }}"
[step.judge.questions.ok]
type = "yes-no"

[[decision-models.triage.llm]]
provider = "typesafe"
model = "jev-latest"

[[step.ask]]
kind = "human"
description = "Asks."
needs = ["judge"]
ask = "Ship {{ inputs.tag }}? {{ steps.judge.outputs.ok }}"

[[step.each]]
kind = "looprail"
description = "Runs each."
looprail = "child.toml"
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
[[step.each.override]]
match = { name = "x" }
agent = { name = "other" }

[agents.claude]
lifetime = "step"

[[agents.claude.llm]]
provider = "claude"

[agents.other]
lifetime = "step"

[[agents.other.llm]]
command = ["other-acp"]
`

const refsChild = `[metadata]
spec_version = "1.0.0"
name = "child"
[inputs.static]
name = { description = "The name.", schema = { type = "string" } }
[[step.a]]
kind = "agent"
description = "Works."
agent = { name = "claude" }
brief = "child.md"

[agents.claude]
lifetime = "step"

[[agents.claude.llm]]
provider = "claude"
`

func TestStepRefs(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"refs.toml":  refsLooprail,
		"child.toml": refsChild,
		"review.md":  "Review {{ steps.gate.accepted }} at {{ inputs.dir }}.\n",
		"child.md":   "Work on {{ inputs.name }}.\n",
	})
	f, err := loadWithRuns(t, dir, "refs.toml")
	if err != nil {
		t.Fatal(err)
	}
	for step, want := range map[string][]string{
		"list":   {"inputs.dir", "inputs.tag"},
		"call":   {"each.name", "env.API_TOKEN", "inputs.deep", "inputs.tag", "steps.list.outputs.items", "steps.list.outputs.token", "steps.list.status"},
		"tool":   {"env.SERVER_KEY", "inputs.deep", "inputs.tag", "steps.list.outputs.token"},
		"gate":   {"steps.list.outputs.token"},
		"review": {"inputs.dir", "steps.gate.accepted"},
		"judge":  {"inputs.tag", "steps.review.outputs.verdict"},
		"ask":    {"inputs.tag", "steps.judge.outputs.ok"},
		"each":   {"steps.list.outputs.items"},
	} {
		if got := refStrings(f.Step(step)); !slices.Equal(got, want) {
			t.Errorf("%s refs %v, want %v", step, got, want)
		}
	}
	if got := refStrings(f.Step("each").Child.Step("a")); !reflect.DeepEqual(got, []string{"inputs.name"}) {
		t.Errorf("the child's step refs %v, want [inputs.name]", got)
	}
}

func refStrings(s *Step) []string {
	var out []string
	for _, r := range s.Refs() {
		out = append(out, r.String())
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func TestStepFieldRefs(t *testing.T) {
	dir := writeFiles(t, map[string]string{
		"refs.toml":  refsLooprail,
		"child.toml": refsChild,
		"review.md":  "Review {{ steps.gate.accepted }}.\n",
		"child.md":   "Work.\n",
	})
	f, err := loadWithRuns(t, dir, "refs.toml")
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, fr := range f.Step("call").FieldRefs() {
		got = append(got, fr.Field+" "+fr.Ref.String())
	}
	want := []string{
		"for_each steps.list.outputs.items",
		"when inputs.deep",
		"when steps.list.status",
		"url inputs.tag",
		"headers.Authorization env.API_TOKEN",
		"body.n[0] each.name",
		"body.token steps.list.outputs.token",
	}
	if !slices.Equal(got, want) {
		t.Errorf("call's field refs:\n%v\nwant\n%v", got, want)
	}
}

// eachOrderTop is a file whose step plan lists items, each with an id and
// the ids it needs.
const eachOrderTop = `[metadata]
spec_version = "%s"
name = "order"

[[step.plan]]
kind = "shell"
description = "Plans the items."
run = ["true"]
[step.plan.outputs]
loose = { description = "Items of no declared shape.", schema = { type = "array" } }
names = { description = "Names.", schema = { type = "array", items = { type = "string" } } }
items = { description = "The items.", schema = { type = "array", items = { type = "object", required = ["id", "needs"], properties = { id = { type = "integer" }, needs = { type = "array", items = { type = "integer" } }, flag = { type = "boolean" }, after = { type = "array", items = { type = "string" } }, label = { type = "string" } } } } }
`

func TestEachKeyAndEachNeedsLoad(t *testing.T) {
	const (
		shellStep = "\n[[step.work]]\nkind = \"shell\"\ndescription = \"Works.\"\nneeds = [\"plan\"]\nrun = [\"true\"]\n"
		items     = "for_each = \"{{ steps.plan.outputs.items }}\"\n"
		pair      = "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each.needs }}\"\n"
	)
	for _, c := range []struct {
		name, version, step, err string
	}{
		{name: "shell", step: shellStep + items + pair},
		{name: "agent", step: "\n[[step.work]]\nkind = \"agent\"\ndescription = \"Works.\"\nneeds = [\"plan\"]\nagent = { name = \"coder\" }\nbrief_text = \"Do {{ each.id }}.\"\n" + items + pair +
			"\n[agents.coder]\nlifetime = \"step\"\n\n[[agents.coder.llm]]\nprovider = \"claude\"\n"},
		{name: "looprail", step: "\n[[step.work]]\nkind = \"looprail\"\ndescription = \"Works.\"\nneeds = [\"plan\"]\nlooprail = \"child.toml\"\n" + items + pair},
		{name: "an older spec", version: "1.3.0", step: shellStep + items + pair, err: "step.work.each_key: needs spec_version 1.3.1"},
		{name: "a key alone", step: shellStep + items + "each_key = \"{{ each.id }}\"\n", err: "step.work.each_key: is set without each_needs; set both or neither"},
		{name: "no for_each", step: shellStep + pair, err: "step.work.each_key: only a step with for_each may set it"},
		{name: "text around the key", step: shellStep + items + "each_key = \"item-{{ each.id }}\"\neach_needs = \"{{ each.needs }}\"\n", err: "step.work.each_key: must be one reference, {{ each }} or {{ each.<field> }}"},
		{name: "needs of the whole item", step: shellStep + items + "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each }}\"\n", err: "step.work.each_needs: must be one reference, {{ each.<field> }}"},
		{name: "a boolean key", step: shellStep + items + "each_key = \"{{ each.flag }}\"\neach_needs = \"{{ each.needs }}\"\n", err: "step.work.each_key: {{ each.flag }} is a boolean; a key is a string or an integer"},
		{name: "string needs of an integer key", step: shellStep + items + "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each.after }}\"\n", err: "step.work.each_needs: {{ each.after }} is a list of strings; the needs are a list of integers"},
		{name: "needs that are no list", step: shellStep + items + "each_key = \"{{ each.label }}\"\neach_needs = \"{{ each.label }}\"\n", err: "step.work.each_needs: {{ each.label }} is a string; the needs are a list of strings"},
		{name: "no such field", step: shellStep + items + "each_key = \"{{ each.name }}\"\neach_needs = \"{{ each.needs }}\"\n", err: `step.work.each_key: {{ each.name }}: the items have no field "name"`},
		{name: "items of no declared shape", step: shellStep + "for_each = \"{{ steps.plan.outputs.loose }}\"\n" + pair},
		{name: "a list of strings", step: shellStep + "for_each = \"{{ steps.plan.outputs.names }}\"\neach_key = \"{{ each }}\"\neach_needs = \"{{ each.after }}\"\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			version := c.version
			if version == "" {
				version = Version
			}
			dir := t.TempDir()
			child := "[metadata]\nspec_version = \"1.0.0\"\nname = \"child\"\n\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs.\"\nrun = [\"true\"]\n"
			if err := os.WriteFile(filepath.Join(dir, "child.toml"), []byte(child), 0o644); err != nil {
				t.Fatal(err)
			}
			f, err := Parse([]byte(fmt.Sprintf(eachOrderTop, version)+c.step), Source{Path: filepath.Join(dir, "x.toml"), Dir: dir})
			if err == nil {
				err = f.LoadRuns(dir)
			}
			switch {
			case c.err == "" && err != nil:
				t.Fatalf("it failed to load: %v", err)
			case c.err != "" && (err == nil || !strings.Contains(err.Error(), c.err)):
				t.Fatalf("it loaded with %v, want %q", err, c.err)
			case c.err == "" && !f.Step("work").OrdersItems():
				t.Errorf("the step does not order its items")
			}
		})
	}
}
