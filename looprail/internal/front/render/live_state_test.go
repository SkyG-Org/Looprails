package render

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// liveScenarioWith draws the live page of fixture with each of scripts
// from testdata, as liveFile does, and runs it in headless Chromium at a
// phone's size and a desktop's, one after another in one tab, as
// liveScenario does with one.
func liveScenarioWith(t *testing.T, fixture string, scripts ...string) {
	t.Helper()
	browsertest.Chromium(t)
	browseSizes(t, "file://"+liveFile(t, fixture, scripts...), "390,844", "1440,1000")
}

// The live page holds the run's state views and looprail.state answers
// from them and the design: what each run declares, the tree of the runs,
// what each step does with state, the history of an entry, what a run of
// a step saw at its start, and the pieces the other scripts draw, as
// testdata/checks/live-state.ts checks, in jsdom, on a run of
// testdata/looprails/state.toml that testdata/checks/live-state-run.ts
// sets.
func TestLiveState(t *testing.T) {
	liveComponent(t, liveFile(t, "state.toml", "live-state-run.ts", "live-state.ts"), "")
}

// A looprail that declares no state has looprail.state say so, and the
// page shows nothing of it, as testdata/checks/live-state.ts checks, in
// jsdom.
func TestLiveStateOfALooprailWithNone(t *testing.T) {
	liveComponent(t, liveFile(t, "ship.toml", "live-state.ts"), "")
}

// The chips of what a step does with an entry look pressable, with the
// pointer, and the state file's, which traces nothing, has a dashed
// border and the default cursor, as state.css styles them: the last of
// the rules for .lst-chip and its kind's class sets each, as they are of
// one specificity.
func TestTheStateChipsLookPressable(t *testing.T) {
	css, err := os.ReadFile("assets/css/state.css")
	if err != nil {
		t.Fatal(err)
	}
	rules := cssRules(string(css))
	for _, c := range []struct{ kind, prop, want string }{
		{"write", "cursor", "pointer"}, {"read", "cursor", "pointer"}, {"back", "cursor", "pointer"},
		{"file", "cursor", "default"}, {"file", "border-style", "dashed"}, {"back", "border-style", "dashed"},
		{"write", "border-style", "solid"},
	} {
		if got := cascaded(rules, c.prop, ".lst-chip", ".lst-chip-"+c.kind); got != c.want {
			t.Errorf("the %s chip's %s is %q, want %q", c.kind, c.prop, got, c.want)
		}
	}
}

// cascaded is the value of prop that the last rule of rules with one of
// selectors, each a lone class, sets, outside every at-rule. A border
// shorthand sets border-style to its solid, dashed or dotted word.
func cascaded(rules []cssRule, prop string, selectors ...string) string {
	got := ""
	for _, r := range rules {
		if !slices.ContainsFunc(splitCSSSelectors(r.selector), func(s string) bool { return slices.Contains(selectors, s) }) {
			continue
		}
		for _, d := range r.decls {
			switch {
			case d[0] == prop:
				got = d[1]
			case prop == "border-style" && d[0] == "border":
				for _, w := range strings.Fields(d[1]) {
					if w == "solid" || w == "dashed" || w == "dotted" {
						got = w
					}
				}
			}
		}
	}
	return got
}

// isStateSelector says whether sel names one of the pieces of state.css:
// values/chips (.lst-*), In and out (.lio-st-*), Line (.lsl-*), or the
// State view (.stview, .stv-*, body[data-mode="state"]).
func isStateSelector(sel string) bool {
	for _, want := range []string{".lst-", ".lio-st-", ".lsl-", ".stview", ".stv-", `body[data-mode="state"]`} {
		if strings.Contains(sel, want) {
			return true
		}
	}
	return false
}

// Every rule of state.css names one of the pieces the state scripts draw
// (values/chips .lst-*, In and out .lio-st-*, Line .lsl-*, and the State
// view .stview/.stv-*), so a page whose run keeps no state shows none.
func TestLiveStateStylesOnlyItsPieces(t *testing.T) {
	css, err := os.ReadFile("assets/css/state.css")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	wantPrefixes := []string{".lst-", ".lio-st-", ".lsl-", ".stv-"}
	for _, r := range cssRules(string(css)) {
		if strings.HasPrefix(r.selector, "@keyframes ") {
			continue
		}
		for _, full := range splitCSSSelectors(r.selector) {
			sel := full
			if i := strings.LastIndex(sel, " / "); i >= 0 {
				sel = sel[i+3:]
			}
			for _, p := range wantPrefixes {
				if strings.Contains(sel, p) {
					seen[p] = true
				}
			}
			if !isStateSelector(sel) {
				t.Errorf("state.css styles %q, which is none of its pieces", sel)
			}
		}
	}
	for _, p := range wantPrefixes {
		if !seen[p] {
			t.Errorf("state.css holds no %s rule", p)
		}
	}
}
