package render

import (
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// The Line view of the live page shows the run: each stop's state, the
// stop the run is at, its loops, a looprail step's progress and the Answer
// button, as testdata/checks/live-line.ts checks.
func TestLiveLine(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-line.ts")
}

// The live page draws the first steps of a run, and its last steps that
// nothing joins, as stacked lanes, each on one spur in the state of the
// stop it is at, with no rail above the first spur or below the last, as
// testdata/checks/live-splits.ts checks.
func TestLiveLineSplits(t *testing.T) {
	browserTest(t)
	liveScenario(t, "forks.toml", "live-splits.ts")
}

// The live page draws the five for_each steps of atlas.toml that run at
// once as lanes stacked top to bottom, each a card with a spur, a strip of
// its items and its rows under it, which stay legible in a Line column of
// 360, 600 and 720 px, and under prefers-reduced-motion nothing in them
// moves, as testdata/checks/live-lanes.ts checks.
func TestLiveLineLanes(t *testing.T) {
	browserTest(t)
	file := liveFile(t, "atlas.toml", "live-lanes.ts")
	// Each size of the browser gives the Line column the width col.
	for _, c := range []struct{ size, col string }{{"500,844", "360"}, {"990,1000", "600"}, {"1440,1000", "720"}} {
		t.Run(c.size, func(t *testing.T) {
			t.Parallel()
			browse(t, c.size, "file://"+file+"?col="+c.col)
		})
	}
	t.Run("still", func(t *testing.T) {
		t.Parallel()
		browse(t, "1440,1000", "file://"+file+"?phase=still", browsertest.ReducedMotion)
	})
}

// The live page draws the on_fail paths the plain ones leave out: a gate
// that sends its rejection on to a later step, of ahead.toml, and gates
// and on_fail steps around and inside a split, of lanes.toml, as
// testdata/checks/returns.ts checks.
func TestLiveLineReturnPaths(t *testing.T) {
	browserTest(t)
	for _, name := range []string{"ahead", "lanes"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			browse(t, "1440,1000", "file://"+liveFile(t, name+".toml", "returns.ts")+"?page="+name)
		})
	}
}
