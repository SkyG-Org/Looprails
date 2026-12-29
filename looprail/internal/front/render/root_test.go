package render

import (
	"regexp"
	"strings"
	"testing"
)

// ownGlobal finds a global a page's script defines beside the root,
// looprail: one it sets on window, globalThis or self, such as the aliases
// each script set before #930 put every one under the root, or one it
// declares at the top of a script, which the browser also puts on window.
// The root itself, looprail and its namespaces, is no match.
var ownGlobal = regexp.MustCompile(`(?m)\b(?:window|globalThis|self)\s*(?:\.\s*|\[\s*['"])[Ll]ooprail[\w$]|\b[Ll]ooprailKit\b|^(?:var|let|const|function|class)\s+[Ll]ooprail[\w$]+`)

// inlineScript is a script a page carries in its own text, not data such
// as its step data, whose script tag has a type.
var inlineScript = regexp.MustCompile(`(?s)<script>(.*?)</script>`)

// The live page, alone and as run --web serves it, defines no global of
// the page's own but the root, looprail: every script puts what it shares
// in a namespace under it.
func TestPagesDefineNoGlobalButTheRoot(t *testing.T) {
	served, err := LiveServed("")
	if err != nil {
		t.Fatal(err)
	}
	pages := map[string]string{"live": livePage(t), "served": string(served)}
	for name, page := range pages {
		scripts := inlineScript.FindAllStringSubmatch(page, -1)
		if len(scripts) == 0 {
			t.Fatalf("the %s page carries no script", name)
		}
		for _, s := range scripts {
			if found := ownGlobal.FindString(s[1]); found != "" {
				t.Errorf("a script of the %s page defines a global of its own: %s", name, found)
			}
		}
		if !strings.Contains(page, "var looprail;") {
			t.Errorf("the %s page has no root looprail", name)
		}
	}
	// The check finds a script that sets one, or declares one.
	for _, own := range []string{"window.looprailMine = {};", "window['looprailMine'] = 1;", "globalThis.LooprailKit = kit;", "var looprailMine = 1;", "function looprailMine() {}"} {
		if !ownGlobal.MatchString(pageAssets().JS + "\n" + own + "\n") {
			t.Errorf("the check passes a script that runs %s", own)
		}
	}
}
