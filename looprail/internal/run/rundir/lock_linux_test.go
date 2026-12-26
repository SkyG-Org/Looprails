package rundir

// These tests need Linux's /proc fdinfo, which proves who holds RunLock.
// Elsewhere Owner, Stop and KillOwner trust a held lock and its PID.

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"testing"
)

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

// A dead run's PID left in RunLock is never signalled, even while another
// process holds the lock for an instant, as an older looprail's exclusive
// probe does, so the PID holds has to reject is read.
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
	probe, err := os.Open(filepath.Join(dir, RunLock))
	if err != nil {
		t.Fatal(err)
	}
	defer probe.Close()
	if err := syscall.Flock(int(probe.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	if got, err := Owner(dir); err == nil || err.Error() != want {
		t.Errorf("Owner while the lock is probed = %d, %v; want %q", got, err, want)
	}
	for _, s := range signals {
		if err := s.send(dir); err == nil || err.Error() != want {
			t.Errorf("%s while the lock is probed: %v; want %q", s.name, err, want)
		}
	}
	if err := end(); err != nil {
		t.Errorf("the process that took the PID ended with %v", err)
	}
}

// A runner holding RunLock does not make another live PID in the file its
// owner, and neither process is signalled.
func TestStopSignalsNoPIDTheRunnerDidNotRecord(t *testing.T) {
	dir := t.TempDir()
	runner := startRunner(t, dir)
	pid, end := startIdle(t)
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
	if err := Stop(dir); err != nil {
		t.Fatal(err)
	}
	if err := runner.Wait(); err != nil {
		t.Errorf("the runner was signalled before it was stopped: %v", err)
	}
}

// While the probe of /proc fdinfo cannot run, holds is an error, so Stop
// and KillOwner signal no PID it could not check: the next call probes
// again, and an answer the probe gave is kept.
func TestFdinfoProbeKeepsOnlyAnAnswer(t *testing.T) {
	f, err := os.CreateTemp(t.TempDir(), "unlocked")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		t.Fatal(err)
	}
	refused := errors.New("no file to lock")
	p := &fdinfoProbe{open: func() (*os.File, error) { return nil, refused }}
	if ok, err := p.holds(os.Getpid(), fi); !errors.Is(err, refused) || ok || p.known {
		t.Fatalf("holds with no probe = %v, %v, kept %v; want the probe's error and nothing kept", ok, err, p.known)
	}
	p.open = probeFile
	if ok, err := p.holds(os.Getpid(), fi); err != nil || ok {
		t.Fatalf("holds of a file nobody locked, once the probe could run = %v, %v", ok, err)
	}
	p.open = func() (*os.File, error) { return nil, errors.New("probed again") }
	if locks, err := p.listsLocks(); err != nil || !locks {
		t.Errorf("the answer the probe gave was not kept: %v, %v", locks, err)
	}
}
