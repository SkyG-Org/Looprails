package render

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

// fault is one entry of testdata/faults.json: a change to the decisions of
// a page, which the Node tests named by tests must reject. file is the
// TypeScript file under internal/front/ it changes, and find and replace
// the text it changes, once, which is the same in its compiled script.
// fails are the assertions the Node tests must fail on: a test, by its
// name, and the start of its assertion's message. new and old are the Go
// tests that hold the same decisions, the replacements and the journeys
// they sit beside, which nix/dev/web_faults.py runs on the fault too, as
// they need the page built again and Chromium.
type fault struct {
	ID      string     `json:"id"`
	Group   string     `json:"group"`
	Says    string     `json:"says"`
	File    string     `json:"file"`
	Find    string     `json:"find"`
	Replace string     `json:"replace"`
	Tests   []string   `json:"tests"`
	Fails   []nodeFail `json:"fails"`
	New     []goRun    `json:"new"`
	Old     []goRun    `json:"old"`
}

// goRun is a Go test a fault names. fails are the lines it prints when it
// fails on the fault as it should, each under a test or its subtests, as
// web_faults.py reads them; a test that passes with the fault has none.
type goRun struct {
	Package string   `json:"package"`
	Run     string   `json:"run"`
	Fails   []goFail `json:"fails,omitempty"`
}

type goFail struct {
	Test string `json:"test"`
	Line string `json:"line"`
}

type nodeFail struct {
	Test    string `json:"test"`
	Message string `json:"message"`
}

// nodeFailure is a failing test node --test's spec reporter lists under
// "failing tests": its name, the error it threw, such as AssertionError,
// with no name when it threw none, as when it timed out, and the first
// line of its message.
type nodeFailure struct {
	Test, Error, Message string
}

var (
	failedTest = regexp.MustCompile(`^\s*✖ (.*) \([\d.]+m?s\)$`)
	thrown     = regexp.MustCompile(`^(\w*Error)(?: \[\w+\])?: ?(.*)$`)
)

// nodeFailures reads the failing tests of what node --test printed with
// the spec reporter, from each "failing tests" list it holds. Each failure
// it lists follows the place of its test, "test at", so the tests it lists
// as it runs them are not read as failures.
func nodeFailures(out string) []nodeFailure {
	var fails []nodeFailure
	sections := strings.Split(out, "✖ failing tests:")
	for _, section := range sections[1:] {
		lines := strings.Split(section, "\n")
		for i, line := range lines {
			m := failedTest.FindStringSubmatch(line)
			if m == nil || i == 0 || !strings.HasPrefix(strings.TrimSpace(lines[i-1]), "test at ") {
				continue
			}
			next := ""
			for _, l := range lines[i+1:] {
				if l = strings.TrimSpace(l); l != "" {
					next = l
					break
				}
			}
			f := nodeFailure{Test: m[1], Message: next}
			if e := thrown.FindStringSubmatch(next); e != nil {
				f.Error, f.Message = e[1], e[2]
			}
			fails = append(fails, f)
		}
	}
	return fails
}

// asserted says whether a failing test failed on an assertion: node:assert's
// AssertionError, or a plain Error whose message is the assertion want
// names, as the check scripts' helpers assert by throwing one. Any other
// error, a plain Error want does not name, or none, as a timeout, is not.
// nix/dev/web_faults.py reads Node's output by the same rule (asserted).
func asserted(f nodeFailure, want []nodeFail) bool {
	return f.Error == "AssertionError" || f.Error == "Error" && slices.ContainsFunc(want, func(w nodeFail) bool {
		return strings.HasPrefix(f.Message, w.Message)
	})
}

// caught says why out, what node --test printed with a fault in and its
// exit, does not show the fault caught as want says, or "" when it does:
// each failure of want, a test and the start of its assertion's message,
// is among the failing tests, and every failing test failed on an
// assertion (asserted). A test that passes, a syntax or type error, a fault
// that no longer applies, a timeout and a failure of another test are not
// a catch.
func caught(out string, exited error, want []nodeFail) string {
	if exited == nil {
		return "it passed with the fault"
	}
	fails := nodeFailures(out)
	if len(fails) == 0 {
		return fmt.Sprintf("it failed with no failing test: %v", exited)
	}
	for _, f := range fails {
		if !asserted(f, want) {
			return fmt.Sprintf("%q failed on %s, not an assertion", f.Test, cmp.Or(f.Error, f.Message, "nothing"))
		}
	}
	for _, w := range want {
		if !slices.ContainsFunc(fails, func(f nodeFailure) bool {
			return f.Test == w.Test && strings.HasPrefix(f.Message, w.Message)
		}) {
			return fmt.Sprintf("it failed, but not on %q: %q", w.Test, w.Message)
		}
	}
	return ""
}

// script is the text a Node test runs of the TypeScript file under
// internal/front/: the compiled script of a page's file, as load.ts finds
// it in its tsconfig's outDir, or the file itself, as a test imports one
// of testdata.
func script(t *testing.T, file string) string {
	t.Helper()
	src, err := filepath.Abs(filepath.Join("..", filepath.FromSlash(file)))
	if err != nil {
		t.Fatal(err)
	}
	path := src
	if rest, ok := strings.CutPrefix(file, "ts/"); ok {
		page := "expert"
		for _, p := range []string{"simple", "linemap", "mcpapp"} {
			if strings.HasPrefix(rest, p+"/") {
				page = p
			}
		}
		c, err := tsbuild.Read(filepath.Join("..", "ts", page))
		if err != nil {
			t.Fatal(err)
		}
		rel, err := filepath.Rel(c.Root(), src)
		if err != nil {
			t.Fatal(err)
		}
		path = filepath.Join(c.Out(), strings.TrimSuffix(rel, ".ts")+".js")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The pure transitions of the Line map, the run's controls, the read of a
// state entry's history and the Expert page's requests, failures, signals,
// offer to update the files and review of a new run, and the fake search
// the page's checks answer with, are held by Node tests with no window. Each fault of
// testdata/faults.json changes one decision of them, as load.ts puts it in
// the script it runs (LOOPRAIL_FAULT), and the tests it names must fail on
// the assertions it names (caught): not pass, and not fail for another
// reason, as a fault that no longer applies. docs/contributing/web-baseline/state-transitions.md
// says which old tests reject the same faults, and for the requests'
// groups docs/contributing/web-baseline/data/request-flows/faults.json
// holds what nix/dev/web_faults.py found.
func TestTheNodeTestsRejectTheirFaults(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	b, err := os.ReadFile(filepath.Join("testdata", "faults.json"))
	if err != nil {
		t.Fatal(err)
	}
	var faults []fault
	if err := json.Unmarshal(b, &faults); err != nil {
		t.Fatal(err)
	}
	groups := map[string]int{}
	seen := map[string]bool{}
	for _, f := range faults {
		if seen[f.ID] || f.ID == "" || f.Find == "" || f.Find == f.Replace || len(f.Tests) == 0 || len(f.Fails) == 0 || len(f.Old) == 0 {
			t.Fatalf("fault %+v: each needs its own id, a change, its Node tests, the assertions they fail on and the old tests beside them", f)
		}
		seen[f.ID] = true
		groups[f.Group]++
	}
	for _, g := range []string{"map", "controls", "history", "requests", "failure", "signal", "migrate", "drafts"} {
		if groups[g] == 0 {
			t.Errorf("no fault of the group %s", g)
		}
	}
	for _, f := range faults {
		t.Run(f.ID, func(t *testing.T) {
			t.Parallel()
			if n := strings.Count(script(t, f.File), f.Find); n != 1 {
				t.Fatalf("%q is in the script of %s %d times, not once", f.Find, f.File, n)
			}
			spec, err := json.Marshal(map[string]string{"file": f.File, "find": f.Find, "replace": f.Replace})
			if err != nil {
				t.Fatal(err)
			}
			var files []string
			for _, p := range f.Tests {
				files = append(files, filepath.Join("..", "ts", filepath.FromSlash(p)))
			}
			ctx, cancel := context.WithTimeout(t.Context(), browsertest.UnitTimeout)
			defer cancel()
			// The tests run as TestPageModulesInNode runs them, in a
			// pure batch, with the fault in the one script.
			b, err := browsertest.RunPure(ctx, node, filepath.Join("..", "ts"), files, "LOOPRAIL_FAULT="+string(spec))
			if err != nil {
				t.Fatal(err)
			}
			out := b.Output
			why := caught(string(out), b.Err, f.Fails)
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				why = "it timed out"
			}
			if why != "" {
				t.Errorf("%s did not catch %q (%s): %s\n%s", strings.Join(f.Tests, ", "), f.ID, f.Says, why, out)
			}
		})
	}
}

// caught takes a fault as caught only on the assertion the fault names: not
// on a pass, an assertion of another test, an error that is no assertion, a
// file that does not load, a timeout or a fault whose text is gone. The
// outputs are node --test's spec reporter's, cut to what caught reads.
func TestCaughtNeedsTheAssertionTheFaultNames(t *testing.T) {
	want := []nodeFail{{Test: "End stops at the last", Message: "outputs ArrowRight"}}
	failing := func(blocks ...string) string {
		return "✔ another (0.1ms)\nℹ tests 2\n\n✖ failing tests:\n\n" + strings.Join(blocks, "\n")
	}
	block := func(name, thrown string) string {
		return "test at linemap/nav.test.ts:64:1\n✖ " + name + " (1.6ms)\n  " + thrown + "\n      at TestContext.<anonymous> (file:///x/nav.test.ts:86:12)\n"
	}
	failed := errors.New("exit status 1")
	for _, c := range []struct {
		name, out string
		err       error
		why       string
	}{
		{"the assertion", failing(block("End stops at the last", "AssertionError [ERR_ASSERTION]: outputs ArrowRight")), failed, ""},
		{"with another assertion beside it", failing(
			block("End stops at the last", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"),
			block("Home stops at the first", "AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:"),
		), failed, ""},
		{"a pass", "✔ End stops at the last (0.1ms)\nℹ tests 1\nℹ fail 0\n", nil, "it passed with the fault"},
		{"another test's assertion", failing(block("Home stops at the first", "AssertionError [ERR_ASSERTION]: outputs ArrowRight")), failed, `it failed, but not on "End stops at the last": "outputs ArrowRight"`},
		{"another assertion of the test", failing(block("End stops at the last", "AssertionError [ERR_ASSERTION]: inputs ArrowLeft")), failed, `it failed, but not on "End stops at the last": "outputs ArrowRight"`},
		{"a check's thrown assertion", failing(block("End stops at the last", "Error: outputs ArrowRight is inputs")), failed, ""},
		{"an error the fault does not name", failing(block("End stops at the last", "Error: Cannot find module './nav.js'")), failed, `"End stops at the last" failed on Error, not an assertion`},
		{"a type error", failing(block("End stops at the last", "TypeError [Error]: Cannot read properties of null (reading 'x')")), failed, `"End stops at the last" failed on TypeError, not an assertion`},
		{"a syntax error", failing(block("linemap/nav.test.ts", "SyntaxError: Unexpected token ')'")), failed, `"linemap/nav.test.ts" failed on SyntaxError, not an assertion`},
		{"a fault that no longer applies", failing(block("linemap/nav.test.ts", "'test failed'")), failed, `"linemap/nav.test.ts" failed on 'test failed', not an assertion`},
		{"a timeout", failing(block("End stops at the last", "'test timed out after 50ms'")), failed, `"End stops at the last" failed on 'test timed out after 50ms', not an assertion`},
		{"no failing test", "node: bad option: --tset\n", failed, "it failed with no failing test: exit status 1"},
		{"a test it ran, before the list", "✖ End stops at the last (1.6ms)\n✖ failing tests:\n\n" + block("Home stops at the first", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"), failed, `it failed, but not on "End stops at the last": "outputs ArrowRight"`},
	} {
		if got := caught(c.out, c.err, want); got != c.why {
			t.Errorf("%s: caught says %q, want %q", c.name, got, c.why)
		}
	}
}
