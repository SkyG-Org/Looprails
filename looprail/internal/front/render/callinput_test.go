package render

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// callChild is the looprail Batch calls: four inputs with defaults, which
// its step probe reads.
const callChild = `[metadata]
spec_version = "1.0.0"
name = "child"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" }, default = 0 }
parent = { description = "The parent.", schema = { type = "integer" }, default = 0 }
create_issue = { description = "Files an issue.", schema = { type = "boolean" }, default = false }
base = { description = "The base.", schema = { type = "string" }, default = "main" }
[[step.probe]]
kind = "shell"
description = "Reads its inputs."
run = ["echo {{ inputs.issue }} {{ inputs.parent }} {{ inputs.create_issue }} {{ inputs.base }}"]
`

const callBatch = `[metadata]
spec_version = "1.3.2"
name = "Batch"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" }, default = 123 }
base = { description = "The base.", schema = { type = "string" }, default = "release" }
[[step.list]]
kind = "shell"
description = "Lists."
run = ["true"]
[step.list.outputs]
items = { description = "The items.", schema = { type = "array", items = { type = "object", properties = { number = { type = "integer" } } } } }
[[step.plan]]
kind = "looprail"
description = "Plans."
looprail = "child.toml"
needs = ["list"]
`

const defaultSource = "Nothing passes it, so it takes its default."

// callUnit builds the unit of Batch with the lines added to its step plan,
// and returns it with plan's card and the card of the child's step probe.
func callUnit(t *testing.T, lines string) (*unit, *card, *card) {
	t.Helper()
	dir := t.TempDir()
	for name, text := range map[string]string{"batch.toml": callBatch + lines, "child.toml": callChild} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	f, err := spec.Load(filepath.Join(dir, "batch.toml"))
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	u := newBuilder(dir).looprail(f, "", "", []link{{ID: "top", Name: "Batch"}})
	var plan, probe *card
	for _, c := range u.cards {
		switch c.Name {
		case "plan":
			plan = c
		case "probe":
			probe = c
		}
	}
	if plan == nil || probe == nil || plan.Run == nil {
		t.Fatal("the unit has no card plan running the child, or no card probe")
	}
	return u, plan, probe
}

type source struct {
	text    string
	linked  bool
	written bool
}

// The child input card says where each input comes from: by name without
// input, the value input writes for it, linked to the caller's input it
// references alone, or its default; and only the caller's inputs a value
// references reach the steps that read the child's input.
func TestTheChildInputCardShowsTheExplicitInput(t *testing.T) {
	for _, c := range []struct {
		name, lines string
		want        map[string]source
		// reads are the keys of Batch's inputs that plan and probe read.
		reads []string
	}{
		{
			name: "unset",
			want: map[string]source{
				"issue": {"the input issue of Batch", true, false}, "parent": {defaultSource, false, false},
				"create_issue": {defaultSource, false, false}, "base": {"the input base of Batch", true, false},
			},
			reads: []string{"w1.base", "w1.issue"},
		},
		{
			name:  "mapped",
			lines: "input = { issue = \"{{ inputs.issue }}\", parent = \"{{ inputs.issue }}\", create_issue = true }\n",
			want: map[string]source{
				"issue": {"{{ inputs.issue }}", true, true}, "parent": {"{{ inputs.issue }}", true, true},
				"create_issue": {"true", false, true}, "base": {defaultSource, false, false},
			},
			reads: []string{"w1.issue"},
		},
		{
			name:  "empty",
			lines: "input = {}\n",
			want: map[string]source{
				"issue": {defaultSource, false, false}, "parent": {defaultSource, false, false},
				"create_issue": {defaultSource, false, false}, "base": {defaultSource, false, false},
			},
		},
		{
			name:  "each",
			lines: "for_each = \"{{ steps.list.outputs.items }}\"\ninput = { issue = \"{{ each.number }}\" }\n",
			want: map[string]source{
				"issue": {"{{ each.number }}", false, true}, "parent": {defaultSource, false, false},
				"create_issue": {defaultSource, false, false}, "base": {defaultSource, false, false},
			},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, plan, probe := callUnit(t, c.lines)
			for _, in := range plan.Run.Looprail.Inputs {
				want := c.want[in.Name]
				got := source{in.Source, in.SourceID != "", in.Written}
				if got != want {
					t.Errorf("%s: the source is %+v, want %+v", in.Name, got, want)
				}
			}
			for _, cd := range []*card{plan, probe} {
				var reads []string
				for _, k := range cd.Keys {
					if strings.HasPrefix(k, "w1.") {
						reads = append(reads, k)
					}
				}
				if !slices.Equal(reads, c.reads) {
					t.Errorf("%s reads Batch's inputs %v, want %v", cd.Name, reads, c.reads)
				}
			}
		})
	}
}

// The page shows a value input writes as code, linked to the caller's
// input it references alone.
func TestThePageShowsTheExplicitInputAsWritten(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{"batch.toml": callBatch + "input = { issue = \"{{ inputs.issue }}\", create_issue = true }\n", "child.toml": callChild} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	f, err := spec.Load(filepath.Join(dir, "batch.toml"))
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	out, err := HTML(f)
	if err != nil {
		t.Fatal(err)
	}
	page := string(out)
	for _, want := range []string{
		`<p class="from">Passed as <a href="#`,
		`"><code>{{ inputs.issue }}</code></a>.</p>`,
		`<p class="from">Passed as <code>true</code>.</p>`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s", want)
		}
	}
	if strings.Contains(page, "Taken from") {
		t.Error("the page still says an input is taken by name")
	}
}
