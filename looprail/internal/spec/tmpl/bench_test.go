package tmpl

import (
	"encoding/json"
	"os"
	"testing"
)

// The micro-benchmarks read nix/dev/bench/fixtures/templates.json, which
// gen.py writes, so a port of the package renders the same templates.
type benchInput struct {
	Templates []string       `json:"templates"`
	Whens     []string       `json:"whens"`
	Values    map[string]any `json:"values"`
}

// treeResolver looks a reference up by walking its parts down nested maps.
type treeResolver map[string]any

func (t treeResolver) Resolve(r Ref) (any, bool, error) {
	var v any = map[string]any(t)
	for _, p := range r.Parts {
		m, ok := v.(map[string]any)
		if !ok {
			return nil, false, nil
		}
		if v, ok = m[p]; !ok {
			return nil, false, nil
		}
	}
	return v, true, nil
}

func benchInputs(b *testing.B) (benchInput, []Template) {
	b.Helper()
	data, err := os.ReadFile("../../../../nix/dev/bench/fixtures/templates.json")
	if err != nil {
		b.Fatal(err)
	}
	var in benchInput
	if err := json.Unmarshal(data, &in); err != nil {
		b.Fatal(err)
	}
	ts := make([]Template, len(in.Templates))
	for i, s := range in.Templates {
		if ts[i], err = Parse(s); err != nil {
			b.Fatal(err)
		}
	}
	return in, ts
}

func BenchmarkParse(b *testing.B) {
	in, _ := benchInputs(b)
	for b.Loop() {
		for _, s := range in.Templates {
			if _, err := Parse(s); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func BenchmarkPlain(b *testing.B) {
	in, ts := benchInputs(b)
	r := treeResolver(in.Values)
	for b.Loop() {
		for _, t := range ts {
			if _, err := t.Plain(r); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func BenchmarkShell(b *testing.B) {
	in, ts := benchInputs(b)
	r := treeResolver(in.Values)
	for b.Loop() {
		for _, t := range ts {
			if _, err := t.Shell(r); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func BenchmarkWhen(b *testing.B) {
	in, _ := benchInputs(b)
	r := treeResolver(in.Values)
	for b.Loop() {
		for _, s := range in.Whens {
			e, err := ParseWhen(s)
			if err != nil {
				b.Fatal(err)
			}
			if _, err := Eval(e, r); err != nil {
				b.Fatal(err)
			}
		}
	}
}
