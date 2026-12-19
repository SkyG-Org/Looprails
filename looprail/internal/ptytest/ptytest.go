// Package ptytest opens pseudo-terminals for tests, on Linux only, and
// reads what a process wrote to one.
//
// Open gives the controlling end and the terminal end of a new
// pseudo-terminal, and closes both when the test ends. It skips the test on
// a system with no pseudo-terminal, and on any system but Linux. A test that
// starts a process on the terminal end and never reads the controlling end
// drains it itself, so the process never blocks on a full terminal.
package ptytest

import (
	"bytes"
	"io"
	"testing"
)

// ReadUntil reads r until what it read holds end, and returns it. It fails
// the test when r ends first.
func ReadUntil(t testing.TB, r io.Reader, end string) string {
	t.Helper()
	var got []byte
	buf := make([]byte, 256)
	for !bytes.Contains(got, []byte(end)) {
		n, err := r.Read(buf)
		got = append(got, buf[:n]...)
		if err != nil {
			t.Fatalf("reading the terminal after %q: %v", got, err)
		}
	}
	return string(got)
}
