package kinds

import (
	"context"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/logs"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// gateRuntime is how a script-gate's script gives a value on one runtime.
type gateRuntime struct {
	// tables are the file's tables the runtime needs, none for a builtin.
	tables string
	// gives is a script that gives the JSON value json, written star in
	// Starlark.
	gives func(json, star string) string
	// gave is how a failure names what the script gave, as "the jq filter
	// gave".
	gave string
}

// gateRuntimes are the runtimes a script-gate runs on, by name: every
// builtin runtime, and sh, an external one. A builtin runtime this map
// lacks fails TestAScriptGateGivesItsVerdictOnEveryRuntime.
var gateRuntimes = map[string]gateRuntime{
	spec.RuntimeJQ: {
		gives: func(json, _ string) string { return json },
		gave:  "the jq filter gave",
	},
	spec.RuntimeStarlark: {
		gives: func(_, star string) string { return "def main(input):\n    return " + star },
		gave:  "the starlark script returned",
	},
	"sh": {
		tables: shRuntime,
		gives:  func(json, _ string) string { return "echo '" + json + "'" },
		gave:   "printed",
	},
}

// gateText is a script-gate g on runtime whose script is source, with the
// fields more.
func gateText(runtime, source, more string) string {
	return gateRuntimes[runtime].tables + "\n[[step.g]]\nkind = \"script-gate\"\ndescription = \"Checks.\"\nruntime = \"" + runtime + "\"\nscript = '''\n" + source + "\n'''\n" + more
}

// gateMessage is the error of a gate on runtime that gave what.
func gateMessage(runtime, what string) string {
	return gateRuntimes[runtime].gave + " " + what
}

// On every runtime, builtin or external, a script-gate passes on true,
// with accepted set, and rejects on false, which its on_fail sends back
// upstream; any other value is an error, which names it, and no
// rejection. Every builtin runtime looprail registers has its cases.
func TestAScriptGateGivesItsVerdictOnEveryRuntime(t *testing.T) {
	t.Parallel()
	runtimes := []string{"sh"}
	for _, name := range spec.BuiltinRuntimes() {
		if _, ok := gateRuntimes[name]; !ok {
			t.Errorf("the builtin runtime %s has no script-gate cases in gateRuntimes", name)
			continue
		}
		runtimes = append(runtimes, name)
	}
	runners := Runners()
	runners[spec.KindScriptGate] = Script{grace: 10 * time.Millisecond}
	for _, name := range runtimes {
		rt := gateRuntimes[name]
		t.Run(name+"/true", func(t *testing.T) {
			t.Parallel()
			r := runLooprailWith(t, gateText(name, rt.gives("true", "True"), "")+"\n[[step.after]]\nkind = \"shell\"\ndescription = \"Runs when g accepted.\"\nneeds = [\"g\"]\nwhen = \"{{ steps.g.accepted }}\"\nrun = [\"true\"]\n", nil, nil, runners)
			g := r.st.get("g")
			if r.code != 0 || g.Status != engine.Passed || !g.Accepted || r.st.get("after").Status != engine.Passed {
				t.Fatalf("exit %d, g %+v, after %+v; want g accepted and after run", r.code, g, r.st.get("after"))
			}
			if ev := r.st.lastEvent(t, "g"); !strings.Contains(ev, `"accepted":true`) {
				t.Errorf("the step event %s, want accepted true", ev)
			}
			if want := "runtime " + name + ": an inline script"; g.Runtime != name || g.Input != want {
				t.Errorf("runtime %q, input %q; want %s and %q", g.Runtime, g.Input, name, want)
			}
			if log := outputLog(t, r.runDir, "g"); !strings.HasPrefix(log, "$ ") {
				t.Errorf("output.log %q, want it to start with the step's command", log)
			}
		})
		t.Run(name+"/false", func(t *testing.T) {
			t.Parallel()
			r := runLooprailWith(t, "\n[[step.trim]]\nkind = \"shell\"\ndescription = \"Trims.\"\nrun = [\"true\"]\n"+gateText(name, rt.gives("false", "False"), "needs = [\"trim\"]\non_fail = \"trim\"\nmax_loops = 1\n"), nil, nil, runners)
			g := r.st.get("g")
			if r.code != 1 || g.Status != engine.Failed || g.Outcome != engine.Rejected || g.Accepted {
				t.Fatalf("exit %d, g %+v; want it rejected", r.code, g)
			}
			if want := gateMessage(name, "false"); !strings.Contains(g.Error, want) {
				t.Errorf("error %q, want it to hold %q", g.Error, want)
			}
			if trim := r.st.get("trim"); trim.Loops != 2 || g.Returns != 1 {
				t.Errorf("trim ran %d times and g returned %d times, want on_fail to send the run back once", trim.Loops, g.Returns)
			}
			if ev := r.st.lastEvent(t, "g"); !strings.Contains(ev, `"accepted":false`) {
				t.Errorf("the step event %s, want accepted false", ev)
			}
			results := stepRecords(t, r.runDir, "g", logs.KindResult)
			if len(results) == 0 || results[len(results)-1].Text != engine.Rejected {
				t.Errorf("result records %+v, want the last rejected", results)
			}
		})
		for _, v := range []struct{ json, star, kind string }{
			{"null", "None", "null"}, {"1", "1", "a number"}, {`"true"`, `"true"`, "a string"}, {"[]", "[]", "an array"}, {"{}", "{}", "an object"},
		} {
			t.Run(name+"/"+v.json, func(t *testing.T) {
				t.Parallel()
				r := runLooprailWith(t, gateText(name, rt.gives(v.json, v.star), ""), nil, nil, runners)
				g := r.st.get("g")
				if r.code != 1 || g.Status != engine.Failed || g.Outcome == engine.Rejected {
					t.Fatalf("exit %d, g %+v; want an error, not a rejection", r.code, g)
				}
				if want := gateMessage(name, v.kind+", not true or false; a script-gate's script gives one JSON boolean"); !strings.Contains(g.Error, want) {
					t.Errorf("error %q, want it to hold %q", g.Error, want)
				}
			})
		}
	}
}

// A script-gate's retries run a rejected or errored attempt again, and the
// last attempt decides: on a builtin runtime, whose result never changes,
// three rejections reject; on an external one, whose script counts its
// attempts in a file, two rejections then true pass, and two rejections
// then an error is an error.
func TestAScriptGateRetriesAndTheLastAttemptDecides(t *testing.T) {
	t.Parallel()
	runners := Runners()
	runners[spec.KindScriptGate] = Script{grace: 10 * time.Millisecond}
	for _, name := range spec.BuiltinRuntimes() {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := runLooprailWith(t, gateText(name, gateRuntimes[name].gives("false", "False"), "retries = 2\n"), nil, nil, runners)
			if g := r.st.get("g"); r.code != 1 || g.Outcome != engine.Rejected {
				t.Fatalf("exit %d, g %+v; want it rejected", r.code, g)
			}
			log := outputLog(t, r.runDir, "g")
			for _, n := range []string{"2", "3"} {
				if !strings.Contains(log, "looprail: attempt "+n+" of 3\n") {
					t.Errorf("output.log %q, want attempt %s of 3", log, n)
				}
			}
			if n := strings.Count(log, "looprail: "+gateMessage(name, "false")); n != 3 {
				t.Errorf("%d attempts rejected, want 3: %q", n, log)
			}
		})
	}
	for _, c := range []struct {
		name, last string
		code       int
		outcome    string
	}{
		{"three rejections", "echo false", 1, engine.Rejected},
		{"then true", "echo true", 0, ""},
		{"then an error", "exit 1", 1, ""},
	} {
		t.Run("sh/"+c.name, func(t *testing.T) {
			t.Parallel()
			work := t.TempDir()
			script := "n=$(cat n 2>/dev/null || echo 0); n=$((n + 1)); echo $n > n\nif [ $n -lt 3 ]; then echo false; exit 0; fi\n" + c.last
			r := runLooprailWith(t, gateText("sh", script, "retries = 2\ncwd = \""+work+"\"\n"), nil, nil, runners)
			g := r.st.get("g")
			if r.code != c.code || g.Outcome != c.outcome || g.Accepted != (c.code == 0) {
				t.Fatalf("exit %d, g %+v; want exit %d with outcome %q", r.code, g, c.code, c.outcome)
			}
			if n := readFile(t, work+"/n"); n != "3\n" {
				t.Errorf("the script ran %q times, want 3", n)
			}
		})
	}
}

// A script-gate's timeout, and the failures particular to its runtime, are
// errors, not rejections.
func TestAScriptGateErrsOnEachRuntimesFailures(t *testing.T) {
	t.Parallel()
	runners := Runners()
	runners[spec.KindScriptGate] = Script{grace: 10 * time.Millisecond, maxSteps: 10_000}
	for _, c := range []struct {
		name, runtime, source, more, want string
	}{
		{"starlark budget", spec.RuntimeStarlark, "def main(input):\n    for i in range(1000000):\n        pass\n    return True", "", "ran past its step budget"},
		{"starlark error", spec.RuntimeStarlark, "def main(input):\n    fail(\"no\")", "", "the starlark script failed: script:2:9: runtime: fail: no"},
		{"jq timeout", spec.RuntimeJQ, "last(range(1e12)) > 0", "timeout = \"100ms\"\n", "the jq filter timed out after 100ms"},
		{"jq two values", spec.RuntimeJQ, "true, false", "", "the jq filter gave 2 values where 1 is needed"},
		{"jq none", spec.RuntimeJQ, "empty", "", "the jq filter gave none"},
		{"sh timeout", "sh", "sleep 5\necho true", "timeout = \"100ms\"\n", "timed out after 100ms"},
		{"sh exit", "sh", "exit 1", "", "exited 1"},
		{"sh two values", "sh", "echo 'true false'", "", "printed more than one JSON value"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			r := runLooprailWith(t, gateText(c.runtime, c.source, c.more), nil, nil, runners)
			g := r.st.get("g")
			if r.code != 1 || g.Status != engine.Failed || g.Outcome == engine.Rejected || g.Accepted {
				t.Fatalf("exit %d, g %+v; want an error, not a rejection", r.code, g)
			}
			if !strings.Contains(g.Error, c.want) {
				t.Errorf("error %q, want it to hold %q", g.Error, c.want)
			}
		})
	}
}

// The items of a for_each script-gate take a slot each of [limits.script],
// and the gate is rejected when its failing item, the last, was, and errs
// when that item erred.
func TestAScriptGatesItemsKeepToTheLimitAndTheFirstFailureDecides(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, filter, outcome, want string
	}{
		{"rejected", ". < 10", engine.Rejected, "the jq filter gave false"},
		{"erred", `if . == 10 then error("ten") else true end`, "", "the jq filter failed: error: ten"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f, err := spec.Parse([]byte(`[metadata]
spec_version = "`+spec.Version+`"
name = "t"

[limits.script]
max_parallel = 2

[state.items]
description = "The items."
schema = { type = "array", items = { type = "integer" } }
default = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

[[step.g]]
kind = "script-gate"
description = "Checks each item."
runtime = "jq"
for_each = "{{ state.items }}"
input = "{{ each }}"
script = '`+c.filter+`'
`), spec.Source{Dir: t.TempDir()})
			if err != nil {
				t.Fatal(err)
			}
			run := &concurrent{Runner: Script{}}
			st := &states{}
			e := &engine.Engine{File: f, Runners: map[string]engine.Runner{spec.KindScriptGate: run}, Observer: st, RunDir: t.TempDir(), Output: io.Discard, Limits: f.Limits}
			if code := e.Run(context.Background()); code != 1 {
				t.Fatalf("exit %d: %+v", code, st.get("g"))
			}
			if run.runs != 10 || run.most > 2 {
				t.Errorf("%d items ran, at most %d at once; want 10, at most 2", run.runs, run.most)
			}
			if g := st.get("g"); g.Outcome != c.outcome || !strings.Contains(g.Error, c.want) {
				t.Errorf("g %+v, want outcome %q and an error holding %q", g, c.outcome, c.want)
			}
		})
	}
}

// A for_each script-gate with an item that errs and one that rejects takes
// the outcome of the one that failed first: an error first errs, and a
// rejection first rejects the gate. One slot runs the items in order, so
// the first is the first to fail, and its failure stops the other.
func TestAScriptGatesFirstFailingItemDecidesBetweenAnErrorAndARejection(t *testing.T) {
	t.Parallel()
	const filter = `if . == "err" then error("no") else . == "ok" end`
	for _, c := range []struct {
		name, items, outcome, want string
	}{
		{"error first", `["err", "reject"]`, "", "the jq filter failed: error: no"},
		{"rejection first", `["reject", "err"]`, engine.Rejected, "the jq filter gave false"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f, err := spec.Parse([]byte(`[metadata]
spec_version = "`+spec.Version+`"
name = "t"

[limits.script]
max_parallel = 1

[state.items]
description = "The items."
schema = { type = "array", items = { type = "string" } }
default = `+c.items+`

[[step.g]]
kind = "script-gate"
description = "Checks each item."
runtime = "jq"
for_each = "{{ state.items }}"
input = "{{ each }}"
script = '`+filter+`'
`), spec.Source{Dir: t.TempDir()})
			if err != nil {
				t.Fatal(err)
			}
			st := &states{}
			e := &engine.Engine{File: f, Runners: map[string]engine.Runner{spec.KindScriptGate: Script{}}, Observer: st, RunDir: t.TempDir(), Output: io.Discard, Limits: f.Limits}
			if code := e.Run(context.Background()); code != 1 {
				t.Fatalf("exit %d: %+v", code, st.get("g"))
			}
			if g := st.get("g"); g.Outcome != c.outcome || g.Accepted || !strings.Contains(g.Error, c.want) {
				t.Errorf("g %+v, want outcome %q and an error holding %q", g, c.outcome, c.want)
			}
		})
	}
}

// Through the real runner, a script-gate's error skips its backward
// on_fail and asks a person at once, while its rejection sends the run back
// to trim until max_loops runs out, and only then asks (LRP-0048).
func TestAScriptGatesErrorAsksAndItsRejectionLoopsBack(t *testing.T) {
	t.Parallel()
	runners := Runners()
	runners[spec.KindScriptGate] = Script{grace: 10 * time.Millisecond}
	for _, c := range []struct {
		name, source, more, err string
		trims, returns          int
	}{
		{"runtime error", `error("no")`, "", "the jq filter failed: error: no", 1, 0},
		{"timeout", "last(range(1e12)) > 0", "timeout = \"100ms\"\n", "the jq filter timed out after 100ms", 1, 0},
		{"rejection", "false", "", "the jq filter gave false", 3, 2},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			p := &person{answer: func(context.Context, engine.Question) (engine.Answer, error) {
				return engine.Answer{Action: "stop"}, nil
			}}
			text := "\n[[step.trim]]\nkind = \"shell\"\ndescription = \"Trims.\"\nrun = [\"true\"]\n" +
				gateText(spec.RuntimeJQ, c.source, "needs = [\"trim\"]\non_fail = \"trim\"\nmax_loops = 2\n"+c.more)
			r := runLooprailWith(t, text, nil, p, runners)
			g := r.st.get("g")
			if r.code != 1 || g.Status != engine.Failed || !strings.Contains(g.Error, c.err) {
				t.Fatalf("exit %d, g %+v; want g failed with %q", r.code, g, c.err)
			}
			if trim := r.st.get("trim"); trim.Loops != c.trims || g.Returns != c.returns {
				t.Errorf("trim ran %d times and g returned %d times, want %d and %d", trim.Loops, g.Returns, c.trims, c.returns)
			}
			if asked := p.questions(); len(asked) != 1 || asked[0].Step != "g" {
				t.Errorf("asked %+v, want one question about g", asked)
			}
		})
	}
}
