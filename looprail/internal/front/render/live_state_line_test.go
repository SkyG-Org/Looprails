package render

import "testing"

// The Line view shows what each step does with the run's state: chips on
// each stop, pips on the small nodes of the item rows, Its state buttons,
// and the trace of one entry with its bar, as testdata/live-state-line.ts
// checks on a run of testdata/looprails/state.toml that
// testdata/live-state-run.js sets.
func TestLiveStateOnTheLine(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.js", "live-state-line.ts")
}

// A looprail that declares no state, and runs looprails that declare
// none, shows no chip, pip, button or bar on its Line.
func TestLiveStateOnTheLineOfALooprailWithNone(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "rows.toml", "live-state-line.ts")
}
