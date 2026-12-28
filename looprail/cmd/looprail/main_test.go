package main

import (
	"os"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// asLooprailEnv makes the test binary run main, as the looprail binary,
// whose packages it links.
const asLooprailEnv = "LR_TEST_AS_LOOPRAIL"

func TestMain(m *testing.M) {
	if os.Getenv(asLooprailEnv) != "" {
		main()
	}
	os.Exit(hometest.Run(m.Run))
}
