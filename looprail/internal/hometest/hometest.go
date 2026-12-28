// Package hometest keeps a package's tests away from the developer's home
// folder, so none reads ~/.looprail/config.toml or writes beside it.
//
// A package whose tests reach code that reads HOME runs them through Run
// from its TestMain. A config from another branch, with a table this one
// does not know, would otherwise fail every such test. A test that needs a
// config of its own still sets HOME to a folder of t.TempDir().
//
// It imports nothing of looprail.
package hometest

import (
	"fmt"
	"os"
)

// Env holds the HOME that Run made. A test binary that a test starts again
// inherits it and keeps the HOME it was given, which may be a folder the
// test set for it.
const Env = "LR_TEST_HOME"

// Run calls run, usually a testing.M's Run, with HOME set to a new empty
// folder, removes the folder and returns run's code. A test binary that a
// test started again calls run with the HOME it inherited.
func Run(run func() int) int {
	if os.Getenv(Env) != "" {
		return run()
	}
	home, err := os.MkdirTemp("", "looprail-home-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	defer os.RemoveAll(home)
	os.Setenv("HOME", home)
	os.Setenv(Env, home)
	return run()
}
