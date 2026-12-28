package cli

import (
	"errors"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

// TestStatusDetachesOnASignal runs runs status as its own process on a
// run that waits for a person, in the terminal UI on a pseudo-terminal it
// controls, with --watch and with --web, sends it SIGHUP, as a closed PTY
// or a gone opener does, SIGINT, as an embedded panel that closes does, or
// SIGTERM, and checks it exits 130 and the run goes on.
func TestStatusDetachesOnASignal(t *testing.T) {
	t.Parallel()
	for _, view := range []string{"tui", "watch", "web"} {
		for _, sig := range []syscall.Signal{syscall.SIGHUP, syscall.SIGINT, syscall.SIGTERM} {
			t.Run(view+"/"+sig.String(), func(t *testing.T) {
				t.Parallel()
				_, dir := askingRunner(t)
				cmd, shown := startStatusProcess(t, view, dir)
				waitfor.WaitFor(t, "runs status to show the run", shown)
				if err := cmd.Process.Signal(sig); err != nil {
					t.Fatal(err)
				}
				if code := processExit(t, cmd); code != 130 {
					t.Errorf("runs status exit %d after %s, want 130", code, sig)
				}
				if !rundir.Running(dir) {
					t.Errorf("%s to runs status ended the run", sig)
				}
			})
		}
	}
}

// startStatusProcess starts the test binary as looprail runs status of
// the run in dir, in the terminal UI on a new pseudo-terminal that
// controls it, with --watch or with --web as view says, and gives what
// says it shows the run. The test's end kills it.
func startStatusProcess(t *testing.T, view, dir string) (*exec.Cmd, func() bool) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	args := map[string][]string{
		"tui":   {"runs", "status", dir},
		"watch": {"runs", "status", "--watch", dir},
		"web":   {"runs", "status", "--web", "--addr", "127.0.0.1:0", dir},
	}[view]
	cmd := exec.Command(self, args...)
	// COLORFGBG names the background, so the screen asks the terminal,
	// which never answers here, for none.
	cmd.Env = append(os.Environ(), asCLIEnv+"=1", "BROWSER=true", "TERM=xterm-256color", "COLORFGBG=15;0")
	stderr, screen := &lockedBuffer{}, &lockedBuffer{}
	cmd.Stderr = stderr
	shown := func() bool { return strings.Contains(stderr.String(), "following the run at") }
	if view == "watch" {
		cmd.Stdout = screen
		shown = func() bool { return strings.Contains(screen.String(), "ask") }
	}
	if view == "tui" {
		master, tty := ptytest.Open(t)
		cmd.Stdin, cmd.Stdout = tty, tty
		cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
		// Drain the screen, so the process never blocks on a full terminal.
		go func() {
			buf := make([]byte, 4096)
			for {
				n, err := master.Read(buf)
				screen.Write(buf[:n])
				if err != nil {
					return
				}
			}
		}()
		shown = func() bool { return strings.Contains(screen.String(), "ask") }
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	if view == "tui" {
		cmd.Stdin.(*os.File).Close()
	}
	t.Cleanup(func() {
		cmd.Process.Kill()
		if t.Failed() {
			t.Logf("stderr of runs status: %s", stderr.String())
		}
	})
	return cmd, shown
}

// processExit waits for cmd and gives its exit code.
func processExit(t *testing.T, cmd *exec.Cmd) int {
	t.Helper()
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return exit.ExitCode()
		}
		if err != nil {
			t.Fatal(err)
		}
		return 0
	case <-time.After(30 * time.Second):
		// SIGQUIT has the process print its goroutines on stderr.
		cmd.Process.Signal(syscall.SIGQUIT)
		<-done
		t.Fatal("runs status did not exit")
	}
	return 0
}
