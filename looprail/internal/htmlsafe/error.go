// Copyright 2011 The Go Authors. All rights reserved.
// Use of this source code is governed by a BSD-style
// license that can be found in the LICENSE file.

package htmlsafe

import "fmt"

// Error is the error a context transition ends in. stripTags reads only
// that one happened: the escaping errors themselves are the generator's.
type Error struct {
	ErrorCode   ErrorCode
	Description string
}

// ErrorCode is a code for a kind of error.
type ErrorCode int

const (
	OK ErrorCode = iota
	ErrBadHTML
	ErrPartialCharset
	ErrPartialEscape
	ErrSlashAmbig
)

func (e *Error) Error() string { return "html/template: " + e.Description }

func errorf(k ErrorCode, _ any, _ int, f string, args ...any) *Error {
	return &Error{k, fmt.Sprintf(f, args...)}
}
