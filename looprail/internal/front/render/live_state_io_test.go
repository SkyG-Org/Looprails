package render

import "testing"

// stateIOScenario draws the live page of fixture with scripts, as liveFile
// does, and runs it in headless Chromium at a phone's size, the 820px of a
// small laptop and a desktop's, with query in its address.
func stateIOScenario(t *testing.T, fixture, query string, scripts ...string) {
	t.Helper()
	file := liveFile(t, fixture, scripts...)
	for _, size := range []string{"390,844", "820,1000", "1440,1000"} {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, "file://"+file+query)
		})
	}
}

// In and out has a State part for a looprail that declares state: what
// each run of a step saw at its start and changed, an item of a for_each
// step, a start state whose file is gone, the part following the run, and
// a looprail step and its item with the state of their runs and Open in
// State, as testdata/live-state-io.js checks on state.toml.
func TestLiveStateIO(t *testing.T) {
	browserTest(t)
	stateIOScenario(t, "state.toml", "", "live-state-run.js", "live-state-io.js")
}

// An agent step that changes state shows what it saw and changed as a
// shell step does: fix of state.toml, made an agent step by ?agent.
func TestLiveStateIOOfAnAgentStep(t *testing.T) {
	browserTest(t)
	stateIOScenario(t, "state.toml", "?agent", "live-state-run.js", "live-state-io.js")
}

// A looprail with no state, running none that has, shows no State part.
func TestLiveStateIOOfALooprailWithNone(t *testing.T) {
	browserTest(t)
	stateIOScenario(t, "ship.toml", "", "live-state-io.js")
}
