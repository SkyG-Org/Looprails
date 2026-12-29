package render

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// What shows of the Setup in jsdom, which loads no sheet, is the mode of
// its view: page.css hides the Setup on a page with scripts unless its
// view is in the setup mode, and then hides the Line's app in its place.
func TestTheSetupShowsInPlaceOfTheLine(t *testing.T) {
	css, err := os.ReadFile("assets/css/page.css")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		".js .setup":                          "display: none",
		`.js .view[data-mode="setup"] .app`:   "display: none !important",
		`.js .view[data-mode="setup"] .setup`: "display: block",
	}
	for _, r := range cssRules(string(css)) {
		for _, d := range r.decls {
			if v, ok := want[r.selector]; ok && d[0]+": "+d[1] == v {
				delete(want, r.selector)
			}
		}
	}
	for sel, decl := range want {
		t.Errorf("page.css has no %s { %s }", sel, decl)
	}
}

// The live Setup view, drawn from the design, shows its named agents and
// limits, counts each key's slots in use and waiting from the limits
// message, shows a key --limit set that the files do not, and the home's
// kind limits, as testdata/checks/live-setup.ts checks, in jsdom.
func TestLiveSetup(t *testing.T) {
	liveComponent(t, liveFile(t, "setup.toml", "live-setup.ts"), "")
}

// A named agent's card keeps to its width and height with no layout to
// measure: its folder of files is one line that ends in an ellipsis, a
// file chip wraps anywhere, and the chips past five, hidden, take no
// room, as the Chromium test of live-setup.js measured.
func TestTheSetupCardKeepsItsFolderAndChipsInIt(t *testing.T) {
	var css string
	for _, name := range []string{"base.css", "page.css"} {
		b, err := os.ReadFile(filepath.Join("assets", "css", name))
		if err != nil {
			t.Fatal(err)
		}
		css += string(b)
	}
	want := map[string][]string{
		".sdir":    {"display: flex", "min-width: 0", "white-space: nowrap"},
		".sdir-a":  {"min-width: 0", "overflow: hidden", "text-overflow: ellipsis"},
		".sdir-b":  {"flex: none"},
		".schips":  {"display: flex", "flex-wrap: wrap"},
		".schip":   {"overflow-wrap: anywhere"},
		"[hidden]": {"display: none !important"},
	}
	for _, r := range cssRules(css) {
		for _, d := range r.decls {
			want[r.selector] = slices.DeleteFunc(want[r.selector], func(w string) bool { return w == d[0]+": "+d[1] })
		}
	}
	for sel, decls := range want {
		for _, d := range decls {
			t.Errorf("the sheets have no %s { %s }", sel, d)
		}
	}
}
