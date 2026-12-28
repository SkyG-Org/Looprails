package hometest

import (
	"os"
	"testing"
)

// Run gives the tests a new empty HOME, which it removes once they end, and
// a test binary started again keeps the HOME it inherits.
func TestRun(t *testing.T) {
	outer := t.TempDir()
	t.Setenv("HOME", outer)
	t.Setenv(Env, "")
	os.Unsetenv(Env)
	var home string
	if code := Run(func() int {
		home = os.Getenv("HOME")
		entries, err := os.ReadDir(home)
		if home == outer || os.Getenv(Env) != home || err != nil || len(entries) != 0 {
			t.Errorf("HOME %q, %s %q, entries %v, %v; want a new empty folder", home, Env, os.Getenv(Env), entries, err)
		}
		return 3
	}); code != 3 {
		t.Errorf("code %d, want run's 3", code)
	}
	if _, err := os.Stat(home); !os.IsNotExist(err) {
		t.Errorf("%s is still there: %v", home, err)
	}

	given := t.TempDir()
	t.Setenv("HOME", given)
	t.Setenv(Env, outer)
	Run(func() int {
		if got := os.Getenv("HOME"); got != given {
			t.Errorf("a test binary started again has HOME %q, want the inherited %q", got, given)
		}
		return 0
	})
}
