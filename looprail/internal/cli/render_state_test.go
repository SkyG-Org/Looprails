package cli

import (
	"bytes"
	"encoding/json"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/linemap"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/std"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

const renderStateChild = `
[metadata]
spec_version = "1.0.0"
name = "fix-part"
description = "Fixes one part until nothing is left."

[state.errors]
description = "The errors not yet fixed."
schema = {
  type = "array",
  items = {
    type = "object",
    required = ["file", "message"],
    properties = { file = { type = "string" }, message = { type = "string", description = "What is wrong." } }
  }
}

[state.tries]
description = "How many fixes ran."
schema = { type = "integer" }
default = 1

[[step.fix]]
kind = "shell"
description = "Fixes the errors."
run = ["fix {{ state.tries }}"]

[[step.clean]]
kind = "shell-gate"
description = "Passes once no error is left."
needs = ["fix"]
run = ["test \"$(jq '.errors | length' $LOOPRAIL_STATE)\" = 0"]
accept_exit = [0]

[outputs.left]
description = "The errors left."
from = "{{ state.errors }}"
`

// writeRenderStateLooprail writes a parent whose [state] holds entries of
// several types, with a step that reads one, a looprail step whose child
// keeps a state of its own and hands an output back from it, and a step
// that takes that output.
func writeRenderStateLooprail(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	child := filepath.Join(dir, "fix-part.toml")
	writeFile(t, child, renderStateChild)
	parent := filepath.Join(dir, "ship.toml")
	writeFile(t, parent, fmt.Sprintf(`
[metadata]
spec_version = "1.0.0"
name = "ship"
description = "Ships each part."

[state.mode]
description = "How hard to look."
schema = { type = "string", enum = ["quick", "deep"] }
default = "quick"

[state.done]
description = "Whether every part shipped."
schema = { type = "boolean" }

[state.note]
description = "One line on how it went."
schema = { type = "string" }

[state.score]
description = "How well it went."
schema = { type = "number" }
default = 0.5

[[step.plan]]
kind = "shell"
description = "Plans the parts."
run = ["plan {{ state.mode }}"]

[[step.part]]
kind = "looprail"
description = "Fixes the part."
looprail = %q
needs = ["plan"]

[[step.report]]
kind = "shell"
description = "Reports what is left."
needs = ["part"]
run = ["echo {{ steps.part.outputs.left }}"]
`, relative(t, child)))
	return parent
}

// The page render draws carries the [state] of the looprail and of the
// one it runs, as the design event the --std protocol sends for the same
// file holds it: the same entries with their defaults. Each entry says
// which steps read it, read the state file and take an output from it.
func TestRenderCarriesTheStateTheDesignEventSends(t *testing.T) {
	t.Parallel()
	parent := writeRenderStateLooprail(t)
	d := lineMapOf(t, renderPage(t, parent))

	f, v := catalog.Load(parent, ".")
	if !v.Valid {
		t.Fatal(v.Text())
	}
	var line bytes.Buffer
	if err := std.New(strings.NewReader(""), &line).Begin(f, "."); err != nil {
		t.Fatal(err)
	}
	var sent map[string]any
	if err := json.Unmarshal(line.Bytes(), &sent); err != nil {
		t.Fatalf("%v: %s", err, line.String())
	}
	if sent["event"] != "design" {
		t.Fatalf("Begin sent %s", line.String())
	}
	entries := func(state []linemap.StateDef) []any {
		var out []any
		for _, e := range state {
			out = append(out, []any{e.Name, e.Default})
		}
		return out
	}
	sentEntries := func(state []any) []any {
		var out []any
		for _, e := range state {
			m := e.(map[string]any)
			out = append(out, []any{m["name"], m["default"]})
		}
		return out
	}

	ship := d.Files[d.Root]
	if got, want := entries(ship.State), sentEntries(sent["state"].([]any)); !reflect.DeepEqual(got, want) {
		t.Errorf("ship's state: the page has %v, the design %v", got, want)
	}
	part := stepNamed(t, ship, "part")
	child := childOf(t, d, part)
	runs := sent["steps"].([]any)[1].(map[string]any)["runs"].(map[string]any)
	if got, want := entries(child.State), sentEntries(runs["state"].([]any)); !reflect.DeepEqual(got, want) {
		t.Errorf("fix-part's state: the page has %v, the design %v", got, want)
	}
	if !reflect.DeepEqual(runs["state_outputs"], map[string]any{"left": "errors"}) {
		t.Errorf("part runs %v", runs)
	}

	byName := func(state []linemap.StateDef) map[string]linemap.StateDef {
		m := map[string]linemap.StateDef{}
		for _, e := range state {
			m[e.Name] = e
		}
		return m
	}
	if mode := byName(ship.State)["mode"]; fmt.Sprint(mode.ReadBy) != "[plan]" {
		t.Errorf("mode is read by %v, want plan", mode.ReadBy)
	}
	fix := byName(child.State)
	if fmt.Sprint(fix["tries"].ReadBy) != "[fix]" || fmt.Sprint(fix["errors"].FileReadBy) != "[clean]" || fmt.Sprint(fix["errors"].Outputs) != "[left]" {
		t.Errorf("fix-part's state is %+v", child.State)
	}
	if !stepNamed(t, child, "clean").ReadsStateFile {
		t.Error("clean does not read the state file")
	}
	if out := part.Outputs; len(out) != 1 || out[0].Name != "left" || fmt.Sprint(out[0].ReadBy) != "[report]" {
		t.Errorf("part hands back %+v, which report should read", out)
	}
}

// A looprail that keeps no state, running one that keeps none, shows none.
func TestRenderOfALooprailWithNoStateShowsNone(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeRenderLooprail(t)))
	for _, f := range d.Files {
		if len(f.State) != 0 {
			t.Errorf("%s keeps no state, and the page gives it %+v", f.Name, f.State)
		}
		for _, s := range f.Steps {
			if s.ReadsStateFile || len(s.StateUpdate) != 0 {
				t.Errorf("%s.%s touches a state it has not", f.Name, s.Name)
			}
		}
	}
}
