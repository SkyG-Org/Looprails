package render

import "testing"

// The Line view shows what each step does with the run's state: chips on
// each stop, pips on the small nodes of the item rows, Its state buttons,
// and the trace of one entry with its bar, as testdata/checks/live-state-line.ts
// checks, in jsdom, on a run of testdata/looprails/state.toml that
// testdata/checks/live-state-run.ts sets.
func TestLiveStateOnTheLine(t *testing.T) {
	liveComponent(t, liveFile(t, "state.toml", "live-state-run.ts", "live-state-line.ts"), "", 390, 1440)
}

// What jsdom cannot say of the state on the Line, where the page is laid
// out, at a phone's width and a desktop's: a focused chip shows its focus,
// the stops a trace does not light fade, its bar fits the window, and each
// theme draws the pips and the bar apart from what is under them, as
// testdata/checks/live-state-line-layout.ts checks in Chromium.
func TestLiveStateOnTheLineInTheBrowser(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.ts", "live-state-line-layout.ts")
}

// A looprail that declares no state, and runs looprails that declare
// none, shows no chip, pip, button or bar on its Line, as
// testdata/checks/live-state-line.ts checks in jsdom.
func TestLiveStateOnTheLineOfALooprailWithNone(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-state-line.ts"), "")
}
