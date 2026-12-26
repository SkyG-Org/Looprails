package main

import (
	"bytes"
	"os"
	"strings"
	"testing"
)

// escape_gen.go is what the sources of the toolchain that runs the test
// give, twice over: so the binary escapes as the html/template of the Go
// it is built with, and a Go release that changes it fails here until go
// generate runs again.
func TestTheEscapersAreTheToolchains(t *testing.T) {
	root, err := goroot()
	if err != nil {
		t.Fatal(err)
	}
	first, err := Generate(root, sources)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Generate(root, sources)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(first, second) {
		t.Fatal("two generations of the escapers differ")
	}
	have, err := os.ReadFile("../escape_gen.go")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(have, first) {
		t.Fatal("internal/htmlsafe/escape_gen.go is not what this toolchain's html/template gives: run go generate ./... in looprail/")
	}
}

// A declaration escgen leaves out or takes that the toolchain's sources do
// not hold fails generation, naming it and its file.
func TestAMovedDeclarationFailsGeneration(t *testing.T) {
	root, err := goroot()
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []source{
		{path: "html/template/js.go", drop: []string{"isJSTyp"}},
		{path: "html/template/context.go", drop: []string{"context.node"}},
		{path: "text/template/funcs.go", keep: []string{"HTMLEscapeStrin"}},
	} {
		_, err := Generate(root, []source{s})
		name := append(s.drop, s.keep...)[0]
		if err == nil || !strings.Contains(err.Error(), s.path) || !strings.Contains(err.Error(), "no declaration "+name) {
			t.Errorf("%s without %s: %v", s.path, name, err)
		}
	}
}
