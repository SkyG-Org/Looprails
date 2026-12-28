package parity

import (
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

func TestMain(m *testing.M) { os.Exit(hometest.Run(func() int { return browsertest.Run(m) })) }
