//go:build tmplparity

package fixture

import (
	"bytes"
	"fmt"
	htmltemplate "html/template"
	"os"
	"testing"
)

// parsed is the fixture's template as html/template runs it, the path the
// generated renderer replaces.
func parsed(t *testing.T) *htmltemplate.Template {
	t.Helper()
	src, err := os.ReadFile("assets/page.html.tmpl")
	if err != nil {
		t.Fatal(err)
	}
	var f funcs
	return htmltemplate.Must(htmltemplate.New("page.html.tmpl").Funcs(htmltemplate.FuncMap{
		"upper": f.upper, "join": f.join, "check": f.check, "boom": f.boom,
	}).Parse(string(src)))
}

// mark is a Stringer whose empty value the template holds false, as it
// does the value any interface holds.
type mark string

func (m mark) String() string { return string(m) }

// plainPages are pages that hold both branches
// of each condition, an interface that holds an empty value, empty lists and maps, quotes, script and style
// terminators, unsafe URLs, missing data and helpers that fail.
func plainPages() map[string]Page {
	child := &Item{Name: "kid", N: 1}
	items := []Item{
		{Name: "one", N: 2, Tags: []string{"a", `"b"`}, Child: child},
		{Name: "</script><script>alert(1)</script>", N: 0},
		{Name: "it's & <three>", N: -1, Tags: []string{"</style>"}},
	}
	return map[string]Page{
		"full":          {Title: `"quoted" & <tagged>`, Link: "https://looprails.io/?a=1&b=<2>", Items: items, Counts: map[string]int{"b": 2, "a": 1}, Owner: &Item{Name: "own", Child: child}, Note: "a <note>", Mark: mark("<m>")},
		"empty":         {Title: "t", Mark: mark(""), Owner: &Item{Name: "own", Child: &Item{Name: "kid"}}, Items: []Item{{Name: "only"}}},
		"unsafe url":    {Title: "</title><script>x</script>", Link: "javascript:alert('x')", Items: items[:1], Owner: &Item{Child: child}, Note: 0},
		"script ends":   {Title: "</script><!--", Link: "data:text/html,<b>", Items: items[1:], Owner: &Item{Child: child}, Note: []int{1}},
		"no owner":      {Title: "t", Items: items},
		"no child":      {Title: "t", Items: items, Owner: &Item{Name: "own"}},
		"failing check": {Title: "t", Items: items, Owner: &Item{Child: child}, Fail: true},
		"no items":      {Title: "t", Owner: &Item{Child: child}},
		"panicking":     {Title: "t", Items: items, Owner: &Item{Child: child}, Boom: true},
		"trusted":       {Title: "t", Items: items[:1], Owner: &Item{Child: child}, Safe: `<b class="x">bold</b>`, Script: `alert("x")`, Style: `a { color: red }`, Address: "javascript:void(0)"},
		"trusted ends":  {Title: "t", Items: items[:1], Owner: &Item{Child: child}, Safe: "</p><script>x</script>", Script: "</script>", Style: "</style>", Address: `"><x>`},
	}
}

// The generated renderer writes what html/template writes, byte for byte,
// and fails where it fails with the same error: on a nil pointer, on an
// index out of range, on a helper's error and on a helper's panic.
func TestTheRendererMatchesTheTemplate(t *testing.T) {
	check(t, parsed(t), plainPages())
}

// failing are the pages whose rendering fails.
var failing = map[string]bool{"no owner": true, "no child": true, "failing check": true, "panicking": true, "no items": true}

func check(t *testing.T, tmpl *htmltemplate.Template, pages map[string]Page) {
	t.Helper()
	for name, p := range pages {
		var want bytes.Buffer
		wantErr := tmpl.Execute(&want, p)
		got, gotErr := Render(p)
		if want.String() != string(got) {
			t.Errorf("%s: the renderer writes\n%s\nand the template\n%s", name, got, want.String())
		}
		if (wantErr == nil) != (gotErr == nil) || (wantErr != nil && wantErr.Error() != gotErr.Error()) {
			t.Errorf("%s: the renderer fails with %v, and the template with %v", name, gotErr, wantErr)
		}
		if failing[name] != (wantErr != nil) {
			t.Errorf("%s: the template fails with %v", name, wantErr)
		}
	}
	for _, i := range append(plainPages()["full"].Items, Item{}) {
		var want bytes.Buffer
		wantErr := tmpl.ExecuteTemplate(&want, "row", &i)
		got, gotErr := Row(&i)
		if string(got) != want.String() || fmt.Sprint(gotErr) != fmt.Sprint(wantErr) {
			t.Errorf("the row of %s is %q, %v; the template's is %q, %v", i.Name, got, gotErr, want.String(), wantErr)
		}
	}
}
