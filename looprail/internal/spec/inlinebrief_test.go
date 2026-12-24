package spec

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/BurntSushi/toml"
)

const (
	inlineTop = `[metadata]
spec_version = "1.3.0"
name = "x"

[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" } }
notes = { description = "The notes.", schema = { type = "string" } }

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"
`
	// inlineMixed is LRP-0050's file that holds both ways, each on its
	// own step, the inline brief over several lines.
	inlineMixed = `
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
brief_text = """
Review the change for issue {{ inputs.issue }}.
Notes:
{{ inputs.notes }}
"""
accept = "accept"
`
)

// inlineFiles are the files beside the looprail of these tests.
var inlineFiles = map[string]string{"briefs/code.md": "Fix issue {{ inputs.issue }}.\n"}

// parseBoth loads a TOML looprail as written, and again as the JSON file
// that says the same, each in a folder that holds files.
func parseBoth(t *testing.T, text string, files map[string]string) map[string]func() (*File, error) {
	t.Helper()
	dir := t.TempDir()
	for name, body := range files {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return map[string]func() (*File, error){
		"toml": func() (*File, error) { return Parse([]byte(text), Source{Path: "x.toml", Dir: dir}) },
		"json": func() (*File, error) {
			return Parse(asJSON(t, text), Source{Path: "x.json", Dir: dir, JSON: true})
		},
	}
}

// asJSON writes a TOML looprail as JSON, where step is an object of name
// to step.
func asJSON(t *testing.T, text string) []byte {
	t.Helper()
	var m map[string]any
	if _, err := toml.Decode(text, &m); err != nil {
		t.Fatal(err)
	}
	if steps, ok := m["step"].(map[string]any); ok {
		for name, s := range steps {
			if list, ok := s.([]map[string]any); ok && len(list) == 1 {
				steps[name] = list[0]
			}
		}
	}
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// Each format loads a file whose steps give their briefs each way: the
// inline text is the brief as written, over several lines, and renders as
// the file's does, while only the file's brief is one a resume compares.
func TestInlineBriefLoads(t *testing.T) {
	for format, load := range parseBoth(t, inlineTop+inlineMixed, inlineFiles) {
		f, err := load()
		if err != nil {
			t.Fatalf("%s: %v", format, err)
		}
		code, review := f.Steps[0], f.Steps[1]
		if code.InlineBrief != nil || code.BriefText != "Fix issue {{ inputs.issue }}.\n" {
			t.Errorf("%s: code's brief %q, inline %v", format, code.BriefText, code.InlineBrief)
		}
		want := "Review the change for issue {{ inputs.issue }}.\nNotes:\n{{ inputs.notes }}\n"
		if review.Brief != "" || review.InlineBrief == nil || *review.InlineBrief != want || review.BriefText != want {
			t.Errorf("%s: review's brief %q, inline %v", format, review.BriefText, review.InlineBrief)
		}
		got, err := review.BriefT.Plain(inputValues{"issue": int64(7), "notes": "first\nsecond"})
		if err != nil || got != "Review the change for issue 7.\nNotes:\nfirst\nsecond\n" {
			t.Errorf("%s: rendered %q, %v", format, got, err)
		}
		briefs := f.Briefs()
		if len(briefs) != 1 || !strings.HasSuffix(slicesFirst(briefs), filepath.Join("briefs", "code.md")) {
			t.Errorf("%s: briefs %v, want only briefs/code.md", format, briefs)
		}
		if refs := review.Refs(); len(refs) != 2 || refs[0].String() != "inputs.issue" || refs[1].String() != "inputs.notes" {
			t.Errorf("%s: review's references %v", format, refs)
		}
	}
}

func slicesFirst(m map[string]string) string {
	for k := range maps.Keys(m) {
		return k
	}
	return ""
}

// Spec 1.2.8 has no brief_text: a file of it that sets one fails naming
// the field and the version that brought it in.
func TestInlineBriefNeedsSpec130(t *testing.T) {
	text := strings.Replace(inlineTop, "1.3.0", "1.2.8", 1) + inlineMixed
	for format, load := range parseBoth(t, text, inlineFiles) {
		_, err := load()
		if err == nil || !strings.Contains(err.Error(), "step.review.brief_text: ") || !strings.Contains(err.Error(), "needs spec_version 1.3.0") {
			t.Errorf("%s: got %v, want brief_text to need 1.3.0", format, err)
		}
	}
}

// Each LRP-0050 load rule fails an agent and an agent-gate step that breaks
// it, in TOML and JSON, at its field.
func TestInlineBriefLoadRules(t *testing.T) {
	for _, tt := range []struct {
		name, fields, field, msg string
	}{
		{"neither", "", "brief", "step needs brief, the path of a file that holds its brief, or brief_text, the brief's text"},
		{"both", "brief = \"briefs/code.md\"\nbrief_text = \"Fix it.\"\n", "brief_text", "step sets brief or brief_text, not both"},
		{"both, the file empty", "brief = \"\"\nbrief_text = \"Fix it.\"\n", "brief_text", "not both"},
		{"both, the text empty", "brief = \"briefs/code.md\"\nbrief_text = \"\"\n", "brief_text", "not both"},
		{"an empty brief", "brief = \"\"\n", "brief", "is empty"},
		{"an empty brief_text", "brief_text = \"\"\n", "brief_text", "is blank"},
		{"a blank brief_text", "brief_text = \" \\n\\t \"\n", "brief_text", "is blank"},
		{"a number", "brief_text = 3\n", "brief_text", ""},
		{"a list", "brief_text = [\"Fix it.\"]\n", "brief_text", ""},
		{"a table", "brief_text = { text = \"Fix it.\" }\n", "brief_text", ""},
	} {
		for _, kind := range []string{"agent", "agent-gate"} {
			step := "\n[[step.a]]\nkind = \"" + kind + "\"\ndescription = \"Runs a.\"\nagent = { name = \"coder\" }\n" + tt.fields
			if kind == KindAgentGate {
				step += "accept = \"ok\"\n"
			}
			for format, load := range parseBoth(t, inlineTop+step, inlineFiles) {
				_, err := load()
				if err == nil || !strings.Contains(err.Error(), "step.a."+tt.field+": ") || !strings.Contains(err.Error(), tt.msg) {
					t.Errorf("%s, %s, %s: got %v, want step.a.%s: %s", tt.name, kind, format, err, tt.field, tt.msg)
				}
			}
		}
	}
}

// brief_text's references are checked as a brief file's are, and a bad one
// fails with the same message, at step.<name>.brief_text.
func TestInlineBriefReferencesMatchAFileBrief(t *testing.T) {
	for _, ref := range []string{"{{ inputs.nope }}", "{{ each }}", "{{ env.HOME }}", "{{ steps.later.outputs.x }}", "{{ outputs.x }}", "{{ state.s }}", "{{ inputs.issue"} {
		for _, kind := range []string{"agent", "agent-gate"} {
			step := "\n[[step.a]]\nkind = \"" + kind + "\"\ndescription = \"Runs a.\"\nagent = { name = \"coder\" }\n"
			if kind == KindAgentGate {
				step += "accept = \"ok\"\n"
			}
			later := "\n[[step.later]]\nkind = \"shell\"\ndescription = \"Runs later.\"\nneeds = [\"a\"]\nrun = [\"true\"]\noutputs = { x = { description = \"The x.\", schema = { type = \"string\" } } }\n"
			text := "Fix it: " + ref + ".\nThen say so.\n"
			files := map[string]string{"brief.md": text}
			for format, load := range parseBoth(t, inlineTop+step+"brief = \"brief.md\"\n"+later, files) {
				_, fileErr := load()
				if fileErr == nil {
					t.Fatalf("%s, %s, %s: a brief file holding it loads", ref, kind, format)
				}
				inline := inlineTop + step + "brief_text = '''\n" + text + "'''\n" + later
				_, err := parseBoth(t, inline, nil)[format]()
				want := strings.ReplaceAll(fileErr.Error(), "step.a.brief:", "step.a.brief_text:")
				if err == nil || err.Error() != want {
					t.Errorf("%s, %s, %s: got %v, want %s", ref, kind, format, err, want)
				}
			}
		}
	}
}

// No other kind may set brief_text, even empty, and the operator's brief
// stays a path.
func TestInlineBriefOnlyOnAgents(t *testing.T) {
	for _, tt := range []struct{ name, text, field, msg string }{
		{"shell", "\n[[step.s]]\nkind = \"shell\"\ndescription = \"Runs s.\"\nrun = [\"true\"]\nbrief_text = \"Fix it.\"\n", "step.s.brief_text", "a shell step has no brief_text"},
		{"shell, empty", "\n[[step.s]]\nkind = \"shell\"\ndescription = \"Runs s.\"\nrun = [\"true\"]\nbrief_text = \"\"\n", "step.s.brief_text", "a shell step has no brief_text"},
		{"human", "\n[[step.h]]\nkind = \"human\"\ndescription = \"Asks.\"\nask = \"Go?\"\nbrief_text = \"Fix it.\"\n", "step.h.brief_text", "a human step has no brief_text"},
		{"script", "\n[[step.p]]\nkind = \"script\"\ndescription = \"Runs p.\"\nruntime = \"jq\"\nscript = \".\"\nbrief_text = \"Fix it.\"\n", "step.p.brief_text", "a script step has no brief_text"},
		{"looprail", "\n[[step.l]]\nkind = \"looprail\"\ndescription = \"Runs l.\"\nlooprail = \"child.toml\"\nbrief_text = \"Fix it.\"\n", "step.l.brief_text", "a looprail step has no brief_text"},
		{"operator", "\n[operator]\nagent = { name = \"coder\" }\nbrief_text = \"Watch it.\"\n\n[[step.s]]\nkind = \"shell\"\ndescription = \"Runs s.\"\nrun = [\"true\"]\n", "operator.brief_text", "unknown field"},
	} {
		files := map[string]string{"child.toml": "[metadata]\nspec_version = \"1.3.0\"\nname = \"c\"\n\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"}
		for format, load := range parseBoth(t, inlineTop+tt.text, files) {
			_, err := load()
			if err == nil || !strings.Contains(err.Error(), tt.field+": ") || !strings.Contains(err.Error(), tt.msg) {
				t.Errorf("%s, %s: got %v, want %s: %s", tt.name, format, err, tt.field, tt.msg)
			}
		}
	}
}
