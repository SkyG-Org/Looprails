package render

import (
	"os"
	"strings"
	"testing"
)

// The Line view shows what each step does with the run's state: chips on
// each stop, pips on the small nodes of the item rows, Its state buttons,
// and the trace of one entry with its bar, as testdata/live-state-line.js
// checks on a run of testdata/looprails/state.toml that
// testdata/live-state-run.js sets.
func TestLiveStateOnTheLine(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.js", "live-state-line.js")
}

// A looprail that declares no state, and runs looprails that declare
// none, shows no chip, pip, button or bar on its Line.
func TestLiveStateOnTheLineOfALooprailWithNone(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "rows.toml", "live-state-line.js")
}

// state.css carries the .lsl-* rules for live-state-line.js, and every
// rule in state.css scopes to state pieces.
func TestLiveStateLineStylesOnlyItsPieces(t *testing.T) {
	css, err := os.ReadFile("assets/css/state.css")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range cssRules(string(css)) {
		if strings.HasPrefix(r.selector, "@keyframes ") {
			continue
		}
		selPart := r.selector
		if i := strings.LastIndex(selPart, " / "); i >= 0 {
			selPart = selPart[i+3:]
		}
		for sel := range strings.SplitSeq(selPart, ",") {
			sel = strings.TrimSpace(sel)
			if strings.Contains(sel, ".lsl-") {
				found = true
			}
			if !isStateSelector(sel) {
				t.Errorf("state.css styles %q, which is none of its pieces", sel)
			}
		}
	}
	if !found {
		t.Fatal("state.css holds no .lsl- rule")
	}
}
