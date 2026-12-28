package optools

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/gittest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
)

// TestMain keeps every git the tests run, theirs and the tools', away from
// the repository the binary was started in, once for the whole binary, so
// the tests that run git can run in parallel. It gives the tests a HOME of
// their own, so none reads the developer's ~/.looprail/config.toml.
func TestMain(m *testing.M) {
	if err := gittest.IsolateMain(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	os.Exit(hometest.Run(m.Run))
}

// aloneEnv names, in a test binary alone starts, the one test it runs.
const aloneEnv = "OPTOOLS_TEST_ALONE"

// alone lets a test that sets the environment, as the server reads its
// secrets, its session and the PATH, run beside the parallel tests. In the
// test binary the tests run in, it marks the test parallel, runs the test
// in a test binary of its own, fails it with that binary's output when the
// test fails there or does not run, and reports false, so the test
// returns. In the binary of its own it reports true, and the test goes on,
// free to call t.Setenv.
func alone(t *testing.T) bool {
	t.Helper()
	if os.Getenv(aloneEnv) == t.Name() {
		return true
	}
	t.Parallel()
	args := []string{"-test.run=^" + regexp.QuoteMeta(t.Name()) + "$", "-test.count=1", "-test.v"}
	if d, ok := t.Deadline(); ok {
		args = append(args, "-test.timeout="+time.Until(d).String())
	}
	if testing.Short() {
		args = append(args, "-test.short")
	}
	cmd := exec.CommandContext(t.Context(), os.Args[0], args...)
	cmd.Env = append(os.Environ(), aloneEnv+"="+t.Name())
	out, err := cmd.CombinedOutput()
	if err != nil || !bytes.Contains(out, []byte("--- PASS: "+t.Name()+" ")) {
		t.Fatalf("%s in a test binary of its own: %v\n%s", t.Name(), err, out)
	}
	return false
}
