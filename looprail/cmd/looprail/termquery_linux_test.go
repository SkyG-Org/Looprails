package main

import (
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
)

// asLooprailEnv makes the test binary run main, as the looprail binary,
// whose packages it links.
const asLooprailEnv = "LR_TEST_AS_LOOPRAIL"

func TestMain(m *testing.M) {
	if os.Getenv(asLooprailEnv) != "" {
		main()
	}
	os.Exit(m.Run())
}

// A command that draws no screen writes no terminal query at startup, as
// bubbletea's init did through lipgloss: on a terminal that never answers
// each one waited for termenv's OSCTimeout.
func TestCommandsSendNoTerminalQuery(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	for _, args := range [][]string{{"version"}, {"help"}, {"nosuchcommand"}, {"__complete", ""}} {
		master, pty := ptytest.Open(t)
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		cmd := exec.CommandContext(ctx, self, args...)
		cmd.Env = append(os.Environ(), asLooprailEnv+"=1", "TERM=xterm-256color", "HOME="+home, telemetry.EnvTelemetry+"=off")
		cmd.Stdin, cmd.Stdout, cmd.Stderr = pty, pty, pty
		// The terminal is the child's own, with it in the foreground, as in
		// a shell: termenv queries no terminal it does not control.
		cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
		start := time.Now()
		if err := cmd.Start(); err != nil {
			cancel()
			t.Fatal(err)
		}
		// Only the child holds the terminal end now, so the read below ends
		// once it exits.
		pty.Close()
		written := make(chan []byte, 1)
		go func() {
			var b bytes.Buffer
			io.Copy(&b, master)
			written <- b.Bytes()
		}()
		cmd.Wait()
		took := time.Since(start)
		cancel()
		out := <-written
		for _, query := range []string{"\x1b]", "\x1b[6n"} {
			if bytes.Contains(out, []byte(query)) {
				t.Errorf("looprail %q wrote the terminal query %q: %q", args, query, out)
			}
		}
		if took > time.Second {
			t.Errorf("looprail %q took %v on a terminal that never answers", args, took)
		}
	}
}

// On a terminal whose background COLORFGBG does not name, looprail help
// draws a command in the terminal's own cyan, even under
// COLORTERM=truecolor, and in the palette, underlined, on the background
// COLORFGBG names.
func TestCommandsDrawSixteenColoursOnAnUnknownBackground(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	for _, c := range []struct {
		name      string
		env       []string
		want      string
		forbidden []string
	}{
		{"no COLORFGBG", nil, "\x1b[36m", []string{"\x1b[38;", "\x1b[4;38;"}},
		{"light COLORFGBG", []string{"COLORFGBG=0;15"}, "\x1b[4;38;2;0;89;143m", nil},
		{"dark COLORFGBG", []string{"COLORFGBG=15;0"}, "\x1b[4;38;2;108;196;245m", nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			master, pty := ptytest.Open(t)
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			cmd := exec.CommandContext(ctx, self, "help")
			cmd.Env = slices.DeleteFunc(os.Environ(), func(v string) bool {
				for _, name := range []string{"CI", "COLORFGBG", "NO_COLOR", "FORCE_COLOR", "CLICOLOR", "COLORTERM", "TERM", "TERM_PROGRAM"} {
					if strings.HasPrefix(v, name+"=") {
						return true
					}
				}
				return false
			})
			cmd.Env = append(cmd.Env, append([]string{asLooprailEnv + "=1", "TERM=xterm-256color", "COLORTERM=truecolor", "HOME=" + home, telemetry.EnvTelemetry + "=off"}, c.env...)...)
			cmd.Stdin, cmd.Stdout, cmd.Stderr = pty, pty, pty
			cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			// Only the child holds the terminal end now, so the read below
			// ends once it exits.
			pty.Close()
			written := make(chan []byte, 1)
			go func() {
				var b bytes.Buffer
				io.Copy(&b, master)
				written <- b.Bytes()
			}()
			if err := cmd.Wait(); err != nil {
				t.Errorf("looprail help: %v", err)
			}
			out := <-written
			if !bytes.Contains(out, []byte(c.want)) {
				t.Errorf("looprail help wrote no %q: %q", c.want, out)
			}
			for _, code := range c.forbidden {
				if bytes.Contains(out, []byte(code)) {
					t.Errorf("looprail help wrote %q: %q", code, out)
				}
			}
		})
	}
}
