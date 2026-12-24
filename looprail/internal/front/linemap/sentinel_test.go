package linemap

import (
	"encoding/json"
	"html"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/kinds"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// sentinels are the values the sentinel fixture writes: one starting with
// zqx sits in a masked place, one starting with zqy in a place shown as
// written.
var sentinels = regexp.MustCompile(`zq[xy][A-Za-z]+[0-9]+`)

// strs lists every string a JSON value holds, its keys too.
func strs(v any) []string {
	switch v := v.(type) {
	case string:
		return []string{v}
	case []any:
		var out []string
		for _, e := range v {
			out = append(out, strs(e)...)
		}
		return out
	case map[string]any:
		var out []string
		for k, e := range v {
			out = append(append(out, k), strs(e)...)
		}
		return out
	}
	return nil
}

func TestNoSecretReachesThePage(t *testing.T) {
	files, err := filepath.Glob(filepath.Join(pkgDir, "testdata/sentinel/*"))
	if err != nil {
		t.Fatal(err)
	}
	var masked, shown []string
	for _, path := range files {
		for _, s := range sentinels.FindAllString(read(t, path), -1) {
			if strings.HasPrefix(s, "zqx") {
				masked = append(masked, s)
			} else {
				shown = append(shown, s)
			}
		}
	}
	if len(masked) == 0 || len(shown) == 0 {
		t.Fatal("the fixture writes no sentinel")
	}
	root := load(t, "testdata/sentinel/root.toml")
	b, err := Document(root)
	if err != nil {
		t.Fatal(err)
	}
	d := build(root)
	var decoded any
	if err := json.Unmarshal(b, &decoded); err != nil {
		t.Fatal(err)
	}
	texts := strs(decoded)
	views := map[string]string{"bytes": string(b), "HTML-unescaped": html.UnescapeString(string(b)), "JSON-unescaped": strings.Join(texts, "\n")}
	for _, s := range masked {
		for name, view := range views {
			if strings.Contains(view, s) {
				t.Errorf("the secret %s is in the document, %s", s, name)
			}
		}
	}
	for _, s := range shown {
		if !strings.Contains(views["JSON-unescaped"], s) {
			t.Errorf("%s is shown as written, but is not in the document", s)
		}
	}
	if len(d.Files) != 3 {
		t.Errorf("the document holds %d files, want the root, its child and the JSON leaf", len(d.Files))
	}
	loaded := map[string]*spec.File{}
	walk(root, loaded)
	for key, fd := range d.Files {
		for _, s := range secrets(loaded[key], mustPlaces(t)) {
			name := s.path[len(s.path)-1]
			if !slices.ContainsFunc(fd.Env, func(r *EnvDef) bool { return r.Name == name || r.Name == strings.Join(s.path[2:], ".") }) {
				t.Errorf("%s: no row of env names %s", key, strings.Join(s.path, "."))
			}
			if s.shown && !strings.Contains(fd.Source, s.value) {
				t.Errorf("%s: %q is only placeholders, but the source does not show it", key, s.value)
			}
		}
		for _, r := range fd.Env {
			if (r.Group == groupSet || r.Group == groupRequest) && r.Value != Hidden && !strings.Contains(r.Value, "{{") {
				t.Errorf("%s: row %s shows %q", key, r.Name, r.Value)
			}
		}
	}
}

func TestUnmatchedValueHidesItsTable(t *testing.T) {
	f := load(t, "testdata/sentinel/root.toml")
	code := f.Step("code")
	for name := range code.Env {
		code.Env[name] = "not what the file writes"
	}
	_, src := buildOne(t, f)
	lines := strings.Split(src.Source, "\n")
	for _, d := range src.Steps {
		span := d.SourceSpan
		for l := span.Start; l <= span.End; l++ {
			hidden := lines[l-1] == hiddenLine
			if hidden != (d.Name == "code") {
				t.Errorf("step %s, line %d reads %q", d.Name, l, lines[l-1])
			}
		}
	}
	if !strings.Contains(src.Source, `"https://hooks.example.com/{{ env.HOOK_PATH }}"`) {
		t.Error("a table with nothing to hide is hidden too")
	}
	unread, _ := masked("a = \"b\"\nnot toml at all", nil, false, nil, nil)
	if unread != hiddenLine+"\n"+hiddenLine {
		t.Errorf("a text the walk cannot read reads %q", unread)
	}
}

// walk keys f and every looprail it runs as the document does.
func walk(f *spec.File, out map[string]*spec.File) {
	key := filepath.ToSlash(filepath.Clean(f.Path))
	if out[key] != nil {
		return
	}
	out[key] = f
	for _, s := range f.Steps {
		if s.Child != nil {
			walk(s.Child, out)
		}
	}
}

// buildOne builds the document of f, and the FileDef of f in it.
func buildOne(t *testing.T, f *spec.File) (*Definition, *FileDef) {
	t.Helper()
	d := build(f)
	if _, err := json.Marshal(d); err != nil {
		t.Fatal(err)
	}
	return d, d.Files[d.Root]
}

// mustPlaces is the places the page masks.
func mustPlaces(t *testing.T) []place {
	t.Helper()
	ps, ok := maskedPlaces()
	if !ok {
		t.Fatal("places names a key the builder cannot read")
	}
	return ps
}

// TestMaskedPlacesCoverTheFormat holds places to the keys of the format: a
// key named like an environment value or a secret needs a decision, and
// every key the page masks is one the builder reads and masks.
func TestMaskedPlacesCoverTheFormat(t *testing.T) {
	types := map[string]reflect.Type{
		"step":                    reflect.TypeFor[spec.Step](),
		"step.until.api":          reflect.TypeFor[spec.WaitAPI](),
		"mcp-servers":             reflect.TypeFor[spec.MCPServer](),
		"mcp-servers.auth.client": reflect.TypeFor[spec.MCPClient](),
		"decision-providers":      reflect.TypeFor[spec.DecisionProvider](),
	}
	for table, typ := range types {
		if !slices.ContainsFunc(placeTables, func(p placeTable) bool { return p.name == table && p.typ == typ }) {
			t.Errorf("the builder cannot find the %s tables of a file", table)
		}
		for i := range typ.NumField() {
			key := tomlKey(typ.Field(i))
			if key != "env" && key != "headers" && key != "secret" && !strings.HasSuffix(key, "_env") {
				continue
			}
			if _, ok := places[table+"."+key]; !ok {
				t.Errorf("%s.%s may hold an environment value or a secret, and places has no decision for it", table, key)
			}
		}
	}
	for key, mask := range places {
		if _, ok := placeOf(key); mask && !ok {
			t.Errorf("places masks %s, which the builder cannot read", key)
		}
	}
	// Every place the page masks has a secret in the sentinel fixture.
	root := load(t, "testdata/sentinel/root.toml")
	loaded := map[string]*spec.File{}
	walk(root, loaded)
	for _, p := range mustPlaces(t) {
		found := false
		for _, f := range loaded {
			found = found || slices.ContainsFunc(secrets(f, []place{p}), func(s *secret) bool { return strings.HasPrefix(s.value, "zqx") || strings.Contains(s.value, " zqx") })
		}
		if !found {
			t.Errorf("the sentinel fixture writes no secret at %s.%s", p.table.name, tomlKey(p.field))
		}
	}
}

// TestPlacesDriveTheMasking checks that a key places marks to mask is
// masked, with nothing else to change: auth_env, if it held a value.
func TestPlacesDriveTheMasking(t *testing.T) {
	const key = "decision-providers.auth_env"
	was := places[key]
	places[key] = true
	t.Cleanup(func() { places[key] = was })
	_, fd := buildOne(t, load(t, "testdata/env/env.toml"))
	if strings.Contains(fd.Source, `"LOCAL_KEY"`) || !strings.Contains(fd.Source, `auth_env = "`+Hidden+`"`) {
		t.Errorf("auth_env is not masked:\n%s", fd.Source)
	}
}

func TestStateFileEnvIsTheShellStepsOwn(t *testing.T) {
	if stateFileEnv != kinds.StateEnv {
		t.Errorf("stateFileEnv is %s, but a shell step reads its state from %s", stateFileEnv, kinds.StateEnv)
	}
}

// TestSourceKeepsEveryLine checks, for every fixture, that the source keeps
// each line of the file in its place, but for the lines masking changed,
// and that every span names lines of the file that hold the table.
func TestSourceKeepsEveryLine(t *testing.T) {
	seen := map[string]bool{}
	for _, path := range fixtures(t) {
		dir := filepath.Dir(path)
		t.Run(filepath.Base(dir)+"/"+filepath.Base(path), func(t *testing.T) {
			if f := loadIf(t, path); f != nil {
				checkSource(t, dir, build(f), seen)
			}
		})
	}
	for _, path := range fixtures(t) {
		if !seen[path] {
			t.Errorf("%s is in no document", path)
		}
	}
}

func checkSource(t *testing.T, dir string, d *Definition, seen map[string]bool) {
	t.Helper()
	for key, fd := range d.Files {
		seen[filepath.Join(dir, key)] = true
		want := strings.Split(read(t, filepath.Join(dir, key)), "\n")
		got := strings.Split(fd.Source, "\n")
		if len(got) != len(want) {
			t.Errorf("%s: the source has %d lines, the file %d", key, len(got), len(want))
			continue
		}
		for i := range got {
			if got[i] != want[i] && !strings.Contains(got[i], Hidden) && strings.TrimSpace(got[i]) != "" && strings.TrimSpace(got[i]) != "}" {
				t.Errorf("%s:%d reads %q, the file %q", key, i+1, got[i], want[i])
			}
		}
		spans := map[string]*Span{}
		for _, s := range fd.Steps {
			spans[s.Name] = s.SourceSpan
		}
		for _, in := range fd.Inputs {
			spans[in.Name] = in.SourceSpan
		}
		for _, st := range fd.State {
			spans[st.Name] = st.SourceSpan
		}
		for _, o := range fd.Outputs {
			spans[o.Name] = o.SourceSpan
		}
		for _, tb := range fd.Tables {
			_, name, _ := strings.Cut(tb.Name, ".")
			spans[strings.Trim(cmpOr(name, tb.Name), `"`)] = &tb.SourceSpan
		}
		for name, sp := range spans {
			switch {
			case sp == nil:
				t.Errorf("%s: %s has no span", key, name)
			case sp.Start < 1 || sp.End < sp.Start || sp.End > len(want):
				t.Errorf("%s: %s spans %d to %d of %d lines", key, name, sp.Start, sp.End, len(want))
			case !strings.Contains(want[sp.Start-1], name):
				t.Errorf("%s: %s starts at line %d, %q", key, name, sp.Start, want[sp.Start-1])
			}
		}
	}
}

func cmpOr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// loadIf loads a fixture that loads on its own, and nil for one that only
// loads as the looprail another runs.
func loadIf(t *testing.T, path string) *spec.File {
	t.Helper()
	t.Chdir(filepath.Dir(path))
	f, err := spec.Load(filepath.Base(path))
	if err == nil {
		err = f.LoadRuns(".")
	}
	if err != nil {
		return nil
	}
	return f
}
