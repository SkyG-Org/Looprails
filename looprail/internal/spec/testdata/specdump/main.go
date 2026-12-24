// Command specdump writes Go's ground truth for the Blood port of
// internal/spec into the folder it is given, which must be outside the
// checkout. It runs TestSpecDumpInputs of internal/docgen/specdoc, then
// TestSpecDump of internal/spec, with LOOPRAIL_SPEC_DUMP set to the folder.
// Run it from looprail/, or with go -C looprail:
//
//	go run ./internal/spec/testdata/specdump <folder>
//
// "The spec's ground truth" in docs/contributing/blood-porting.md says
// what the folder then holds.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func main() {
	if len(os.Args) != 2 || strings.HasPrefix(os.Args[1], "-") {
		fmt.Fprintln(os.Stderr, "usage: go run ./internal/spec/testdata/specdump <folder>")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, "specdump:", err)
		os.Exit(1)
	}
}

func run(folder string) error {
	dir, err := filepath.Abs(folder)
	if err != nil {
		return err
	}
	if _, err := os.Stat(filepath.Join("internal", "spec", "testdata", "specdump", "main.go")); err != nil {
		return fmt.Errorf("run it from looprail/, or with go -C looprail: %w", err)
	}
	checkout, err := filepath.Abs("..")
	if err != nil {
		return err
	}
	if rel, err := filepath.Rel(checkout, dir); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("%s is inside the checkout; give a folder outside it", dir)
	}
	if err := os.MkdirAll(filepath.Join(dir, "inputs"), 0o755); err != nil {
		return err
	}
	for _, step := range [][2]string{
		{"^TestSpecDumpInputs$", "./internal/docgen/specdoc/"},
		{"^TestSpecDump$", "./internal/spec/"},
	} {
		cmd := exec.Command("go", "test", "-count=1", "-timeout=30m", "-run", step[0], step[1])
		cmd.Env = append(os.Environ(), "LOOPRAIL_SPEC_DUMP="+dir)
		cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
		if err := cmd.Run(); err != nil {
			return fmt.Errorf("go test -run %s %s: %w", step[0], step[1], err)
		}
	}
	return nil
}
