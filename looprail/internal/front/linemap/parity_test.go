//go:build tmplparity

package linemap

import (
	"bytes"
	htmltemplate "html/template"
	"os"
	"testing"
)

// The generated renderer writes what html/template writes of the page's
// template, byte for byte, for a looprail and for a title and a document
// the page must escape.
func TestTheRendererMatchesTheTemplate(t *testing.T) {
	src, err := os.ReadFile("assets/page.html.tmpl")
	if err != nil {
		t.Fatal(err)
	}
	tmpl := htmltemplate.Must(htmltemplate.New("page.html.tmpl").Parse(string(src)))
	unsafe := build(load(t, "testdata/nested/root.toml"))
	unsafe.Root = `</script><script>alert("x")</script>`
	for _, c := range []struct {
		title string
		d     *Definition
	}{
		{"root.toml", build(load(t, "testdata/nested/root.toml"))},
		{`</title><script>alert('x')</script> & "more"`, unsafe},
	} {
		data, err := dataOf(c.title, c.d)
		if err != nil {
			t.Fatal(err)
		}
		var want, got bytes.Buffer
		if err := tmpl.Execute(&want, data); err != nil {
			t.Fatal(err)
		}
		if err := renderPage(&got, data); err != nil {
			t.Fatal(err)
		}
		if want.String() != got.String() {
			t.Errorf("%s: the renderer writes another page than the template", c.title)
		}
	}
}
