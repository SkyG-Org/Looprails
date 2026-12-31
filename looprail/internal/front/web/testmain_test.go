package web

import (
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// TestMain gives the tests a HOME of their own, so none reads the
// developer's ~/.looprail/config.toml, and stops the browser the page
// tests opened.
func TestMain(m *testing.M) { os.Exit(hometest.Run(func() int { return browsertest.Run(m) })) }
