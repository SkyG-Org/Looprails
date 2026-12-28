package flow

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/agent/acptest"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
)

// providerRows is a named agent whose first llm row fails its prompt as
// the fake's flags say, and whose second answers, and one agent step on it.
const providerRows = `
[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
command = %s

[[agents.coder.llm]]
command = %s

[[step.work]]
kind = "agent"
description = "Works."
agent = { name = "coder" }
brief = "brief.md"
`

// An unattended run with run.on_provider_error at its default asks nobody
// about a provider error: the agent moves to its next llm row, in a
// looprail step's run too, and the record holds no question for it.
func TestAnUnattendedRunSwitchesRowsOnAProviderError(t *testing.T) {
	t.Parallel()
	fake := func(flags ...string) string {
		argv, err := json.Marshal(acptest.Command(t, "TestFakeAgent", flags...))
		if err != nil {
			t.Fatal(err)
		}
		return string(argv)
	}
	answers := fake("-reply", "done {}")
	parent := fmt.Sprintf(providerRows, fake("-error", "upstream unavailable"), answers) +
		"\n[[step.w]]\nkind = \"looprail\"\ndescription = \"Runs the child.\"\nlooprail = \"child.toml\"\nneeds = [\"work\"]\n"
	child := strings.ReplaceAll(fmt.Sprintf(providerRows, fake("-crash"), answers), "coder", "helper")
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "brief.md"), []byte("Do it."), 0o600); err != nil {
		t.Fatal(err)
	}
	brief := fmt.Sprintf("%q", filepath.Join(dir, "brief.md"))
	p := newParent(t, strings.ReplaceAll(parent, `"brief.md"`, brief), strings.ReplaceAll(child, `"brief.md"`, brief), true)
	code, err := Run(context.Background(), Config{File: p.file, Static: map[string]any{}, Dir: p.runDir(), Mode: Fresh, Front: p.front,
		Output: io.Discard, Report: &p.report, Unattended: true})
	if err != nil {
		t.Fatal(err)
	}
	if code != 0 {
		t.Fatalf("exit %d, steps %+v", code, p.report.Steps)
	}
	if len(p.front.asked) != 0 {
		t.Errorf("the front end was asked %+v", p.front.asked)
	}
	for _, step := range []string{"work", "w/work"} {
		if status, msg := p.status(step, nil); status != engine.Passed {
			t.Errorf("%s is %s: %s", step, status, msg)
		}
	}
	st, err := rundir.Read(p.runDir())
	if err != nil {
		t.Fatal(err)
	}
	if st.End != rundir.EndPassed || st.NeedsPerson != nil {
		t.Errorf("end %s, needs a person %+v", st.End, st.NeedsPerson)
	}
}

// Only ask turns into switch in an unattended run.
func TestOnProviderErrorOfARun(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		set        string
		unattended bool
		want       string
	}{
		{"", false, ""},
		{"", true, engine.OnProviderErrorSwitch},
		{engine.OnProviderErrorAsk, true, engine.OnProviderErrorSwitch},
		{engine.OnProviderErrorFail, true, engine.OnProviderErrorFail},
		{engine.OnProviderErrorAsk, false, engine.OnProviderErrorAsk},
	} {
		if got := onProviderError(Config{OnProviderError: c.set, Unattended: c.unattended}); got != c.want {
			t.Errorf("%q, unattended %v: %q, want %q", c.set, c.unattended, got, c.want)
		}
	}
}
