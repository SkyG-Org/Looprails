package specdoc

import (
	"fmt"
	"io/fs"
	"os"
	"strings"
	"testing"
	"text/template"
)

// templates are the pages' templates, from which tmplgen writes the bodies
// the binary serves.
var templates = parsed{os.DirFS("pages")}

// parsed are the bodies the templates of an FS write as text/template runs
// them, the path the pages took before tmplgen: the tests check the spec's
// sources on it, and hold the generated bodies to it.
type parsed struct{ fs.FS }

func (p parsed) names() []string {
	var out []string
	if err := fs.WalkDir(p, ".", func(path string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			out = append(out, path)
		}
		return err
	}); err != nil {
		panic(err)
	}
	return out
}

func (p parsed) body(name string, f pageFuncs, d *pageData) (string, error) {
	text, err := fs.ReadFile(p, name)
	if err != nil {
		return "", err
	}
	funcs := template.FuncMap{
		"table": f.table, "examples": f.examples, "kinds": f.kinds, "list": f.list, "orList": f.orList,
		"statusList": f.statusList, "providers": f.providers, "ruleIndex": f.ruleIndex, "rulesOf": f.rulesOf,
		"lrps": f.lrps, "pages": f.pages,
	}
	t, err := template.New(name).Delims("{%", "%}").Option("missingkey=error").Funcs(funcs).Parse(string(text))
	if err != nil {
		return "", fmt.Errorf("spec: %s: %w", name, err)
	}
	var b strings.Builder
	if err := t.Execute(&b, d); err != nil {
		return "", fmt.Errorf("spec: %s: %w", name, err)
	}
	return b.String(), nil
}

// Every page's generated body is the one its template writes, byte for
// byte, and fails as its template fails: on a table it names that does
// not exist, the error of the call.
func TestTheGeneratedBodiesAreTheTemplates(t *testing.T) {
	m, err := newModel()
	if err != nil {
		t.Fatal(err)
	}
	r, err := m.renderer(examples, embeddedLRPs(t), false)
	if err != nil {
		t.Fatal(err)
	}
	names := templates.names()
	if got := (generated{}).names(); strings.Join(got, " ") != strings.Join(names, " ") {
		t.Fatalf("the generated bodies are %v, and the templates %v: run go generate ./...", got, names)
	}
	for _, name := range names {
		want, err := templates.body(name, pageFuncs{r}, r.data)
		if err != nil {
			t.Fatal(err)
		}
		got, err := generated{}.body(name, pageFuncs{r}, r.data)
		if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("the generated body of %s is not its template's", name)
		}
	}
	_, want := templates.body("file.md.tmpl", pageFuncs{&renderer{m: &model{}}}, r.data)
	_, got := generated{}.body("file.md.tmpl", pageFuncs{&renderer{m: &model{}}}, r.data)
	if want == nil || got == nil || got.Error() != want.Error() {
		t.Errorf("on a missing table the generated body fails with %v, and its template with %v", got, want)
	}
}
