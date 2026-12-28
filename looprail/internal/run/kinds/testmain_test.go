package kinds

import (
	"os"
	"strings"
	"testing"
)

// TestMain has the test binaries the tests start again, as fake agents,
// tool servers and runners, exit at once under the race detector, which
// otherwise sleeps a second as each of them exits.
func TestMain(m *testing.M) {
	os.Setenv("GORACE", strings.TrimSpace(os.Getenv("GORACE")+" atexit_sleep_ms=0"))
	os.Exit(m.Run())
}
