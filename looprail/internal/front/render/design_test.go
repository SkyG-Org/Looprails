package render

import (
	"io/fs"
	"maps"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The live scripts load live.js, then live-answer.js, which the scripts
// that answer a request read as they load, then the rest by name: a new
// script whose name sorts before live-answer.js still loads after it.
func TestTheLiveScriptsLoadInTheirOrder(t *testing.T) {
	names := []string{"page.js", "live-zone.js", "live-answer.js", "live-alert.js", "live.js", "kit.js"}
	got := liveNames(names, liveHead...)
	want := []string{"live.js", "live-answer.js", "live-alert.js", "live-zone.js"}
	if !slices.Equal(got, want) {
		t.Errorf("liveNames = %v, want %v", got, want)
	}
}

// The Simple page carries its live scripts in the live page's order.
func TestTheSimplePageCarriesItsLiveScriptsInTheLiveOrder(t *testing.T) {
	order := liveNames(slices.Collect(maps.Keys(scriptPaths())), liveHead...)
	at := 0
	for _, name := range simpleScripts {
		i := slices.Index(order[at:], name)
		if i < 0 {
			t.Fatalf("simpleScripts has %s out of the live order %v", name, order)
		}
		at += i + 1
	}
}

// Shared CSS exports return non-empty CSS, assets/css/ stays consolidated to
// at most 12 files, and tokens.css, base.css and theme-dialog.css share no
// duplicate selectors.
func TestSharedStyleExportsAndCoreDeduplication(t *testing.T) {
	entries, err := fs.ReadDir(assetFiles, "assets/css")
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".css") {
			names = append(names, e.Name())
		}
	}
	if len(names) > 12 {
		t.Errorf("assets/css/ has %d .css files (want at most 12): %v", len(names), names)
	}
	for _, req := range []string{"tokens.css", "base.css", "theme-dialog.css", "json.css"} {
		if !slices.Contains(names, req) {
			t.Errorf("assets/css/ lacks %s", req)
		}
	}
	exports := map[string]string{
		"Tokens":           string(Tokens()),
		"BaseStyle":        BaseStyle(),
		"ThemeDialogStyle": ThemeDialogStyle(),
		"DetailStyle":      DetailStyle(),
	}
	for name, css := range exports {
		if strings.TrimSpace(css) == "" {
			t.Errorf("%s() returned empty CSS", name)
		}
	}
	tokensFile, err := assetFiles.ReadFile("assets/css/tokens.css")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(exports["Tokens"], string(tokensFile)) {
		t.Error("Tokens() does not contain full tokens.css content")
	}

	seen := map[string]string{}
	for _, file := range []string{"tokens.css", "base.css", "theme-dialog.css"} {
		b, err := assetFiles.ReadFile("assets/css/" + file)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range cssRules(string(b)) {
			if prev, ok := seen[r.selector]; ok && prev != file {
				t.Errorf("selector %q is duplicated across %s and %s", r.selector, prev, file)
			}
			seen[r.selector] = file
		}
	}
}

// json.css references --jt-* tokens with var(--jt-..., fallback) defaults
// instead of defining hardcoded autumn palette hex literals at the top level.
func TestJSONStyleHasNoHardcodedPaletteHexOutsideFallbacks(t *testing.T) {
	css := cssComment.ReplaceAllString(string(JSONStyle()), "")
	// Strip var(--..., ...) fallback arguments before scanning for hex colours.
	varRe := regexp.MustCompile(`var\(--[a-z0-9-]+\s*,\s*[^()]+\)`)
	for stripped := varRe.ReplaceAllString(css, ""); stripped != css; stripped = varRe.ReplaceAllString(css, "") {
		css = stripped
	}
	if m := regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b`).FindAllString(css, -1); len(m) > 0 {
		t.Errorf("json.css contains hardcoded hex literals outside var() fallbacks: %v", m)
	}
}
