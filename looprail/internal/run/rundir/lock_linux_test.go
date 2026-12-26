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

// lockedFile is a file in a test folder, its info, and whether this
// process holds a flock on it.
func lockedFile(t *testing.T, lock bool) (*os.File, os.FileInfo) {
	t.Helper()
	f, err := os.CreateTemp(t.TempDir(), "probe")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.Close() })
	if lock {
		if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
			t.Fatal(err)
		}
	}
	fi, err := f.Stat()
	if err != nil {
		t.Fatal(err)
	}
	return f, fi
}

// While the probe of /proc fdinfo cannot run, a flock the kernel shows still
// proves its holder, and holds of any other PID is an error, so Stop and
// KillOwner signal no PID it could not check: the next call probes again,
// and an answer the probe gave is kept.
func TestFdinfoProbeKeepsOnlyAnAnswer(t *testing.T) {
	_, free := lockedFile(t, false)
	_, held := lockedFile(t, true)
	refused := errors.New("no file to lock")
	p := &fdinfoProbe{files: []func() (*os.File, error){func() (*os.File, error) { return nil, refused }}, info: "/proc/self/fdinfo"}
	if ok, err := p.holds(os.Getpid(), held); err != nil || !ok || p.known {
		t.Fatalf("holds of a flock the kernel shows, with no probe = %v, %v, kept %v; want held and nothing kept", ok, err, p.known)
	}
	if ok, err := p.holds(os.Getpid(), free); !errors.Is(err, refused) || ok || p.known {
		t.Fatalf("holds with no probe = %v, %v, kept %v; want the probe's error and nothing kept", ok, err, p.known)
	}
	p.files = probeFiles
	if ok, err := p.holds(os.Getpid(), free); err != nil || ok {
		t.Fatalf("holds of a file nobody locked, once the probe could run = %v, %v", ok, err)
	}
	p.files = []func() (*os.File, error){func() (*os.File, error) { return nil, errors.New("probed again") }}
	if locks, err := p.listsLocks(); err != nil || !locks {
		t.Errorf("the answer the probe gave was not kept: %v, %v", locks, err)
	}
}

// A probe that cannot open, stat or lock a file, or read its fdinfo, tries
// the next file, and is an error naming each failure only when none probes.
// Each of the files looprail probes with gives the answer on its own, the
// fdinfo folder too, which needs no room in TMPDIR.
func TestFdinfoProbeTriesEachFile(t *testing.T) {
	refused := errors.New("no file to lock")
	closed, _ := lockedFile(t, false)
	closed.Close()
	taken, _ := lockedFile(t, true)
	files := []func() (*os.File, error){
		func() (*os.File, error) { return nil, refused },
		func() (*os.File, error) { return closed, nil },
		func() (*os.File, error) { return os.Open(taken.Name()) },
	}
	p := &fdinfoProbe{files: files, info: "/proc/self/fdinfo"}
	if _, err := p.probe(); !errors.Is(err, refused) || !errors.Is(err, syscall.EBADF) || !errors.Is(err, syscall.EWOULDBLOCK) {
		t.Errorf("a probe no file could run = %v; want each file's error", err)
	}
	p.files = append(files, tempFile)
	if locks, err := p.probe(); err != nil || !locks {
		t.Errorf("a probe whose last file could run = %v, %v", locks, err)
	}
	notDir, _ := lockedFile(t, false)
	p = &fdinfoProbe{files: []func() (*os.File, error){tempFile}, info: notDir.Name()}
	if _, err := p.probe(); !errors.Is(err, syscall.ENOTDIR) {
		t.Errorf("a probe whose fdinfo read fails = %v; want ENOTDIR", err)
	}
	for i, open := range probeFiles {
		p := &fdinfoProbe{files: []func() (*os.File, error){open}, info: "/proc/self/fdinfo"}
		if locks, err := p.probe(); err != nil || !locks {
			t.Errorf("probe file %d = %v, %v; want flocks listed", i, locks, err)
		}
	}
}
