package browsertest

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// NodeFail is an assertion a Node test must fail on with a fault in: the
// test, by its name, and the start of its assertion's message. render's
// testdata/faults.json and sitetest's name them so.
type NodeFail struct {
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
func asserted(f nodeFailure, want []NodeFail) bool {
	return f.Error == "AssertionError" || f.Error == "Error" && slices.ContainsFunc(want, func(w NodeFail) bool {
		return strings.HasPrefix(f.Message, w.Message)
	})
}

// Caught says why out, what node --test printed with a fault in and its
// exit, does not show the fault caught as want says, or "" when it does:
// each failure of want, a test and the start of its assertion's message,
// is among the failing tests, and every failing test failed on an
// assertion (asserted). A test that passes, a syntax or type error, a fault
// that no longer applies, a timeout and a failure of another test are not
// a catch.
func Caught(out string, exited error, want []NodeFail) string {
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
