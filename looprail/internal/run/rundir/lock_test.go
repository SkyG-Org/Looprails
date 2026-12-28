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

// Two processes probing a free lock at once never see each other's probe as
// a runner.
func TestProbesNeverMakeAFreeLockLookHeld(t *testing.T) {
	dir := t.TempDir()
	writeLock(t, dir, "12345")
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
	held := 0
	for range 2000 {
		if Running(dir) || Owned(dir) {
			held++
		}
	}
	close(stop)
	<-probed
	if held > 0 {
		t.Errorf("a free lock looked held in %d of 2000 probes while another probed it", held)
	}
}

// A lock held for an instant, as an older looprail's exclusive probe holds
// it, is free when probed again, and a lock a runner keeps is still held.
// A lock confirm proves held is probed once.
func TestHeldProbesAgainWhatItCannotConfirm(t *testing.T) {
	dir := t.TempDir()
	writeLock(t, dir, "12345")
	probe, err := os.Open(filepath.Join(dir, RunLock))
	if err != nil {
		t.Fatal(err)
	}
	defer probe.Close()
	if err := syscall.Flock(int(probe.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	unconfirmed := func() bool { return false }
	if heldAfter(dir, RunLock, unconfirmed, func(time.Duration) { probe.Close() }) {
		t.Error("a lock probed for an instant counts as held")
	}
	holdRunLock(t, dir)
	pauses := 0
	if !heldAfter(dir, RunLock, unconfirmed, func(time.Duration) { pauses++ }) || pauses != len(reprobePauses) {
		t.Errorf("a runner's lock it cannot confirm: held after %d of %d pauses", pauses, len(reprobePauses))
	}
	pauses = 0
	if !heldAfter(dir, RunLock, func() bool { return true }, func(time.Duration) { pauses++ }) || pauses != 0 {
		t.Errorf("a confirmed lock: held after %d pauses; want none", pauses)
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

// Stop and KillOwner reach the runner that holds RunLock and records its
// own PID, and nobody through a link to another run's lock.
func TestStopAndKillReachOnlyTheRunner(t *testing.T) {
	dir, linked := t.TempDir(), t.TempDir()
	runner := startRunner(t, dir)
	if err := os.Symlink(filepath.Join(dir, RunLock), filepath.Join(linked, RunLock)); err != nil {
		t.Fatal(err)
	}
	for _, s := range signals {
		if err := s.send(linked); err == nil {
			t.Errorf("%s through a link to another run's lock signalled its runner", s.name)
		}
	}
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

// A lock given back while a child forked at that moment still shares its
// file, which a second descriptor of the file stands in for, is free to
// take again: a claim, and a record that finished.
func TestAGivenBackLockIsFreeWhileAForkSharesItsFile(t *testing.T) {
	t.Parallel()
	forked := func(f *os.File) {
		t.Helper()
		fd, err := syscall.Dup(int(f.Fd()))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { syscall.Close(fd) })
	}
	dir := t.TempDir()
	claim, err := ClaimRun(dir)
	if err != nil {
		t.Fatal(err)
	}
	forked(claim.lock)
	if err := claim.Release(); err != nil {
		t.Fatal(err)
	}
	rec, err := Open(dir, State{Looprail: "wf", Started: time.Now().UTC()}, false)
	if err != nil {
		t.Fatalf("a released claim: %v", err)
	}
	forked(rec.lock)
	if err := rec.Finish(0, EndPassed); err != nil {
		t.Fatal(err)
	}
	st, _ := Read(dir)
	rec, err = Open(dir, st, true)
	if err != nil {
		t.Fatalf("a finished record: %v", err)
	}
	rec.Finish(0, EndPassed)
}
