//go:build linux

package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

type ptyWatcher struct {
	t       *testing.T
	mu      sync.Mutex
	buf     bytes.Buffer
	from    int
	changed chan struct{}
}

func watchPTY(t *testing.T, master *os.File) *ptyWatcher {
	t.Helper()
	w := &ptyWatcher{t: t, changed: make(chan struct{}, 1)}
	go func() {
		chunk := make([]byte, 4096)
		for {
			n, err := master.Read(chunk)
			if n > 0 {
				w.mu.Lock()
				w.buf.Write(chunk[:n])
				w.mu.Unlock()
				select {
				case w.changed <- struct{}{}:
				default:
				}
			}
			if err != nil {
				return
			}
		}
	}()
	return w
}

func (w *ptyWatcher) wait(text string) string {
	w.t.Helper()
	deadline := time.After(10 * time.Second)
	for {
		w.mu.Lock()
		rest := escapes.ReplaceAllString(w.buf.String()[w.from:], "")
		if i := strings.Index(rest, text); i >= 0 {
			w.from = w.buf.Len()
			w.mu.Unlock()
			return rest
		}
		w.mu.Unlock()
		select {
		case <-w.changed:
		case <-deadline:
			w.mu.Lock()
			rest := escapes.ReplaceAllString(w.buf.String()[w.from:], "")
			w.mu.Unlock()
			w.t.Fatalf("PTY never showed %q; saw:\n%s", text, rest)
		}
	}
}

// Acceptance criterion 6: running looprail install interactively in a PTY
// displays the harness/mode picker pre-populated with saved choices, allows
// toggling harnesses and cycling modes, persists the confirmed selection to
// ~/.looprail/config.toml, and aborts without writing any files on Esc.
func TestInstallInteractivePickerInPTY(t *testing.T) {
	t.Setenv("NO_COLOR", "1")
	f := newBareInstallFixture(t)
	// Add fake pi on PATH so pi is detected alongside Claude Code, Codex and goose; Grok stays not found.
	bin := t.TempDir()
	writeFile(t, filepath.Join(bin, "pi"), "#!/bin/sh\n")
	if err := os.Chmod(filepath.Join(bin, "pi"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)

	runInPTY := func(args []string, interact func(master *os.File, w *ptyWatcher)) int {
		t.Helper()
		master, tty := ptytest.Open(t)
		w := watchPTY(t, master)
		done := make(chan int, 1)
		var errOut lockedBuffer
		go func() {
			done <- runInstall(args, tty, tty, &errOut, selfCommand(t), selfCommand(t))
		}()
		if interact != nil {
			interact(master, w)
		}
		select {
		case code := <-done:
			if errOut.String() != "" && code != 0 {
				t.Logf("stderr: %s", errOut.String())
			}
			return code
		case <-time.After(10 * time.Second):
			t.Fatal("install in PTY did not exit")
			return -1
		}
	}

	// 1. Pressing Esc cancels without writing any files.
	code := runInPTY([]string{"--global"}, func(master *os.File, w *ptyWatcher) {
		screen := w.wait("not found")
		if !strings.Contains(screen, "Select harnesses to install") || !strings.Contains(screen, "[x] Claude Code") {
			t.Errorf("initial PTY screen:\n%s", screen)
		}
		if _, err := master.Write([]byte("\x1b")); err != nil {
			t.Fatal(err)
		}
	})
	if code != 0 {
		t.Fatalf("esc cancel: exit %d, want 0", code)
	}
	if got := tree(t, f.home); len(got) != 0 {
		t.Fatalf("esc cancel wrote files: %v", got)
	}

	// 2. Cycle Claude Code to mcp, uncheck goose and pi, confirm with Enter.
	// Found order: 0=Claude Code, 1=Codex, 2=goose, 3=pi.
	code = runInPTY([]string{"--global"}, func(master *os.File, w *ptyWatcher) {
		w.wait("not found")
		send := func(seq string) {
			if _, err := master.Write([]byte(seq)); err != nil {
				t.Fatal(err)
			}
		}
		send("\x1b[C") // right: Claude Code full -> mcp
		w.wait("Claude Code   mode: mcp (MCP, skill)")
		send("\x1b[B") // down -> Codex
		send("\x1b[B") // down -> goose
		send(" ")      // space: uncheck goose
		w.wait("[ ] goose")
		send("\x1b[B") // down -> pi
		send(" ")      // space: uncheck pi
		w.wait("[ ] pi")
		send("\r") // enter: confirm
	})
	if code != 0 {
		t.Fatalf("interactive confirm: exit %d, want 0", code)
	}
	cfgText := string(readBytes(t, userconfig.Path(f.home)))
	if !strings.Contains(cfgText, `harnesses = "claude:mcp,codex"`) {
		t.Errorf("config.toml:\n%s", cfgText)
	}
	for _, present := range []string{".claude.json", ".codex/config.toml"} {
		if _, err := os.Stat(filepath.Join(f.home, present)); err != nil {
			t.Errorf("missing expected file %s: %v", present, err)
		}
	}
	for _, absent := range []string{".claude/settings.json", ".config/goose/config.yaml", ".pi/agent/mcp.json"} {
		if _, err := os.Stat(filepath.Join(f.home, absent)); !os.IsNotExist(err) {
			t.Errorf("unselected file %s was written", absent)
		}
	}

	// 3. Running again pre-populates the picker with saved choices; Esc leaves everything intact.
	code = runInPTY([]string{"--global"}, func(master *os.File, w *ptyWatcher) {
		screen := w.wait("not found")
		for _, want := range []string{"Select harnesses to install", "[x] Claude Code   mode: mcp (MCP, skill)", "[x] Codex", "[ ] goose", "[ ] pi"} {
			if !strings.Contains(screen, want) {
				t.Errorf("re-opened picker missing %q:\n%s", want, screen)
			}
		}
		if _, err := master.Write([]byte("\x1b")); err != nil {
			t.Fatal(err)
		}
	})
	if code != 0 {
		t.Fatalf("second esc: exit %d", code)
	}

	// 4. --yes skips the picker in a PTY and uses the saved selection.
	code = runInPTY([]string{"--global", "--yes"}, nil)
	if code != 0 {
		t.Fatalf("--yes in PTY: exit %d", code)
	}
	if _, err := os.Stat(filepath.Join(f.home, ".pi/agent/mcp.json")); !os.IsNotExist(err) {
		t.Errorf("--yes did not respect saved selection")
	}
}
