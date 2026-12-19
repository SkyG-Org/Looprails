//go:build !linux

package ptytest

import (
	"os"
	"testing"
)

// Open skips the test: it opens pseudo-terminals on Linux only.
func Open(t testing.TB) (master, tty *os.File) {
	t.Helper()
	t.Skip("the test opens a pseudo-terminal on Linux only")
	return nil, nil
}
