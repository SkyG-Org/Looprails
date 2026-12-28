package userconfig

import (
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// TestMain gives the tests a HOME of their own, so none reads the
// developer's ~/.looprail/config.toml.
func TestMain(m *testing.M) { os.Exit(hometest.Run(m.Run)) }
