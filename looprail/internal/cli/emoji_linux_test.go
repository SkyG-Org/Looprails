package cli

import (
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/unix"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
)

// At a terminal with emoji forced on, a command's own lines draw them, but
// its JSON and the --std protocol hold none: emoji are presentation only.
func TestJSONAndStdHoldNoEmojiAtATerminal(t *testing.T) {
	master, tty := openTestPTY(t)
	shown := drainPTY(t, master, tty)
	t.Setenv("HOME", t.TempDir())
	t.Setenv("LOOPRAIL_EMOJI", "1")
	t.Setenv("COLORTERM", "truecolor")
	t.Setenv("LANG", "en_GB.UTF-8")
	t.Setenv("NO_COLOR", "")
	wf := writeLooprail(t, goodLooprail)
	dir := filepath.Join(t.TempDir(), "run")
	for i, c := range []struct {
		args      []string
		wantEmoji bool
	}{
		{[]string{"validate", wf}, true},
		{[]string{"validate", "--json", wf}, false},
		{[]string{"run", "--std", "--dir", dir, wf, `{"who":"you"}`}, false},
		{[]string{"runs", "status", "--json", dir}, false},
	} {
		var errOut bytes.Buffer
		if code := Run(context.Background(), c.args, strings.NewReader(""), tty, &errOut); code != 0 {
			t.Fatalf("%v: exit %d: %s", c.args, code, errOut.String())
		}
		out := shown("end of command " + strconv.Itoa(i))
		if out == "" {
			t.Fatalf("%v wrote nothing", c.args)
		}
		if got := holdsEmoji(out); got != c.wantEmoji {
			t.Errorf("%v: emoji %v, want %v:\n%s", c.args, got, c.wantEmoji, out)
		}
	}
}

func holdsEmoji(s string) bool {
	for _, r := range s {
		if ui.IsEmoji(r) {
			return true
		}
	}
	return false
}

// drainPTY reads master as it fills, so a command never blocks on a full
// terminal. It returns what writes a marker on tty and gives what the
// terminal showed before it since the last call, once the marker comes
// through.
func drainPTY(t *testing.T, master, tty *os.File) func(marker string) string {
	var (
		mu      sync.Mutex
		got     bytes.Buffer
		changed = make(chan struct{}, 1)
	)
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := master.Read(buf)
			mu.Lock()
			got.Write(buf[:n])
			mu.Unlock()
			select {
			case changed <- struct{}{}:
			default:
			}
			if err != nil {
				return
			}
		}
	}()
	from := 0
	return func(marker string) string {
		t.Helper()
		if _, err := io.WriteString(tty, marker+"\n"); err != nil {
			t.Fatal(err)
		}
		deadline := time.After(10 * time.Second)
		for {
			mu.Lock()
			s := got.String()[from:]
			i := strings.Index(s, marker)
			if i >= 0 {
				from += i + len(marker)
			}
			mu.Unlock()
			if i >= 0 {
				return s[:i]
			}
			select {
			case <-changed:
			case <-deadline:
				t.Fatalf("the terminal never showed %q; it shows:\n%s", marker, s)
			}
		}
	}
}

// openTestPTY opens a pseudo-terminal and returns its controlling end and
// its terminal end. It skips the test when the system has none.
func openTestPTY(t *testing.T) (master, tty *os.File) {
	t.Helper()
	master, err := os.OpenFile("/dev/ptmx", os.O_RDWR, 0)
	if err != nil {
		t.Skipf("no pseudo-terminal: %v", err)
	}
	fd := int(master.Fd())
	if err := unix.IoctlSetPointerInt(fd, unix.TIOCSPTLCK, 0); err != nil {
		t.Fatal(err)
	}
	n, err := unix.IoctlGetUint32(fd, unix.TIOCGPTN)
	if err != nil {
		t.Fatal(err)
	}
	tty, err = os.OpenFile("/dev/pts/"+strconv.Itoa(int(n)), os.O_RDWR|unix.O_NOCTTY, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		tty.Close()
		master.Close()
	})
	return master, tty
}
