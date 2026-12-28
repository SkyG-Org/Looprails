package kinds

import (
	"os"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// TestMain gives the tests a HOME of their own and has the test binaries they
// start again, as fake agents, tool servers and runners, exit at once under
// the race detector, which otherwise sleeps a second as each of them exits.
// It drops XDG_CACHE_HOME, so the run folders the tests make sit in that
// HOME's ~/.cache, which goes with it, and never in the real cache. A test
// binary started again keeps the XDG_CACHE_HOME its test gave it.
func TestMain(m *testing.M) {
	os.Setenv("GORACE", strings.TrimSpace(os.Getenv("GORACE")+" atexit_sleep_ms=0"))
	if os.Getenv(hometest.Env) == "" {
		os.Unsetenv("XDG_CACHE_HOME")
	}
	os.Exit(hometest.Run(m.Run))
}
