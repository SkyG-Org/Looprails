package render

import (
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// The shell of the live page's modals, looprail.modal, at a phone's size
// and a desktop's, in what only a browser lays out and focuses: focus in
// and back, Tab kept in, the page behind still, the sizes, the foot in
// view, the body that scrolls, busy moving focus, and the queue and the
// free callback once a dialog that is not the shell's closes, as
// testdata/checks/live-modal.ts checks. The rest is
// ts/expert/shell/modal.component.ts's.
func TestLiveModal(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.ts", "live-modal.ts")
}

// modalTint is how modal.css tints a sheet's head: a part of its edge's
// colour, --lm-edge, mixed into the card's.
var modalTint = regexp.MustCompile(`^color-mix\(in srgb, var\(--lm-edge\) (\d+)%, var\(--card\)\)$`)

// The tint of a modal of the shell colours its top edge and its head, in
// both themes, as modal.css says: the sheet's top edge is --lm-edge, which
// each tint sets to its colour, fail red, ask amber, out green and io the
// accent, as the accent is by default, and the head a part of it mixed
// into the card, which so differs from the card's own colour; and the edge
// of an ask is not one colour in light and in dark.
func TestTheModalTintsColourTheEdgeAndTheHead(t *testing.T) {
	css, err := assetFiles.ReadFile("assets/css/modal.css")
	if err != nil {
		t.Fatal(err)
	}
	rules := cssRules(string(css))
	decl := func(selector, prop string) string {
		v := ""
		for _, r := range rules {
			if r.selector != selector {
				continue
			}
			for _, d := range r.decls {
				if d[0] == prop {
					v = d[1]
				}
			}
		}
		return v
	}
	edges := 0
	for _, r := range rules {
		at := strings.Split(r.selector, " / ")
		if at[len(at)-1] != ".lm-sheet" {
			continue
		}
		for _, d := range r.decls {
			if d[0] == "border-top" || d[0] == "border-top-color" {
				edges++
				if !strings.HasSuffix(d[1], "var(--lm-edge)") {
					t.Errorf("modal.css's %s draws the top edge %s", r.selector, d[1])
				}
			}
		}
	}
	if edges == 0 {
		t.Error("modal.css draws no top edge of .lm-sheet")
	}
	if got := decl(".lm-head", "background"); got != "var(--lm-tint)" {
		t.Errorf("modal.css's .lm-head has the background %q", got)
	}
	m := modalTint.FindStringSubmatch(decl(".lm-sheet", "--lm-tint"))
	if m == nil {
		t.Fatalf("modal.css's .lm-sheet has the tint %q", decl(".lm-sheet", "--lm-tint"))
	}
	part, _ := strconv.ParseFloat(m[1], 64)
	part /= 100
	root := readThemeBlocks(t)[0]
	for tint, token := range map[string]string{"": "--accent", "fail": "--st-failed", "ask": "--st-asking", "out": "--st-running", "io": "--accent"} {
		sel := ".lm-sheet"
		if tint != "" {
			sel = `.lm-ov[data-tint="` + tint + `"] > .lm-sheet`
		}
		if got := decl(sel, "--lm-edge"); got != "var("+token+")" {
			t.Errorf("modal.css's %s sets --lm-edge to %q, want var(%s)", sel, got, token)
			continue
		}
		for mode, tokens := range map[string]map[string]string{"light": root.light, "dark": root.dark} {
			where := sel + " in " + mode
			edge, card := hexColour(t, where, tokens[token]), hexColour(t, where, tokens["--card"])
			same := true
			for i := range edge {
				same = same && channel8(part*edge[i]+(1-part)*card[i]) == channel8(card[i])
			}
			if same {
				t.Errorf("%s: the head's tint is the card's colour", where)
			}
		}
	}
	if root.light["--st-asking"] == root.dark["--st-asking"] {
		t.Errorf("the edge of an ask is %s in both themes", root.light["--st-asking"])
	}
}

// channel8 is the 8-bit value of c, a channel from 0 to 1, as a browser
// paints it.
func channel8(c float64) int { return int(c*255 + 0.5) }
