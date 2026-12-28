package runner

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
)

// TestMain keeps telemetry off, and the runs of tests that do not pick
// their own folder, and their temp folders, out of the source tree and the
// developer's cache. Kind limits use slots under HOME.
func TestMain(m *testing.M) {
	os.Setenv(telemetry.EnvTelemetry, "off")
	dir, err := os.MkdirTemp("", "looprail-runs-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	// HOME is a folder of its own, so nothing a test writes under it lands
	// among the runs.
	home, err := os.MkdirTemp(dir, "home-")
	if err != nil {
		os.RemoveAll(dir)
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Setenv("HOME", home)
	os.Setenv(rundir.RunDirEnv, dir)
	os.Setenv("XDG_CACHE_HOME", filepath.Join(dir, "cache"))
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}
