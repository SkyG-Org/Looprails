//go:build tmplparity

package simple

import (
	"bytes"
	"html/template"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

// The generated renderers write what html/template writes of the page's
// template, byte for byte: the whole page and every part, along every
// recorded run, pinned, on the Gen view, once the page stopped following,
// and with values the page must escape.
func TestTheRenderersMatchTheTemplate(t *testing.T) {
	src, err := os.ReadFile("assets/page.html.tmpl")
	if err != nil {
		t.Fatal(err)
	}
	var f funcs
	tmpl := template.Must(template.New("page.html.tmpl").Funcs(template.FuncMap{
		"plain": f.plain, "md": f.md, "tag": f.tag, "fold": f.fold,
		"selector": f.selector, "icon": f.icon, "pill": f.pill,
	}).Parse(string(src)))
	runs, err := filepath.Glob(filepath.Join("testdata", "*.jsonl.gz"))
	if err != nil {
		t.Fatal(err)
	}
	title := `</title><script>alert("x")</script>`
	exit := 1
	for _, path := range runs {
		name := strings.TrimSuffix(filepath.Base(path), ".jsonl.gz")
		total := replayRun(t, name, nil).lines
		for at := total / 6; at <= total; at += max(total/6, 1) {
			var pin string
			r := replayRun(t, name, func(r *replay, line events.Line) bool {
				if s, ok := line.Value.(*events.Step); ok {
					pin = s.Step
				}
				return r.lines >= at
			})
			for i, in := range []Input{
				{},
				{Pin: pin, Open: "slots,inputs,now", Version: "v1", UpdateURL: `https://looprails.io/?a=1&b="2"`, Root: "/tmp/<root>"},
				{View: ViewGen, Gen: true},
				{Over: true, Exit: &exit, Left: "it's </script> gone", Title: &title, Retitle: true},
			} {
				v := r.view(in)
				for _, part := range append([]string{"page.html.tmpl"}, Parts...) {
					d := doc{View: v}
					render := parts[part]
					if part == "page.html.tmpl" {
						d, render = pageDoc(v), renderPage
					}
					var want, got bytes.Buffer
					if err := tmpl.ExecuteTemplate(&want, part, d); err != nil {
						t.Fatalf("%s at line %d, input %d, %s: %v", name, at, i, part, err)
					}
					if err := render(&got, f, d); err != nil {
						t.Fatalf("%s at line %d, input %d, %s: %v", name, at, i, part, err)
					}
					if want.String() != got.String() {
						t.Errorf("%s at line %d, input %d: the renderer writes another %s than the template", name, at, i, part)
					}
				}
			}
		}
	}
}
