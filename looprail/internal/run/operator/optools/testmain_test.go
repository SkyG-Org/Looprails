package optools

import (
	"fmt"
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/gittest"
)

// TestMain keeps every git the tests run, theirs and the tools', away from
// the repository the binary was started in, once for the whole binary, so
// the tests that run git can run in parallel.
func TestMain(m *testing.M) {
	if err := gittest.IsolateMain(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	os.Exit(m.Run())
}
