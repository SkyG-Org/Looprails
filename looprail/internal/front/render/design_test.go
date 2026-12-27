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
			for _, sel := range splitCSSSelectors(r.selector) {
				if prev, ok := seen[sel]; ok && prev != file {
					t.Errorf("selector %q is duplicated across %s and %s", sel, prev, file)
				}
				seen[sel] = file
			}
		}
	}
	// Sanity-check that comma-separated selector lists are split outside
	// functional pseudo-classes like :is(...).
	if got, want := splitCSSSelectors(".thm :is(select, button):focus-visible, .theme-open:focus-visible"),
		[]string{".thm :is(select, button):focus-visible", ".theme-open:focus-visible"}; !slices.Equal(got, want) {
		t.Errorf("splitCSSSelectors = %v, want %v", got, want)
	}
}

// splitCSSSelectors splits a selector (preserving any at-rule " / " prefix
// from cssRules) on top-level commas outside parentheses and brackets.
func splitCSSSelectors(sel string) []string {
	prefix, list := "", sel
	if i := strings.LastIndex(sel, " / "); i >= 0 {
		prefix, list = sel[:i+3], sel[i+3:]
	}
	var out []string
	depth, start := 0, 0
	for i := 0; i < len(list); i++ {
		switch list[i] {
		case '(', '[':
			depth++
		case ')', ']':
			if depth > 0 {
				depth--
			}
		case ',':
			if depth == 0 {
				if s := strings.TrimSpace(list[start:i]); s != "" {
					out = append(out, prefix+s)
				}
				start = i + 1
			}
		}
	}
	if s := strings.TrimSpace(list[start:]); s != "" {
		out = append(out, prefix+s)
	}
	return out
}

// stripJTVarFallbacks removes every balanced var(--jt-<name>, <fallback>)
// expression from css, leaving all other var() calls and bare values intact.
func stripJTVarFallbacks(css string) string {
	var b strings.Builder
	jtStart := regexp.MustCompile(`var\(--jt-[a-z0-9-]+\s*,`)
	for len(css) > 0 {
		loc := jtStart.FindStringIndex(css)
		if loc == nil {
			b.WriteString(css)
			break
		}
		b.WriteString(css[:loc[0]])
		depth := 0
		end := -1
		for i := loc[0] + len("var"); i < len(css); i++ {
			switch css[i] {
			case '(':
				depth++
			case ')':
				depth--
				if depth == 0 {
					end = i + 1
				}
			}
			if end >= 0 {
				break
			}
		}
		if end < 0 {
			b.WriteString(css[loc[0]:])
			break
		}
		css = css[end:]
	}
	return b.String()
}

// json.css references --jt-* tokens with var(--jt-..., fallback) defaults
// (including a dark-mode fallback block for standalone hosts such as the MCP
// app) and contains no hardcoded hex literals outside var(--jt-..., ...) fallbacks.
func TestJSONStyleHasNoHardcodedPaletteHexOutsideFallbacks(t *testing.T) {
	raw := cssComment.ReplaceAllString(string(JSONStyle()), "")
	if !strings.Contains(raw, "@media (prefers-color-scheme: dark)") {
		t.Error("json.css lacks a @media (prefers-color-scheme: dark) fallback block for standalone hosts")
	}
	stripped := stripJTVarFallbacks(raw)
	if m := regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b`).FindAllString(stripped, -1); len(m) > 0 {
		t.Errorf("json.css contains hardcoded hex literals outside var(--jt-..., ...) fallbacks: %v", m)
	}
	// Sanity-check that a non---jt-* hex fallback is caught by the check.
	if m := regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b`).FindString(stripJTVarFallbacks(`color: var(--bg, #fbeed6)`)); m != "#fbeed6" {
		t.Errorf("stripJTVarFallbacks hid non---jt-* hex fallback: got %q", m)
	}
}

// extractSection stops at its end marker so rules appended later never leak
// into Tokens() or HeaderStyle().
func TestExtractSectionIsBounded(t *testing.T) {
	sample := ".before { color: red }\n/* start: part (note) */\n.inside { color: green }\n/* end: part */\n.after { color: blue }\n"
	if got := extractSection("sample.css", sample, "part"); got != ".inside { color: green }" {
		t.Errorf("extractSection = %q, want %q", got, ".inside { color: green }")
	}
	hdr := string(HeaderStyle())
	if !strings.Contains(hdr, ".pageswitch {") {
		t.Error("HeaderStyle() lacks .pageswitch")
	}
	for _, leak := range []string{".wflist", ".lrpick", ".setup"} {
		if strings.Contains(hdr, leak) {
			t.Errorf("HeaderStyle() leaked %s from page.css", leak)
		}
	}
}
