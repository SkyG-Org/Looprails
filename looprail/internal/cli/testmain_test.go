package cli

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/runner"
	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry/telemetrytest"
)

// asCLIEnv makes the test binary the looprail command itself, as main is,
// so a run that re-executes os.Executable() reaches the command line again.
const asCLIEnv = "LR_TEST_AS_CLI"

// waitExitEnv makes the test binary run as the CLI wait for telemetry's
// sender before it exits, which looprail never does: a test sets it to prove
// it would catch an exit that waits.
const waitExitEnv = "LR_TEST_TELEMETRY_WAIT_EXIT"

// deafRunnerEnv makes the test binary a runner that holds run.lock in the
// folder it names and takes no reply and no SIGINT or SIGTERM, so only a
// SIGKILL ends it.
const deafRunnerEnv = "LR_TEST_DEAF_RUNNER"

func deafRunner(dir string) {
	signal.Ignore(os.Interrupt, syscall.SIGTERM)
	if _, err := rundir.ClaimRun(dir); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	fmt.Println("ready")
	for {
		time.Sleep(time.Hour)
	}
}

// runDirOwnedEnv holds the runs folder the top-level test process made. A test
// binary that a test starts again reuses the folder in LOOPRAIL_RUN_DIR only
// when this marker holds the same path, so a folder set from outside is never
// shared between packages.
const runDirOwnedEnv = "LR_TEST_RUN_DIR_OWNED"

// TestMain is the runner when a run --std starts the test binary as it, as
// it starts looprail. It keeps the runs of tests that do not pick their own
// folder out of the source tree. The top-level test process always makes its
// own runs folder and marks it with runDirOwnedEnv, even when LOOPRAIL_RUN_DIR
// is set from outside. A test binary that an MCP test starts again finds the
// marker equal to the folder it inherited and reuses it, so only the process
// that made the folder removes it.
// Telemetry stays off unless a test turns it on with telemetrytest, and so
// does it in a test binary that test starts again.
func TestMain(m *testing.M) {
	if dir := os.Getenv(deafRunnerEnv); dir != "" {
		deafRunner(dir)
	}
	if os.Getenv(asCLIEnv) != "" || len(os.Args) > 1 && os.Args[1] == runner.Command {
		telemetrytest.ApplyEnv()
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		code := Run(ctx, os.Args[1:], os.Stdin, os.Stdout, os.Stderr)
		stop()
		if os.Getenv(waitExitEnv) != "" {
			telemetry.WaitForTest()
		}
		os.Exit(code)
	}
	if os.Getenv(telemetrytest.VersionEnv) == "" {
		os.Setenv(telemetry.EnvTelemetry, "off")
	} else {
		telemetrytest.ApplyEnv()
	}
	if dir := os.Getenv(rundir.RunDirEnv); dir != "" && os.Getenv(runDirOwnedEnv) == dir {
		os.Exit(browsertest.Run(m))
	}
	dir, err := os.MkdirTemp("", "looprail-runs-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	home, err := os.MkdirTemp(dir, "home-")
	if err != nil {
		os.RemoveAll(dir)
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Setenv("HOME", home)
	os.Setenv(rundir.RunDirEnv, dir)
	os.Setenv(runDirOwnedEnv, dir)
	// A run's temp folders go under the cache, never the developer's own.
	os.Setenv("XDG_CACHE_HOME", filepath.Join(dir, "cache"))
	code := browsertest.Run(m)
	os.RemoveAll(dir)
	os.Exit(code)
}

// TestMainIgnoresOuterHome starts the test binary again with HOME holding a
// config.toml that breaks every command reading it, as one from another
// branch does. The child proves the config breaks `config list` when read,
// then that its own tests never read it: TestMain gave them a HOME of their
// own under its runs folder. The child clears runDirOwnedEnv so it takes the
// top-level path of TestMain, as `go test` started from a shell does.
func TestMainIgnoresOuterHome(t *testing.T) {
	t.Parallel()
	const outer = "LR_TEST_OUTER_HOME"
	if home := os.Getenv(outer); home != "" {
		var out, errOut bytes.Buffer
		env := environ{vars: append(os.Environ(), "HOME="+home), wd: t.TempDir()}
		if code := dispatch(context.Background(), env, []string{"config", "list"}, strings.NewReader(""), &out, &errOut, &telemetry.CommandEvent{}); code == 0 {
			t.Fatalf("config list read the outer config and exited 0: %s", out.String())
		}
		got, err := filepath.Rel(os.Getenv(rundir.RunDirEnv), os.Getenv("HOME"))
		if err != nil || !filepath.IsLocal(got) {
			t.Fatalf("HOME %q is not under the runs folder TestMain made, %q", os.Getenv("HOME"), os.Getenv(rundir.RunDirEnv))
		}
		if code, _, stderr := runCLI(t, "config", "list"); code != 0 {
			t.Fatalf("config list exited %d under the isolated HOME: %s", code, stderr)
		}
		return
	}
	for _, c := range []struct{ name, config string }{
		{"invalid TOML", "[invalid"},
		{"unknown table", "[install]\nharnesses = [\"claude\"]\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			home := t.TempDir()
			writeUserConfig(t, home, c.config)
			cmd := exec.Command(os.Args[0], "-test.run=^"+t.Name()[:strings.IndexByte(t.Name(), '/')]+"$")
			cmd.Env = append(os.Environ(), runDirOwnedEnv+"=", "HOME="+home, outer+"="+home)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("%v: %s", err, out)
			}
		})
	}
}
