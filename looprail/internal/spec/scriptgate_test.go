package spec

import (
	"errors"
	"strings"
	"testing"
)

const (
	gateTop = "[metadata]\nspec_version = \"1.2.8\"\nname = \"x\"\n"
	// gateSteps are trim, which measure needs, and measure, whose sizes
	// LRP-0048's budget reads.
	gateSteps = `
[[step.trim]]
kind = "shell"
description = "Trims."
run = ["true"]

[[step.measure]]
kind = "shell"
description = "Measures."
needs = ["trim"]
run = ["true"]

[step.measure.outputs]
sizes = { description = "The sizes.", schema = { type = "array", items = { type = "integer" } } }
`
	// budget is LRP-0048's example.
	budget = `
[[step.budget]]
kind = "script-gate"
description = "Passes when no file is over budget."
needs = ["measure"]
runtime = "jq"
input = { sizes = "{{ steps.measure.outputs.sizes }}" }
script = '.sizes | all(. <= 1000)'
on_fail = "trim"
retries = 2
`
	gateStep = "\n[[step.g]]\nkind = \"script-gate\"\ndescription = \"Checks.\"\n"
)

// LRP-0048's budget loads on spec 1.2.8, under the script limits, sending
// its rejection back to trim; on 1.2.7 it fails naming the kind and 1.2.8.
func TestScriptGateLoads(t *testing.T) {
	f, err := parse(t, gateTop+gateSteps+budget)
	if err != nil {
		t.Fatal(err)
	}
	s := f.Steps[2]
	if s.Kind != KindScriptGate || !s.RunsScript() || !IsGate(s.Kind) || s.Ahead {
		t.Errorf("step %+v: want a script-gate whose on_fail goes back", s)
	}
	if s.KindLimit() != KindLimitScript || s.LimitKey() != "script" || s.StartsProcess() || s.Attempts() != 3 {
		t.Errorf("kind limit %q, limit key %q, starts a process %v, attempts %d", s.KindLimit(), s.LimitKey(), s.StartsProcess(), s.Attempts())
	}
	if _, ok := s.ScriptInput.(map[string]any); !ok || s.ScriptText != ".sizes | all(. <= 1000)" {
		t.Errorf("input %#v, text %q", s.ScriptInput, s.ScriptText)
	}
	_, err = parse(t, strings.Replace(gateTop, "1.2.8", "1.2.7", 1)+gateSteps+budget)
	if err == nil || !strings.Contains(err.Error(), "step.budget.kind: ") || !strings.Contains(err.Error(), "needs spec_version 1.2.8") {
		t.Errorf("got %v, want step.budget.kind to need 1.2.8", err)
	}
}

// A script-gate on an external runtime starts a process, and its runtime
// counts as used.
func TestScriptGateUsesItsRuntime(t *testing.T) {
	f, err := parse(t, gateTop+gateStep+"runtime = \"helper\"\nscript = \"print('true')\"\n"+helper)
	if err != nil {
		t.Fatal(err)
	}
	if s := f.Steps[0]; s.ExternalRuntime == nil || !s.StartsProcess() || s.KindLimit() != KindLimitScript {
		t.Errorf("step %+v: want it on the helper runtime, starting a process", s)
	}
}

// Each load rule of LRP-0048 fails a script-gate that breaks it, at its
// field: the fields it does not have, those a script step needs, and the
// builtin runtimes' checks of its text.
func TestScriptGateLoadRules(t *testing.T) {
	jq := gateStep + "runtime = \"jq\"\nscript = \"true\"\n"
	state := "\n[state.n]\ndescription = \"N.\"\nschema = { type = \"integer\" }\n"
	for _, c := range []struct {
		name, text, rule, field string
	}{
		{"outputs", jq + "\n[step.g.outputs]\nn = { description = \"N.\", schema = { type = \"integer\" } }\n", "kind-has-no", "step.g.outputs"},
		{"state_update", jq + "state_update = { set = { n = \"{{ outputs.n }}\" } }\n" + state, "kind-has-no", "step.g.state_update"},
		{"accept_exit", jq + "accept_exit = [0]\n", "kind-has-no", "step.g.accept_exit"},
		{"accept", jq + "accept = \"ok\"\n", "kind-has-no", "step.g.accept"},
		{"agent", jq + "agent = { name = \"coder\" }\n", "kind-has-no", "step.g.agent"},
		{"brief", jq + "brief = \"b.md\"\n", "kind-has-no", "step.g.brief"},
		{"failover agent", jq + "failover = \"agent\"\n", "failover-agent", "step.g.failover"},
		{"no runtime", gateStep + "script = \"true\"\n", "kind-needs", "step.g.runtime"},
		{"no source", gateStep + "runtime = \"jq\"\n", "script-source", "step.g"},
		{"both sources", jq + "file = \"x.jq\"\n", "script-source", "step.g.file"},
		{"no such runtime", gateStep + "runtime = \"anything\"\nscript = \"x\"\n", "script-runtime", "step.g.runtime"},
		{"env in input", jq + "input = { a = \"{{ env.TOKEN }}\" }\n", "script-input", "step.g.input.a"},
		{"starlark syntax", gateStep + "runtime = \"starlark\"\nscript = '''\ndef main(input)\n    return True\n'''\n", "script-source", "step.g.script"},
		{"starlark no main", gateStep + "runtime = \"starlark\"\nscript = \"def other(input):\\n    return True\\n\"\n", "script-source", "step.g.script"},
		{"jq syntax", gateStep + "runtime = \"jq\"\nscript = \".a |\"\n", "script-source", "step.g.script"},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := parse(t, gateTop+c.text)
			var errs Errors
			if !errors.As(err, &errs) {
				t.Fatalf("got %v, want it to fail %s", err, c.rule)
			}
			found := false
			for _, fe := range errs {
				found = found || fe.Rule == c.rule && fe.Field == c.field
			}
			if !found {
				t.Errorf("got %v, want %s at %s", err, c.rule, c.field)
			}
		})
	}
}

// A script-gate without for_each may send its rejection ahead to a step
// downstream, with max_loops; one with for_each may not.
func TestScriptGateSendsItsRejectionAhead(t *testing.T) {
	ahead := `
[[step.after]]
kind = "shell"
description = "Runs after the gate."
needs = ["g"]
run = ["true"]

[[step.g]]
kind = "script-gate"
description = "Checks."
runtime = "jq"
script = "true"
on_fail = "after"
`
	plan := "\n[[step.p]]\nkind = \"shell\"\ndescription = \"Plans.\"\nrun = [\"true\"]\n\n[step.p.outputs]\nitems = { description = \"Items.\", schema = { type = \"array\" } }\n"
	f, err := parse(t, gateTop+ahead+"max_loops = 2\n")
	if err != nil {
		t.Fatal(err)
	}
	if g := f.Steps[1]; !g.Ahead {
		t.Errorf("step %+v: want its rejection to go ahead", g)
	}
	for _, c := range []struct{ name, text, rule, field string }{
		{"no max_loops", ahead, "ahead-max-loops", "step.g.max_loops"},
		{"for_each", ahead + "max_loops = 2\nneeds = [\"p\"]\nfor_each = \"{{ steps.p.outputs.items }}\"\n" + plan, "on-fail-ahead", "step.g.on_fail"},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := parse(t, gateTop+c.text)
			var errs Errors
			if !errors.As(err, &errs) || len(errs) != 1 || errs[0].Rule != c.rule || errs[0].Field != c.field {
				t.Errorf("got %v, want only %s at %s", err, c.rule, c.field)
			}
		})
	}
}

// A script-gate's on_fail takes only its rejection, while any other
// step's takes every failure. The engine refuses a limited one apart.
func TestOnlyAScriptGatesRejectionTakesItsOnFail(t *testing.T) {
	for _, c := range []struct {
		kind, outcome string
		want          bool
	}{
		{KindScriptGate, OutcomeRejected, true},
		{KindScriptGate, "", false},
		{KindScriptGate, OutcomeTimedOut, false},
		{KindScriptGate, OutcomeLimited, false},
		{KindShellGate, OutcomeRejected, true},
		{KindShellGate, "", true},
		{KindShellGate, OutcomeTimedOut, true},
		{KindShellGate, OutcomeLimited, true},
		{KindAgentGate, "", true},
		{KindAgentGate, OutcomeLimited, true},
	} {
		if got := TakesOnFail(c.kind, c.outcome); got != c.want {
			t.Errorf("TakesOnFail(%s, %q) is %v, want %v", c.kind, c.outcome, got, c.want)
		}
	}
}
