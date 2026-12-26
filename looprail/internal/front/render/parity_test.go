//go:build tmplparity

package render

import (
	"bytes"
	"html/template"
	"path/filepath"
	"testing"
)

// The generated renderers write what html/template writes of the page's
// templates, byte for byte: for a file, a folder with a file that does not
// load, every fixture, the live pages, and values a page must escape.
func TestTheRenderersMatchTheTemplates(t *testing.T) {
	tmpl := template.Must(template.New("page.html.tmpl").Parse(templateText(t, "page.html.tmpl")))
	template.Must(tmpl.New("selector.html.tmpl").Parse(templateText(t, "selector.html.tmpl")))
	docs := map[string]*doc{}
	names, err := filepath.Glob(filepath.Join(fixtures, "*.toml"))
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range names {
		docs[filepath.Base(p)] = newDoc(loadFixture(t, filepath.Base(p)))
	}
	entries := append(fixtureEntries(t), Entry{Path: "broken.toml", Errors: "line 1: <bad> & \"worse\""})
	docs["folder"] = newFolderDoc(fixtures, fixtures, entries)
	docs["empty folder"] = newFolderDoc("an <empty> folder", fixtures, nil)
	docs["live"] = newLiveDoc()
	served := newLiveDoc()
	served.UpdateURL, served.SimpleURL = "https://looprails.io/?a=1&b=<2>", "simple"
	docs["served"] = served
	unsafe := newDoc(loadFixture(t, "ship.toml"))
	unsafe.Title = `</title><script>alert("x")</script>`
	unsafe.UpdateURL = "javascript:alert('x')"
	unsafe.Views[0].Root.Name = `"><script>alert(1)</script>`
	unsafe.Views[0].Root.Description = "it's <b>bold</b> & \"quoted\""
	unsafe.Views[0].Root.Path = "</script><!--"
	docs["unsafe"] = unsafe
	for name, d := range docs {
		prepare(d)
		var want, got bytes.Buffer
		if err := tmpl.Execute(&want, d); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if err := renderPage(&got, d); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		same(t, name, want.String(), got.String())
	}
	for _, s := range []Selector{
		{},
		{Gen: "gen", Simple: "simple", Expert: "expert", View: "overview", Label: runViews, State: true, Changes: 1, Here: "gen"},
		{Simple: "simple", Expert: "expert", View: "v", Label: "Views", State: true, Changes: 2, Here: "simple"},
		{Gen: "javascript:alert(1)", Simple: "</script>", Expert: `" onclick="x`, View: "a b&c", Label: `<"'>`, Here: "none"},
	} {
		var want, got bytes.Buffer
		if err := tmpl.ExecuteTemplate(&want, "selector", s); err != nil {
			t.Fatal(err)
		}
		if err := renderSelector(&got, s); err != nil {
			t.Fatal(err)
		}
		same(t, "selector "+s.Label, want.String(), got.String())
	}
}

// same fails when the template and the renderer wrote differently, naming
// where they part.
func same(t *testing.T, name, want, got string) {
	t.Helper()
	if want == got {
		return
	}
	i := 0
	for i < len(want) && i < len(got) && want[i] == got[i] {
		i++
	}
	from := max(i-200, 0)
	t.Errorf("%s: the renderer parts from the template at byte %d:\ntemplate: %q\nrenderer: %q", name, i, want[from:min(i+200, len(want))], got[from:min(i+200, len(got))])
}
