package render

import "testing"

// In and out has a State part for a looprail that declares state: what
// each run of a step saw at its start and changed, an item of a for_each
// step, a start state whose file is gone, the part following the run, and
// a looprail step and its item with the state of their runs and Open in
// State, as testdata/checks/live-state-io.ts checks, in jsdom, on
// state.toml at a phone's width and a desktop's.
func TestLiveStateIO(t *testing.T) {
	liveComponent(t, liveFile(t, "state.toml", "live-state-run.ts", "live-state-io.ts"), "", 390, 1440)
}

// The State part keeps its text readable in both themes and never
// overflows its modal, which only a browser that lays the page out can
// say: testdata/checks/live-state-io-legible.ts runs on state.toml in
// headless Chromium at a phone's size, where the modal is narrowest, and
// checks the contrast and the width of fix's part and of ticket's.
func TestLiveStateIOIsLegibleInEachTheme(t *testing.T) {
	browserTest(t)
	browse(t, "390,844", "file://"+liveFile(t, "state.toml", "live-state-run.ts", "live-state-io-legible.ts"))
}

// An agent step that changes state shows what it saw and changed as a
// shell step does: fix of state.toml, made an agent step by ?agent, as
// testdata/checks/live-state-io.ts checks, in jsdom.
func TestLiveStateIOOfAnAgentStep(t *testing.T) {
	liveComponent(t, liveFile(t, "state.toml", "live-state-run.ts", "live-state-io.ts"), "?agent", 390, 1440)
}

// A looprail with no state, running none that has, shows no State part,
// as testdata/checks/live-state-io.ts checks, in jsdom.
func TestLiveStateIOOfALooprailWithNone(t *testing.T) {
	liveComponent(t, liveFile(t, "ship.toml", "live-state-io.ts"), "")
}
