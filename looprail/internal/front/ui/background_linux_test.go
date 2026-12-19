package ui

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
)

// newProcessEnv makes TestNewBackgroundProcess make an Out of stdout in a
// process of its own, with New or, when it is "screen", NewScreen: termenv
// queries only the terminal that controls its process, which a test's
// process cannot take.
const newProcessEnv = "LR_TEST_NEW_BACKGROUND"

// TestNewBackgroundProcess is the process the tests below start. It makes
// the Out of stdout, as a command or a screen does, and writes on stderr
// its profile and whether it took the background for light.
func TestNewBackgroundProcess(t *testing.T) {
	how := os.Getenv(newProcessEnv)
	if how == "" {
		t.Skip("run by the background tests")
	}
	o := New(os.Stdout, os.Getenv)
	if how == "screen" {
		o = NewScreen(os.Stdout, os.Getenv)
	}
	fmt.Fprintf(os.Stderr, "profile=%d light=%t\n", o.Profile, o.Light)
	os.Exit(0)
}

// startNew starts TestNewBackgroundProcess, with how New or screen, on a
// new pseudo-terminal that controls it, as a shell's command, under env,
// and returns the terminal's controlling end and what the process says on
// stderr once it ends.
func startNew(t *testing.T, how string, env ...string) (master *os.File, said func() string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	master, pty := ptytest.Open(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, self, "-test.run=^TestNewBackgroundProcess$")
	cmd.Env = slices.DeleteFunc(os.Environ(), func(v string) bool {
		for _, name := range []string{"CI", "COLORFGBG", "NO_COLOR", "FORCE_COLOR", "CLICOLOR", "COLORTERM", "TERM"} {
			if strings.HasPrefix(v, name+"=") {
				return true
			}
		}
		return false
	})
	cmd.Env = append(cmd.Env, append([]string{newProcessEnv + "=" + how, "TERM=xterm-256color"}, env...)...)
	var stderr bytes.Buffer
	cmd.Stdin, cmd.Stdout, cmd.Stderr = pty, pty, &stderr
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	pty.Close()
	return master, func() string {
		if err := cmd.Wait(); err != nil {
			t.Fatalf("the process: %v: %s", err, stderr.String())
		}
		return strings.TrimSpace(stderr.String())
	}
}

// A screen on a light terminal which sets no COLORFGBG asks the terminal,
// and takes the palette's light shades.
func TestNewScreenAsksTheTerminalForItsBackground(t *testing.T) {
	master, said := startNew(t, "screen", "COLORTERM=truecolor")
	query := ptytest.ReadUntil(t, master, "\x1b[6n")
	if !strings.Contains(query, "\x1b]11;?") {
		t.Fatalf("the terminal got %q, not the background query", query)
	}
	// A white background, then the cursor position the query also asks.
	if _, err := io.WriteString(master, "\x1b]11;rgb:ffff/ffff/ffff\x1b\\\x1b[1;1R"); err != nil {
		t.Fatal(err)
	}
	if got, want := said(), fmt.Sprintf("profile=%d light=true", TrueColor); got != want {
		t.Errorf("after a white background the process said %q, want %s", got, want)
	}
}

// A command never asks the terminal. It draws the palette on the
// background COLORFGBG names, and the terminal's own sixteen colours when
// COLORFGBG names none.
func TestNewAsksTheTerminalNothing(t *testing.T) {
	for _, tc := range []struct {
		name string
		env  []string
		want string
	}{
		{"COLORFGBG light", []string{"COLORTERM=truecolor", "COLORFGBG=0;15"}, fmt.Sprintf("profile=%d light=true", TrueColor)},
		{"COLORFGBG dark", []string{"COLORTERM=truecolor", "COLORFGBG=15;0"}, fmt.Sprintf("profile=%d light=false", TrueColor)},
		{"no COLORFGBG", []string{"COLORTERM=truecolor"}, fmt.Sprintf("profile=%d light=false", ANSI)},
		{"no COLORFGBG, 256 colours", []string{"TERM=xterm-256color"}, fmt.Sprintf("profile=%d light=false", ANSI)},
		{"NO_COLOR", []string{"COLORTERM=truecolor", "NO_COLOR=1"}, fmt.Sprintf("profile=%d light=false", ANSI)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			master, said := startNew(t, "new", tc.env...)
			start := time.Now()
			got := said()
			if took := time.Since(start); took > time.Second {
				t.Errorf("the process took %v", took)
			}
			if got != tc.want {
				t.Errorf("the process said %q, want %s", got, tc.want)
			}
			// Only the ended process held the terminal end, so this read ends.
			written, _ := io.ReadAll(master)
			if bytes.Contains(written, []byte("\x1b]")) || bytes.Contains(written, []byte("\x1b[6n")) {
				t.Errorf("the terminal got a query: %q", written)
			}
		})
	}
}
