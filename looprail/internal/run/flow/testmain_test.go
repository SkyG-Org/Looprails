package flow

import (
	"fmt"
	"os"
	"testing"
)

// Without an explicit AuthDir, even a run with no agents looks up the
// shared runs folder in the user's config to locate its sign-in store.
func TestMain(m *testing.M) {
	home, err := os.MkdirTemp("", "looprail-home-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Setenv("HOME", home)
	code := m.Run()
	os.RemoveAll(home)
	os.Exit(code)
}
