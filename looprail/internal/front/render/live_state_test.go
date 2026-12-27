package render

import (
	"os"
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

// The live page holds the run's state views and looprailState answers
// from them and the design: what each run declares, the tree of the runs,
// what each step does with state, the history of an entry, what a run of
// a step saw at its start, and the pieces the other scripts draw, as
// testdata/live-state.js checks on a run of testdata/looprails/state.toml
// that testdata/live-state-run.js sets.
func TestLiveState(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.js", "live-state.js")
}

// A looprail that declares no state has looprailState say so, and the
// page shows nothing of it.
func TestLiveStateOfALooprailWithNone(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "ship.toml", "live-state.js")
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
