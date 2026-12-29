package render

import (
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// pageIDs are the ids the page's own elements take, in page.html.tmpl and
// in the elements its scripts add, which no step the live page draws may
// take. The live page's scripts keep the same list, without the icons, as
// TAKEN in live-design.ts, which gives a step another id, and
// TestPageIDsAreReserved checks the two agree.
var pageIDs = append([]string{overviewID, "prev", "next", "counter", "picker", "arrow", "arrow-fail", "arrow-hot",
	"runbar", "requests", "theme-open", "theme-dialog", "thm-title", "thm-mode", "thm-mode-hint", "thm-style", "thm-vision", "thm-vision-hint",
	"lrq-title", "lrq-panel", "lrq-error", "lrq-text", "lrq-fix", "lrc-title", "lrc-sub", "lrm-title", "lrm-sub", "lio-title", "lop-box",
	"rout-title", "runkill-title", "runkill-words", "signal-title", "signal-words"}, iconIDs()...)

// inputsKind is the kind of the node that holds a looprail's inputs, which
// is not a step.
const inputsKind = "inputs"

// forEachIcon is the symbol that marks a step that runs once per item.
const forEachIcon = "foreach"

// iconID is the sprite symbol of a step kind's icon, which the page draws
// beside the kind's name.
func iconID(kind string) string { return "icon-" + kind }

func iconIDs() []string {
	ids := []string{iconID(inputsKind), iconID(forEachIcon)}
	for _, k := range spec.Kinds {
		ids = append(ids, iconID(k))
	}
	return ids
}

var (
	// markupID is an id written out in markup, in the template or in a
	// script's HTML; one a template action or a script's value makes is
	// not.
	markupID = regexp.MustCompile(`\bid="([A-Za-z][\w-]*)"`)
	// scriptID is an id a script sets on an element it makes.
	scriptID = regexp.MustCompile(`\.id = (?:[\w.]+ = )*'([A-Za-z][\w-]*)';`)
	scripts  = regexp.MustCompile(`(?s)<script\b.*?</script>`)
)

// Every id the page's own elements take, in the template, on the live
// page or in the elements the page's scripts add, is one no looprail or
// step may take.
func TestPageIDsAreReserved(t *testing.T) {
	a := pageAssets()
	page := templateText(t, "page.html.tmpl")
	sources := map[string]string{
		"page.html.tmpl":     page,
		"selector.html.tmpl": templateText(t, "selector.html.tmpl"),
		"sprite.svg":         a.Sprite,
		"the live page":      scripts.ReplaceAllString(livePage(t), ""),
		"the page's scripts": a.JS + "\n" + a.ThemeJS + "\n" + a.LiveJS + "\n" + a.JSONJS + "\n" + a.SimpleJS,
	}
	for name, src := range sources {
		seen := map[string]bool{}
		for _, re := range []*regexp.Regexp{markupID, scriptID} {
			for _, m := range re.FindAllStringSubmatch(src, -1) {
				if !seen[m[1]] && !slices.Contains(pageIDs, m[1]) {
					t.Errorf("%s takes the id %q, which pageIDs does not reserve", name, m[1])
				}
				seen[m[1]] = true
			}
		}
	}
	taken := takenIDs(t, a.LiveJS)
	for _, id := range pageIDs {
		if !strings.HasPrefix(id, "icon-") && !slices.Contains(taken, id) {
			t.Errorf("pageIDs reserves %q, which TAKEN in live-design.ts does not", id)
		}
	}
	for _, id := range taken {
		if !slices.Contains(pageIDs, id) {
			t.Errorf("TAKEN in live-design.ts reserves %q, which pageIDs does not", id)
		}
	}
	for _, id := range []string{"theme-open", "theme-dialog", "thm-title", "runbar", "requests"} {
		// A script sets an id as an attribute, a property, or in the attrs of
		// looprail.dom.el.
		if !strings.Contains(page+a.JS+a.ThemeJS, `id="`+id+`"`) && !strings.Contains(a.JS, `.id = '`+id+`';`) && !strings.Contains(a.JS, `id: '`+id+`'`) {
			t.Errorf("the test finds no id %q on the page", id)
		}
	}
}

// takenIDs is TAKEN in live-design.ts as the live page's script holds it.
func takenIDs(t *testing.T, js string) []string {
	t.Helper()
	view := regexp.MustCompile(`const VIEW = '([^']+)';`).FindStringSubmatch(js)
	list := regexp.MustCompile(`(?s)const TAKEN = \[(.*?)\];`).FindStringSubmatch(js)
	if view == nil || list == nil {
		t.Fatal("the live page's script holds no VIEW or no TAKEN")
	}
	var ids []string
	for _, item := range strings.Split(list[1], ",") {
		item = strings.TrimSpace(item)
		switch {
		case item == "":
		case item == "VIEW":
			ids = append(ids, view[1])
		case len(item) > 2 && item[0] == '\'' && item[len(item)-1] == '\'':
			ids = append(ids, item[1:len(item)-1])
		default:
			t.Fatalf("TAKEN in live-design.ts holds %s, which is not an id", item)
		}
	}
	return ids
}
