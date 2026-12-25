//go:build !linux

package rundir

import (
	"os"
	"syscall"
)

// holds trusts a held lock and the PID it records: with no fdinfo in /proc,
// nothing says which process holds it.
func holds(int, os.FileInfo) (bool, error) { return true, nil }

// signalHolder sends sig to pid.
func signalHolder(pid int, _ os.FileInfo, sig syscall.Signal) error {
	return syscall.Kill(pid, sig)
}
