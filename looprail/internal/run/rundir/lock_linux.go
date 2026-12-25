package rundir

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"

	"golang.org/x/sys/unix"
)

// holds says the kernel shows process pid holding a flock on the file fi
// names: one of its fds is that file, by device and inode, and its fdinfo
// lists a write flock pid took on that inode. A probe of the lock by
// another process takes it through an open of its own, so it never shows
// here. Where /proc lists no flock in fdinfo, as with no /proc, an old
// kernel or a sandbox that emulates /proc, holds trusts the lock and its
// PID.
//
// It is an error when the fds of pid exist but this process may not read
// them, as when pid belongs to another user: then nothing says who holds
// the lock. A pid that is not in this PID namespace, as a runner in another
// container, has no fds here, and holds says it holds nothing.
func holds(pid int, fi os.FileInfo) (bool, error) {
	if !fdinfoLocks() {
		return true, nil
	}
	want, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return false, nil
	}
	proc := filepath.Join("/proc", strconv.Itoa(pid))
	fds, err := os.ReadDir(filepath.Join(proc, "fd"))
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ESRCH) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("cannot tell whether process %d holds %s: %w", pid, RunLock, err)
	}
	for _, fd := range fds {
		var st syscall.Stat_t
		if syscall.Stat(filepath.Join(proc, "fd", fd.Name()), &st) != nil || st.Dev != want.Dev || st.Ino != want.Ino {
			continue
		}
		if flocked(filepath.Join(proc, "fdinfo", fd.Name()), pid, want.Ino) {
			return true, nil
		}
	}
	return false, nil
}

// fdinfoLocks says /proc lists the flocks of this process in its fdinfo:
// it takes one on a file of its own and looks for it there.
var fdinfoLocks = sync.OnceValue(func() bool {
	f, err := probeFile()
	if err != nil {
		return false
	}
	defer f.Close()
	var st syscall.Stat_t
	if syscall.Fstat(int(f.Fd()), &st) != nil || syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		return false
	}
	return flocked(filepath.Join("/proc/self/fdinfo", strconv.Itoa(int(f.Fd()))), os.Getpid(), st.Ino)
})

// probeFile is a file only this process opens, in memory when the kernel
// can make one there.
func probeFile() (*os.File, error) {
	if fd, err := unix.MemfdCreate("looprail-lock-probe", unix.MFD_CLOEXEC); err == nil {
		return os.NewFile(uintptr(fd), "looprail-lock-probe"), nil
	}
	f, err := os.CreateTemp("", "looprail-lock-probe-")
	if err != nil {
		return nil, err
	}
	os.Remove(f.Name())
	return f, nil
}

// flocked says the fdinfo file at path lists a write flock that pid took on
// inode ino. The device it names is not compared: on btrfs it is the file
// system's, not the subvolume's that stat gives.
func flocked(path string, pid int, ino uint64) bool {
	b, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	for line := range strings.Lines(string(b)) {
		rest, ok := strings.CutPrefix(line, "lock:")
		if !ok {
			continue
		}
		// 1: FLOCK  ADVISORY  WRITE <pid> <major>:<minor>:<inode> <start> <end>
		f := strings.Fields(rest)
		if len(f) < 6 || f[1] != "FLOCK" || f[2] != "ADVISORY" || f[3] != "WRITE" || f[4] != strconv.Itoa(pid) {
			continue
		}
		id := strings.Split(f[5], ":")
		if len(id) == 3 && id[2] == strconv.FormatUint(ino, 10) {
			return true
		}
	}
	return false
}

// signalHolder sends sig to pid once holds says it holds the file fi names.
// The pidfd is opened before that check and the signal goes through it, so
// a process that took pid after the check is never signalled: the send
// fails with ESRCH. It returns errNotHeld when the check fails, and the
// error of holds when there is no telling. A kernel with no pidfd_open
// sends the signal by PID.
func signalHolder(pid int, fi os.FileInfo, sig syscall.Signal) error {
	pidfd, err := unix.PidfdOpen(pid, 0)
	if err == syscall.ESRCH {
		return err
	}
	if err == nil {
		defer unix.Close(pidfd)
	}
	if ok, err := holds(pid, fi); err != nil {
		return err
	} else if !ok {
		return errNotHeld
	}
	if err != nil {
		return syscall.Kill(pid, sig)
	}
	return unix.PidfdSendSignal(pidfd, sig, nil, 0)
}
