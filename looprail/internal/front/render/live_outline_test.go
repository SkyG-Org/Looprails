package render

import (
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// stepListMix is how detail.css draws the plate of a state on an entry of
// the step list: a part of the state's colour, --st, mixed into the card's.
var stepListMix = regexp.MustCompile(`^color-mix\(in srgb, var\(--st\) (\d+)%, var\(--card\)\)$`)

// The state on each entry of the step list beside a step's details, which
// live-outline.ts draws, reads at 4.5:1 or more on its plate for each of
// the six states, in light and in dark, in every style: the text is --fg,
// and the plate the state's colour, as base.css's .st-* sets --st, mixed
// into --card as detail.css says. That each entry shows its state is
// outline.component.ts's, in ts/expert/shell.
func TestTheStepListStatesRead(t *testing.T) {
	read := func(name string) []cssRule {
		b, err := assetFiles.ReadFile("assets/css/" + name)
		if err != nil {
			t.Fatal(err)
		}
		return cssRules(string(b))
	}
	decl := func(rules []cssRule, selector, prop string) string {
		for _, r := range rules {
			if r.selector != selector {
				continue
			}
			for _, d := range r.decls {
				if d[0] == prop {
					return d[1]
				}
			}
		}
		return ""
	}
	detail, base := read("detail.css"), read("base.css")
	for _, r := range detail {
		if r.selector == ".entry .st" || !strings.Contains(r.selector, ".entry .st") || strings.Contains(r.selector, "::before") {
			continue
		}
		for _, d := range r.decls {
			if d[0] == "color" || strings.HasPrefix(d[0], "background") {
				t.Errorf("detail.css's %s sets %s: %s, which this test does not read", r.selector, d[0], d[1])
			}
		}
	}
	if fg := decl(detail, ".entry .st", "color"); fg != "var(--fg)" {
		t.Fatalf("detail.css's .entry .st has the colour %q", fg)
	}
	m := stepListMix.FindStringSubmatch(decl(detail, ".entry .st", "background"))
	if m == nil {
		t.Fatalf("detail.css's .entry .st has the background %q", decl(detail, ".entry .st", "background"))
	}
	part, _ := strconv.ParseFloat(m[1], 64)
	part /= 100
	blocks := readThemeBlocks(t)
	for _, st := range []string{"pending", "running", "asking", "passed", "failed", "skipped"} {
		if got, want := decl(base, ".st-"+st, "--st"), "var(--st-"+st+")"; got != want {
			t.Fatalf("base.css's .st-%s sets --st to %q, want %s", st, got, want)
		}
		for _, s := range blocks[:11] {
			for mode, tokens := range map[string]map[string]string{"light": s.light, "dark": s.dark} {
				where := s.selector + " in " + mode
				state, card := hexColour(t, where, tokens["--st-"+st]), hexColour(t, where, tokens["--card"])
				var plate [3]float64
				for i := range plate {
					plate[i] = part*state[i] + (1-part)*card[i]
				}
				if r := contrast(hexColour(t, where, tokens["--fg"]), plate); r < 4.5 {
					t.Errorf("%s: %s in the step list reads at %.2f:1 on its plate", where, st, r)
				}
			}
		}
	}
}
