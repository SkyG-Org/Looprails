package render

import "testing"

// What of the run's operator and its title on the live page needs a real
// browser: the title is the larger text, with the looprail's name under
// it; on a desktop the failure modal shows the operator's column beside
// the evidence, and the Ask Operator view scrolls on its own, as
// testdata/checks/live-opwork.ts checks. What the page shows of the operator and
// the title, and what it posts, are TestLiveComponents' in jsdom:
// ../ts/expert/op/op.component.ts and ../ts/expert/shell/retitle.component.ts.
func TestLiveOperatorLayout(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-opwork.ts")
}
