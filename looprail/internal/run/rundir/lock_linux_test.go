package rundir

// These tests need Linux's /proc fdinfo, which proves who holds RunLock.
// Elsewhere Owner, Stop and KillOwner trust a held lock and its PID.

import (
	"os"
	"os/exec"
	"strconv"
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
