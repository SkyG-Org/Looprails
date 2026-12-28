package flow

import (
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// TestMain gives the tests a HOME of their own. Without an explicit AuthDir,
// even a run with no agents looks up the shared runs folder in the user's
// config to locate its sign-in store.
func TestMain(m *testing.M) { os.Exit(hometest.Run(m.Run)) }
