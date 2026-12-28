package rundir

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	// RunLock is held by the looprail run that writes the record, from Open
	// to Finish, and holds that process's PID so Stop can reach it.
	RunLock = "run.lock"
	// ServerLock is held by an MCP server while a run's child lives, so
	// another server does not take the run for an interrupted one.
	ServerLock = "mcp.lock"
	// KeepFile, when a run folder holds it, keeps the run going after the
	// process that started its runner is gone.
	KeepFile = "keep"
)

// Hold takes the lock file name in dir, and keeps it until the file is
// closed or the process dies.
func Hold(dir, name string) (*os.File, error) {
	f, err := os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		return nil, fmt.Errorf("another looprail process is running the run in %s", dir)
	}
	return f, nil
}

// Unhold gives back a lock Hold took, and closes its file. It unlocks before
// it closes: a child this process forks at the same moment shares the file
// until it starts its command, and a close alone would leave the lock held
// through that copy, so the process's next Hold would fail.
func Unhold(f *os.File) error {
	syscall.Flock(int(f.Fd()), syscall.LOCK_UN)
	return f.Close()
}

// Claim is RunLock held for this process before the run's record opens,
// as the runner holds it from its start. Open, in this process, records
// into the claimed folder without taking the lock again, and Finish leaves
// it held: Release gives it back.
type Claim struct {
	dir  string
	lock *os.File
}

// claims are the folders this process claimed, by absolute path.
var claims = struct {
	sync.Mutex
	dirs map[string]bool
}{dirs: map[string]bool{}}

// ClaimRun takes RunLock in dir, which it makes, and records this process's
// PID in it.
func ClaimRun(dir string) (*Claim, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(abs, 0o755); err != nil {
		return nil, err
	}
	lock, err := Hold(abs, RunLock)
	if err != nil {
		return nil, err
	}
	if err := recordPID(lock); err != nil {
		Unhold(lock)
		return nil, err
	}
	claims.Lock()
	claims.dirs[abs] = true
	claims.Unlock()
	return &Claim{dir: abs, lock: lock}, nil
}

// Release gives RunLock back, with the PID taken out of it.
func (c *Claim) Release() error {
	if c == nil {
		return nil
	}
	claims.Lock()
	delete(claims.dirs, c.dir)
	claims.Unlock()
	c.lock.Truncate(0)
	return Unhold(c.lock)
}

func claimed(dir string) bool {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return false
	}
	claims.Lock()
	defer claims.Unlock()
	return claims.dirs[abs]
}

// Running says a looprail process holds RunLock in dir. It names no PID,
// so it holds for a runner of any user or PID namespace too.
//
// A lock its shared probe finds held counts at once when the kernel shows
// the PID RunLock records holding it, as Owner checks. Otherwise the lock
// is probed again after a pause: an older looprail probes with an exclusive
// lock, which holds it only for an instant, while a runner holds it until
// its last event.
func Running(dir string) bool {
	return held(dir, RunLock, func() bool {
		pid, fi, err := recordedPID(dir)
		if err != nil {
			return false
		}
		ok, err := holds(pid, fi)
		return err == nil && ok
	})
}

// Keep writes KeepFile into dir.
func Keep(dir string) error {
	return os.WriteFile(filepath.Join(dir, KeepFile), nil, 0o644)
}

// Kept says dir holds KeepFile.
func Kept(dir string) bool {
	return exists(filepath.Join(dir, KeepFile))
}

// held says some process holds the lock file name in dir. Its probe takes
// a shared lock, which only the exclusive lock of Hold refuses: with an
// exclusive probe, two processes probing a free lock at once would each see
// the other's probe and take a dead run for a running one. A lock found
// held that confirm, when given, does not prove held is probed again after
// each of reprobePauses, since an older looprail's exclusive probe holds it
// for an instant.
func held(dir, name string, confirm func() bool) bool {
	return heldAfter(dir, name, confirm, time.Sleep)
}

// reprobePauses are the pauses before each probe again of a lock held by a
// process held cannot name.
var reprobePauses = []time.Duration{time.Millisecond, 10 * time.Millisecond}

// heldAfter is held, which pauses with pause.
func heldAfter(dir, name string, confirm func() bool, pause func(time.Duration)) bool {
	f, err := os.Open(filepath.Join(dir, name))
	if err != nil {
		return false
	}
	defer f.Close()
	if !probe(f) {
		return false
	}
	if confirm != nil && confirm() {
		return true
	}
	for _, d := range reprobePauses {
		pause(d)
		if !probe(f) {
			return false
		}
	}
	return true
}

func probe(f *os.File) bool {
	return syscall.Flock(int(f.Fd()), syscall.LOCK_SH|syscall.LOCK_NB) != nil
}

// Owned says a live process holds the run folder: the looprail run writing
// it, or the MCP server whose child that is.
func Owned(dir string) bool {
	return Running(dir) || held(dir, ServerLock, nil)
}

// Live says the run in dir is still live: its record holds no exit code,
// and a process owns its folder. A run whose process died is not live,
// whatever its record says; `looprail runs resume` continues it from its
// checkpoint.
func Live(dir string, exit *int) bool {
	return exit == nil && Owned(dir)
}

// ShownPause is the pause a run shows, from the exit code and the pause in
// the record of the run in dir: its pause while it is Live, and none once
// it ended or its process died. A run whose process died while paused
// sent no done event to clear its pause, and stays stopped until `looprail
// runs resume` continues it.
func ShownPause(dir string, exit *int, pause string) string {
	if pause == "" || !Live(dir, exit) {
		return ""
	}
	return pause
}

// Dead says the record never finished and no process holds it any more, so
// it never will.
func Dead(dir string, st State) bool {
	return st.Finished == nil && !Owned(dir)
}

// Interrupted says the run's process died before it finished and left a
// checkpoint to continue from.
func Interrupted(dir string, st State) bool {
	return Dead(dir, st) && HasCheckpoint(dir)
}

func recordPID(lock *os.File) error {
	if err := lock.Truncate(0); err != nil {
		return err
	}
	_, err := lock.WriteAt([]byte(strconv.Itoa(os.Getpid())), 0)
	return err
}

// Owner is the PID of the looprail process running the run in dir. It is
// an error unless that process holds RunLock, so a PID left behind is never
// named. On Linux the kernel says who holds it: the process with the PID
// RunLock records must hold the lock through its own open of that very
// file. Elsewhere, and on a Linux whose /proc lists no flock in fdinfo,
// Owner trusts a held lock and the PID it records. On Linux, a lock the
// kernel shows that PID holding needs no probe of fdinfo, so a runner is
// always found. Any other call where that probe cannot run is an error, as
// are Stop and KillOwner, since nothing then tells a PID left behind from
// a /proc that lists no flock.
//
// On Linux the caller must be able to read /proc/<pid>/fd of the runner:
// a runner of another user is an error that says so, and a runner in
// another PID namespace, as in another container sharing the run folder,
// has no PID here. Code that asks only whether a process runs the run, and
// names or signals none, asks Running.
func Owner(dir string) (int, error) {
	pid, fi, err := recordedPID(dir)
	if err != nil {
		return 0, err
	}
	if ok, err := holds(pid, fi); err != nil {
		return 0, fmt.Errorf("the run in %s: %w", dir, err)
	} else if !ok {
		return 0, noOwner(dir)
	}
	return pid, nil
}

// Stop asks the process running the run in dir to stop, as Ctrl-C would, so
// the run keeps its checkpoint. It sends SIGINT only to the process Owner
// names, and on Linux through a pidfd opened before the check, so a PID
// reused after the check is never signalled. Elsewhere it trusts the held
// lock and its PID, as Owner does.
func Stop(dir string) error {
	return signalOwner(dir, syscall.SIGINT, "stopping")
}

// KillOwner kills the process running the run in dir with SIGKILL, with the
// checks Stop makes. The run's step processes outlive it.
func KillOwner(dir string) error {
	return signalOwner(dir, syscall.SIGKILL, "killing")
}

// errNotHeld says the process RunLock names does not hold it.
var errNotHeld = errors.New("the process does not hold run.lock")

func noOwner(dir string) error {
	return fmt.Errorf("no looprail process is running the run in %s", dir)
}

// signalOwner sends sig to the process running the run in dir. It never
// signals PID 1 or this process.
func signalOwner(dir string, sig syscall.Signal, verb string) error {
	pid, fi, err := recordedPID(dir)
	if err != nil {
		return err
	}
	if pid == 1 || pid == os.Getpid() {
		return fmt.Errorf("refusing to signal process %d, which run.lock in %s names", pid, dir)
	}
	if err := signalHolder(pid, fi, sig); err != nil {
		if errors.Is(err, errNotHeld) || errors.Is(err, syscall.ESRCH) {
			return noOwner(dir)
		}
		return fmt.Errorf("%s process %d: %w", verb, pid, err)
	}
	return nil
}

// maxPIDText is longer than any PID RunLock can record.
const maxPIDText = 32

// recordedPID is the PID RunLock in dir records while some open of it is
// locked, with the file's identity. It reads the PID through the open it
// stats, which follows no link and blocks on no FIFO, so the identity is
// that of the file the PID came from.
func recordedPID(dir string) (int, os.FileInfo, error) {
	path := filepath.Join(dir, RunLock)
	f, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return 0, nil, noOwner(dir)
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return 0, nil, err
	}
	if !fi.Mode().IsRegular() {
		return 0, nil, fmt.Errorf("%s is not a regular file", path)
	}
	if !probe(f) {
		return 0, nil, noOwner(dir)
	}
	b := make([]byte, maxPIDText+1)
	n, err := f.ReadAt(b, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		return 0, nil, err
	}
	pid, err := strconv.ParseInt(strings.TrimSpace(string(b[:n])), 10, 32)
	if n > maxPIDText || err != nil || pid <= 0 {
		return 0, nil, fmt.Errorf("the process running the run in %s recorded no PID", dir)
	}
	return int(pid), fi, nil
}
