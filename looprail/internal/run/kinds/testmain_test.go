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
func TestMain(m *testing.M) {
	os.Setenv("GORACE", strings.TrimSpace(os.Getenv("GORACE")+" atexit_sleep_ms=0"))
	os.Exit(hometest.Run(m.Run))
}
