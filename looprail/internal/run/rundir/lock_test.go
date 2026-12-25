package rundir

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

func TestInterruptedNeedsADeadOwner(t *testing.T) {
	dir := t.TempDir()
	rec, err := Open(dir, State{Looprail: "wf", Started: time.Now().UTC()}, false)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, CheckpointFile), []byte(`{}`), 0o644); err != nil {
		t.Fatal(err)
	}
	st, _ := Read(dir)
	if !Owned(dir) || Interrupted(dir, st) {
		t.Fatal("a run whose record is open counts as interrupted")
	}
	if _, err := Open(dir, st, true); err == nil {
		t.Error("a second record opened the same folder")
	}
	if err := rec.Finish(1, EndFailed); err != nil {
		t.Fatal(err)
	}
	st, _ = Read(dir)
	if Owned(dir) || Interrupted(dir, st) {
		t.Error("a finished run counts as interrupted")
	}
	st.Finished, st.Exit = nil, nil
	if !Interrupted(dir, st) {
		t.Error("a run nobody holds, with a checkpoint and no exit, is not interrupted")
	}
	f, err := Hold(dir, ServerLock)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if Interrupted(dir, st) {
		t.Error("a run an MCP server holds counts as interrupted")
	}
}

func TestFind(t *testing.T) {
	project := t.TempDir()
	dir := filepath.Join(RunsDir(project), "wf-abc")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, StateFile), []byte(`{}`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, arg := range []string{"wf-abc", dir} {
		if got, err := Find(project, arg); err != nil || got != dir {
			t.Errorf("Find(%q) = %q, %v; want %q", arg, got, err, dir)
		}
	}
	if _, err := Find(project, "wf-nope"); err == nil {
		t.Error("an unknown run id was found")
	}
}

// startRunner starts the test binary as a runner that holds the run in dir,
// and waits until RunLock records its PID.
func startRunner(t *testing.T, dir string) *exec.Cmd {
	t.Helper()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(os.Environ(), holdRunEnv+"="+dir)
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cmd.Process.Kill()
		cmd.Wait()
	})
	waitfor.WaitFor(t, "the run to hold its folder", func() bool {
		b, _ := os.ReadFile(filepath.Join(dir, RunLock))
		return Running(dir) && strings.TrimSpace(string(b)) == strconv.Itoa(cmd.Process.Pid)
	})
	return cmd
}

// startIdle starts a process unrelated to any run, as one that took a dead
// run's PID. end lets it finish, and says how it ended.
func startIdle(t *testing.T) (pid int, end func() error) {
	t.Helper()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(os.Environ(), idleEnv+"=1")
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	end = func() error {
		in.Close()
		return cmd.Wait()
	}
	t.Cleanup(func() { end() })
	return cmd.Process.Pid, end
}

func writeLock(t *testing.T, dir, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, RunLock), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

var signals = []struct {
	name string
	send func(string) error
}{{"Stop", Stop}, {"KillOwner", KillOwner}}

// A dead run's PID left in RunLock is never signalled, even while another
// process probes the lock and so makes it look held.
func TestStopSignalsNoPIDLeftBehind(t *testing.T) {
	dir := t.TempDir()
	pid, end := startIdle(t)
	writeLock(t, dir, strconv.Itoa(pid))
	want := noOwner(dir).Error()
	for _, s := range signals {
		if err := s.send(dir); err == nil || err.Error() != want {
			t.Errorf("%s with nobody holding the lock: %v", s.name, err)
		}
	}
	stop, probed := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(probed)
		for {
			select {
			case <-stop:
				return
			default:
				Running(dir)
			}
		}
	}()
	for _, s := range signals {
		wrong := 0
		var first error
		for range 2000 {
			if err := s.send(dir); err == nil || err.Error() != want {
				if wrong++; first == nil {
					first = err
				}
			}
		}
		if wrong > 0 {
			t.Errorf("%s while the lock is probed: %d of 2000 tries did not fail as %q, the first with %v", s.name, wrong, want, first)
		}
	}
	close(stop)
	<-probed
	if err := end(); err != nil {
		t.Errorf("the process that took the PID ended with %v", err)
	}
}

// Stop and KillOwner reach the runner that holds RunLock and records its
// own PID, and nobody when the PID or the file is another's.
func TestStopAndKillReachOnlyTheRunner(t *testing.T) {
	dir, linked := t.TempDir(), t.TempDir()
	runner := startRunner(t, dir)
	pid, end := startIdle(t)
	if err := os.Symlink(filepath.Join(dir, RunLock), filepath.Join(linked, RunLock)); err != nil {
		t.Fatal(err)
	}
	for _, s := range signals {
		if err := s.send(linked); err == nil {
			t.Errorf("%s through a link to another run's lock signalled its runner", s.name)
		}
	}
	writeLock(t, dir, strconv.Itoa(pid))
	if got, err := Owner(dir); err == nil {
		t.Errorf("Owner named %d, which does not hold the lock", got)
	}
	for _, s := range signals {
		if err := s.send(dir); err == nil {
			t.Errorf("%s signalled a PID the runner did not record", s.name)
		}
	}
	if err := end(); err != nil {
		t.Errorf("the process whose PID was in the lock ended with %v", err)
	}
	writeLock(t, dir, strconv.Itoa(runner.Process.Pid))
	if got, err := Owner(dir); err != nil || got != runner.Process.Pid {
		t.Errorf("Owner = %d, %v; want %d", got, err, runner.Process.Pid)
	}
	if err := Stop(dir); err != nil {
		t.Fatal(err)
	}
	if err := runner.Wait(); err != nil {
		t.Fatalf("the run did not stop cleanly: %v", err)
	}
	st, err := Read(dir)
	if err != nil || st.Exit == nil || *st.Exit != 130 || st.End != EndCancelled || Owned(dir) {
		t.Errorf("after stop: %+v %v, owned %v", st, err, Owned(dir))
	}
	if b, _ := os.ReadFile(filepath.Join(dir, RunLock)); len(b) != 0 {
		t.Errorf("a finished run left its PID behind: %q", b)
	}

	killed := t.TempDir()
	runner = startRunner(t, killed)
	if err := KillOwner(killed); err != nil {
		t.Fatal(err)
	}
	runner.Wait()
	if ws, ok := runner.ProcessState.Sys().(syscall.WaitStatus); !ok || ws.Signal() != syscall.SIGKILL {
		t.Errorf("the killed runner ended with %v", runner.ProcessState)
	}
}

// What RunLock holds signals nobody unless it is a PID that may be.
func TestStopRefusesWhatRunLockCannotProve(t *testing.T) {
	for _, c := range []struct{ name, text, want string }{
		{"no PID", "", "no PID"},
		{"garbage", "pid 12", "no PID"},
		{"past 2^31-1", "2147483648", "no PID"},
		{"PID 1", "1", "refusing to signal process 1,"},
		{"this process", strconv.Itoa(os.Getpid()), fmt.Sprintf("refusing to signal process %d,", os.Getpid())},
	} {
		dir := t.TempDir()
		f, err := Hold(dir, RunLock)
		if err != nil {
			t.Fatal(err)
		}
		writeLock(t, dir, c.text)
		for _, s := range signals {
			if err := s.send(dir); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Errorf("%s with %s in the lock: %v; want %q", s.name, c.name, err, c.want)
			}
		}
		f.Close()
	}
	dir := t.TempDir()
	if err := syscall.Mkfifo(filepath.Join(dir, RunLock), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, s := range signals {
		if err := s.send(dir); err == nil || !strings.Contains(err.Error(), "not a regular file") {
			t.Errorf("%s with a FIFO for the lock: %v", s.name, err)
		}
	}
}
