package specdoc

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/lrp"
)

// dumpInput is one case of the differential dump of internal/spec, as
// TestSpecDump in that package reads it.
type dumpInput struct {
	ID     string            `json:"id"`
	Corpus string            `json:"corpus"`
	Load   string            `json:"load"`
	Path   string            `json:"path"`
	JSON   bool              `json:"json"`
	Text   string            `json:"text"`
	Files  map[string]string `json:"files"`
	Rule   string            `json:"rule,omitempty"`
	Err    string            `json:"err,omitempty"`
}

// TestSpecDumpInputs writes the spec's examples and the TOML blocks of the
// LRPs to $LOOPRAIL_SPEC_DUMP/inputs, for TestSpecDump of internal/spec to
// load. go run ./internal/spec/testdata/specdump sets the variable, and a
// plain test run skips this.
func TestSpecDumpInputs(t *testing.T) {
	dir := os.Getenv("LOOPRAIL_SPEC_DUMP")
	if dir == "" {
		t.Skip("LOOPRAIL_SPEC_DUMP is not set")
	}
	var exs []dumpInput
	for _, e := range examples {
		in := dumpInput{ID: "specdoc/" + e.Name, Corpus: "specdoc", Load: "parse", Path: "looprail.toml", JSON: e.JSON, Text: e.TOML, Files: e.Files, Rule: e.Rule, Err: e.Err}
		if e.JSON {
			in.Path = "looprail.json"
		}
		if e.Missing != "" {
			in.Load, in.Path = "missing", e.Missing
		}
		exs = append(exs, in)
	}
	writeDumpInputs(t, filepath.Join(dir, "inputs", "specdoc.jsonl"), exs)
	writeDumpInputs(t, filepath.Join(dir, "inputs", "lrp.jsonl"), lrpDumpInputs(t))
}

// lrpDumpInputs is each TOML block of each LRP, moved to the spec this
// looprail reads as lrpBlocks does, under a [metadata] when it has none, and
// once more with its inline agents named as lrpFiles does, when that
// changes it.
func lrpDumpInputs(t *testing.T) []dumpInput {
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	var out []dumpInput
	for _, p := range embeddedLRPs(t).Proposals() {
		for i, m := range tomlBlockRe.FindAllStringSubmatch(p.Body, -1) {
			text := withSchemas(atCurrentSpec(m[1]))
			if !strings.Contains(text, "[metadata]") {
				text = top + "\n" + text
			}
			id := fmt.Sprintf("lrp/%s/%d", lrp.ID(p.Number), i+1)
			out = append(out, dumpInput{ID: id, Corpus: "lrp", Load: "parse", Path: "looprail.toml", Text: text})
			if named := withNamedAgents(text); named != text {
				out = append(out, dumpInput{ID: id + "/named", Corpus: "lrp", Load: "parse", Path: "looprail.toml", Text: named})
			}
		}
	}
	return out
}

func writeDumpInputs(t *testing.T, path string, cases []dumpInput) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	for _, c := range cases {
		if c.Files == nil {
			c.Files = map[string]string{}
		}
		if err := enc.Encode(c); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
}
