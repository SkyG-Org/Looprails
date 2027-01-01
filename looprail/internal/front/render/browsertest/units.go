package browsertest

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// The batches of the unit tests: under LOOPRAIL_NODE_BATCH, batch.ts fails
// a batch whose tests leave a global behind, and under pure no test of it
// may open a window (load.ts).
const (
	pureMode   = "pure"
	windowMode = "window"
)

// UnitCase is one line batch.ts reports: a test the batch found, or one
// it ended, passed or failed, skipped or not, with its file, its place in
// it and its name. A suite's line is a test's too.
type UnitCase struct {
	Event   string `json:"event"`
	File    string `json:"file"`
	Line    int    `json:"line"`
	Column  int    `json:"column"`
	Nesting int    `json:"nesting"`
	Name    string `json:"name"`
	Skipped bool   `json:"skipped"`
}

// Key is the case's file, place and name, which says which test it is.
func (c UnitCase) Key() string {
	return fmt.Sprintf("%s:%d:%d %s%s", c.File, c.Line, c.Column, strings.Repeat("  ", c.Nesting), c.Name)
}

// UnitBatch is what one Node process ran of the unit tests, pure or with
// windows: the files it was given, in order, its output, the error it
// exited with and each case batch.ts reported.
type UnitBatch struct {
	Files  []string
	Output []byte
	Err    error
	Cases  []UnitCase
	// Ended is why the context ended the process before it did, as a
	// deadline passed, or nil.
	Ended error
}

// UnitTimeout is how long a test gives a batch, as the faults' runs had:
// a test that never ends fails its batch then, not the binary's timeout.
const UnitTimeout = 2 * time.Minute

// RunPure runs the pure tests of files, *.test.ts that open no window,
// together in one Node process with no isolation, in the order given,
// with the reporter and the guard of root's batch.ts, root being the
// pages' ts/ folder. It strips LOOPRAIL_PAGE_MODULES, so no jsdom is to
// be had, and adds env to what the process inherits. It errs only when
// the process could not run or report; a failing test is in the batch.
func RunPure(ctx context.Context, node, root string, files []string, env ...string) (*UnitBatch, error) {
	return runBatch(ctx, node, root, pureMode, files, env)
}

// RunWindows is RunPure for the tests that open a jsdom window, which
// keep LOOPRAIL_PAGE_MODULES: each case opens a window of its own, and the
// files share the process as the pure ones do, under the same guard.
func RunWindows(ctx context.Context, node, root string, files []string, env ...string) (*UnitBatch, error) {
	return runBatch(ctx, node, root, windowMode, files, env)
}

func runBatch(ctx context.Context, node, root, mode string, files, env []string) (*UnitBatch, error) {
	batch, err := filepath.Abs(filepath.Join(root, "batch.ts"))
	if err != nil {
		return nil, err
	}
	abs := make([]string, len(files))
	for i, f := range files {
		if abs[i], err = filepath.Abs(f); err != nil {
			return nil, err
		}
	}
	dir, err := os.MkdirTemp("", "looprail-pure-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	report := filepath.Join(dir, "cases.jsonl")
	args := []string{
		"--max-old-space-size=384", "--no-global-search-paths", "--import", batch,
		"--test", "--test-isolation=none",
		"--test-reporter=spec", "--test-reporter-destination=stdout",
		"--test-reporter=" + batch, "--test-reporter-destination=" + report,
	}
	cmd := exec.CommandContext(ctx, node, append(args, abs...)...)
	for _, kv := range os.Environ() {
		if (mode == pureMode && strings.HasPrefix(kv, "LOOPRAIL_PAGE_MODULES=")) || strings.HasPrefix(kv, "LOOPRAIL_NODE_BATCH=") {
			continue
		}
		cmd.Env = append(cmd.Env, kv)
	}
	cmd.Env = append(cmd.Env, append([]string{"LOOPRAIL_NODE_BATCH=" + mode, "NO_COLOR=1"}, env...)...)
	// Once the context kills Node, its output is read for this long more.
	cmd.WaitDelay = 5 * time.Second
	out, runErr := cmd.CombinedOutput()
	var exit *exec.ExitError
	if runErr != nil && !errors.As(runErr, &exit) {
		return nil, fmt.Errorf("node --test: %w\n%s", runErr, out)
	}
	b := &UnitBatch{Files: abs, Output: out, Err: runErr, Ended: ctx.Err()}
	raw, err := os.ReadFile(report)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	sc := bufio.NewScanner(bytes.NewReader(raw))
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		var c UnitCase
		if err := json.Unmarshal(sc.Bytes(), &c); err != nil {
			return nil, fmt.Errorf("%s: %w: %s", report, err, sc.Text())
		}
		b.Cases = append(b.Cases, c)
	}
	return b, sc.Err()
}

// Ran is each test the batch ended, by Key, and how: passed, failed or
// skipped.
func (b *UnitBatch) Ran() map[string]string {
	ran := map[string]string{}
	for _, c := range b.Cases {
		if c.Event == "found" {
			continue
		}
		how := c.Event
		if c.Skipped {
			how = "skipped"
		}
		ran[c.Key()] = how
	}
	return ran
}

// Problems is what makes the batch fail, each as one line: a test that
// failed, a test found and not ended, ended and not found or found twice,
// a file given that ran no test, a test of a file not given, and a process
// that failed with no test failing, as when batch.ts finds a global left
// behind or Node cannot start, or that its context ended. A batch with
// none passed whole.
func (b *UnitBatch) Problems() []string {
	var problems []string
	found := map[string]int{}
	ended := map[string]int{}
	perFile := map[string]int{}
	given := map[string]bool{}
	for _, f := range b.Files {
		given[f] = true
	}
	failed := false
	for _, c := range b.Cases {
		k := c.Key()
		switch c.Event {
		case "found":
			found[k]++
		case "passed", "failed":
			ended[k]++
			if c.Event == "failed" {
				failed = true
				problems = append(problems, "failed: "+k)
			}
			// Node ends a file that failed to load, or declared no test,
			// as a test of its own named by its path, which is no test.
			if c.Nesting == 0 && given[c.File] && c.Name != c.File {
				perFile[c.File]++
			}
			if !given[c.File] {
				problems = append(problems, "a test of no file given: "+k)
			}
		default:
			problems = append(problems, "an unknown event "+c.Event+": "+k)
		}
	}
	for k, n := range found {
		switch {
		case ended[k] == 0:
			problems = append(problems, "found and never ended: "+k)
		case n != ended[k]:
			problems = append(problems, fmt.Sprintf("found %d times and ended %d: %s", n, ended[k], k))
		}
	}
	for k := range ended {
		if found[k] == 0 {
			problems = append(problems, "ended and never found: "+k)
		}
	}
	for _, f := range b.Files {
		if perFile[f] == 0 {
			problems = append(problems, "ran no test: "+f)
		}
	}
	if b.Ended != nil {
		problems = append(problems, fmt.Sprintf("the batch did not end: %v", b.Ended))
	}
	if b.Err != nil && !failed {
		problems = append(problems, fmt.Sprintf("node exited with no test failing: %v", b.Err))
	}
	slices.Sort(problems)
	return slices.Compact(problems)
}
