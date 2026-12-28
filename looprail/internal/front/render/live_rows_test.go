package render

import (
	"testing"
)

// The Line view of the live page opens each for_each stop into a row per
// item once the run reported its list, folds and filters a long list, says
// a send-back once and keeps the earlier run, and draws a looprail step's
// items as tracks that open their own lines in place, with the round
// timelines of a loop back inside an item, as testdata/checks/live-rows.ts
// checks, in jsdom.
func TestLiveRows(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-rows.ts"), "")
}

// The Line view's rail marks a gate's on_fail path unused until the gate
// sends the run back, then taken, with how often, as
// testdata/checks/live-rows-rail.ts checks in Chromium, since the rail is
// drawn from where its stops are laid out.
func TestLiveRowsRail(t *testing.T) {
	browserTest(t)
	liveScenario(t, "rows.toml", "live-rows-rail.ts", "1440,1000")
}

// A looprail step that ran more than once shows one group per loop on the
// Line view, the latest open, each openable to its rows and steps, and a
// new loop's steps wait until they start, as testdata/checks/live-loops.ts
// checks for a for_each looprail step and testdata/checks/live-loops-line.ts
// for one that runs once, in jsdom.
func TestLiveLoops(t *testing.T) {
	t.Run("rows", func(t *testing.T) {
		liveComponent(t, liveFile(t, "rows.toml", "live-loops.ts"), "")
	})
	t.Run("ship", func(t *testing.T) {
		liveComponent(t, liveFile(t, "ship.toml", "live-loops-line.ts"), "")
	})
}
