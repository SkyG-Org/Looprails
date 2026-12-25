package flow

import (
	"context"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/logs"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

type childFront struct {
	mu      sync.Mutex
	outputs map[string]map[string]any
	inputs  map[string]map[string]any
	events  []engine.Event
	asked   []engine.Question
	// answer answers each question; with none, every answer is stop.
	answer func(engine.Question) engine.Answer
}

func (f *childFront) Ask(_ context.Context, q engine.Question) (engine.Answer, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, q)
	if f.answer == nil {
		return engine.Answer{Action: engine.ActionStop}, nil
	}
	return f.answer(q), nil
}
func (f *childFront) Resume(context.Context, CheckpointInfo) (bool, error) { return false, nil }
func (f *childFront) Changed(ev engine.Event, steps []engine.StepState) {
	for i := range steps {
		if steps[i].Name == ev.Step {
			f.ChildChanged(ev, &steps[i])
		}
	}
}

func (f *childFront) ChildChanged(ev engine.Event, st *engine.StepState) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.events = append(f.events, ev)
	if st != nil && st.Outputs != nil {
		f.outputs[ev.Step] = st.Outputs
	}
}

func (f *childFront) RunInputs(prefix string, inputs map[string]any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.inputs[prefix] = inputs
}

func TestChildRunsShowTheirOutputsAndInputs(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	write("child.toml", `[metadata]
spec_version = "1.0.0"
name = "child"
[inputs.static]
ticket = { description = "The ticket.", schema = { type = "integer" } }
[[step.probe]]
kind = "shell"
description = "Probes."
run = ["printf '{\"verdict\":\"fine %s\"}' {{ inputs.ticket }} > \"$LOOPRAIL_OUTPUTS\""]
[step.probe.outputs]
verdict = { description = "What it found.", schema = { type = "string" } }
`)
	parent := write("parent.toml", `[metadata]
spec_version = "1.0.0"
name = "parent"
[[step.list]]
kind = "shell"
description = "Lists the tickets."
run = ["printf '{\"items\":[{\"ticket\":7},{\"ticket\":8}]}' > \"$LOOPRAIL_OUTPUTS\""]
[step.list.outputs]
items = {
  description = "The tickets.",
  schema = {
    type = "array",
    items = { type = "object", required = ["ticket"], properties = { ticket = { type = "integer" } } }
  }
}
[[step.w]]
kind = "looprail"
description = "Runs the child on each ticket."
looprail = "child.toml"
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
`)
	f, err := spec.Load(parent)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
	code, err := Run(context.Background(), Config{File: f, Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard})
	if err != nil || code != 0 {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	for name, want := range map[string]string{"w[0]/probe": "fine 7", "w[1]/probe": "fine 8"} {
		if got := front.outputs[name]["verdict"]; got != want {
			t.Errorf("%s outputs %v, want verdict %q", name, front.outputs[name], want)
		}
	}
	if fmt.Sprint(front.inputs["w[0]/"]["ticket"]) != "7" || fmt.Sprint(front.inputs["w[1]/"]["ticket"]) != "8" {
		t.Errorf("inputs of w[0]: %v", front.inputs)
	}
	// A child's step names its log and its output.log relative to the
	// parent's run folder.
	runDir, ran := filepath.Join(dir, "run"), 0
	for _, ev := range front.events {
		if ev.Step != "w[1]/probe" || ev.Status != engine.Passed {
			continue
		}
		ran++
		if recs, _ := filepath.Glob(filepath.Join(runDir, ev.Log, "*.jsonl")); len(recs) == 0 {
			t.Errorf("log %q holds no records", ev.Log)
		}
		if b, err := os.ReadFile(filepath.Join(runDir, ev.OutputLog)); err != nil || !strings.HasPrefix(string(b), "$ printf") {
			t.Errorf("output_log %q holds %q, %v", ev.OutputLog, b, err)
		}
	}
	if ran == 0 {
		t.Error("no event of w[1]/probe passed")
	}
}

type fakeSession struct {
	id     int
	closed *atomic.Int32
}

func (s *fakeSession) Close() error {
	s.closed.Add(1)
	return nil
}

func (s *fakeSession) Exited() bool { return false }

// poolAgent stands in for the agent kind: it takes its named agent's session
// from the pool and notes which one each unit used.
type poolAgent struct {
	mu      sync.Mutex
	started int
	closed  atomic.Int32
	used    map[string]int
}

func (a *poolAgent) Run(ctx context.Context, t *engine.Task) engine.Result {
	if t.Session == nil {
		return engine.Result{Err: fmt.Errorf("agent %s is not pooled", t.Step.Agent.Name)}
	}
	var sessSpec engine.SessionSpec
	a.mu.Lock()
	defer a.mu.Unlock()
	s, _ := t.Session.Session(sessSpec).(*fakeSession)
	if s == nil {
		a.started++
		s = &fakeSession{id: a.started, closed: &a.closed}
		t.Session.Keep(sessSpec, s)
	}
	a.used[engine.ItemPath(t.Within, "", nil)+"/"+t.Step.Name] = s.id
	return engine.Result{}
}

func TestNestedLooprailsShareTheItemsSessions(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	write("brief.md", "Do it.\n")
	write("code-loop.toml", `[metadata]
spec_version = "1.0.0"
name = "code-loop"
[agents.helper]
lifetime = "item"
[[agents.helper.llm]]
provider = "claude"
[[step.code]]
kind = "agent"
description = "Codes."
agent = { name = "coder" }
brief = "brief.md"
[[step.help]]
kind = "agent"
description = "Helps."
needs = ["code"]
agent = { name = "helper" }
brief = "brief.md"
`)
	write("ticket.toml", `[metadata]
spec_version = "1.0.0"
name = "ticket"
[inputs.static]
ticket = { description = "The ticket.", schema = { type = "integer" } }
[[step.plan]]
kind = "agent"
description = "Plans."
agent = { name = "coder" }
brief = "brief.md"
[[step.loop]]
kind = "looprail"
description = "Runs the code loop."
needs = ["plan"]
looprail = "code-loop.toml"
`)
	parent := write("parent.toml", `[metadata]
spec_version = "1.0.0"
name = "parent"
[agents.coder]
lifetime = "item"
[[agents.coder.llm]]
provider = "claude"
[[step.list]]
kind = "shell"
description = "Lists the tickets."
run = ["printf '{\"items\":[{\"ticket\":7},{\"ticket\":8}]}' > \"$LOOPRAIL_OUTPUTS\""]
[step.list.outputs]
items = {
  description = "The tickets.",
  schema = {
    type = "array",
    items = { type = "object", required = ["ticket"], properties = { ticket = { type = "integer" } } }
  }
}
[[step.w]]
kind = "looprail"
description = "Runs each ticket."
looprail = "ticket.toml"
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
`)
	f, err := spec.Load(parent)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	agent := &poolAgent{used: map[string]int{}}
	front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
	code, err := Run(context.Background(), Config{
		File: f, Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard,
		runners: map[string]engine.Runner{spec.KindAgent: agent},
	})
	if err != nil || code != 0 {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	u := agent.used
	for _, item := range []string{"w[0]", "w[1]"} {
		if u[item+"/plan"] == 0 || u[item+"/plan"] != u[item+"/code"] {
			t.Errorf("%s: plan and the nested code used sessions %d and %d, want the same one: %v", item, u[item+"/plan"], u[item+"/code"], u)
		}
		if u[item+"/help"] == 0 || u[item+"/help"] == u[item+"/code"] {
			t.Errorf("%s: the child-only helper used session %d, want one of its own: %v", item, u[item+"/help"], u)
		}
	}
	if u["w[0]/code"] == u["w[1]/code"] || u["w[0]/help"] == u["w[1]/help"] {
		t.Errorf("sibling items share a session: %v", u)
	}
	if agent.started != 4 || agent.closed.Load() != 4 {
		t.Errorf("started %d sessions and closed %d, want 4 and 4", agent.started, agent.closed.Load())
	}
}

// recordFront is a childFront that also hears every record.
type recordFront struct {
	childFront
	recs []logs.Record
}

func (f *recordFront) Record(r logs.Record) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.recs = append(f.recs, r)
}

func TestARecordObserverHearsTheChildRunsWithTheirPrefix(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	write("child.toml", `[metadata]
spec_version = "1.0.0"
name = "child"
[[step.probe]]
kind = "shell"
description = "Probes."
run = ["true"]
`)
	parent := write("parent.toml", `[metadata]
spec_version = "1.0.0"
name = "parent"
[[step.list]]
kind = "shell"
description = "Lists the tickets."
run = ["printf '{\"items\":[1,2]}' > \"$LOOPRAIL_OUTPUTS\""]
[step.list.outputs]
items = { description = "The tickets.", schema = { type = "array" } }
[[step.w]]
kind = "looprail"
description = "Runs the child on each ticket."
looprail = "child.toml"
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
`)
	f, err := spec.Load(parent)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	front := &recordFront{childFront: childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}}
	run := filepath.Join(dir, "run")
	code, err := Run(context.Background(), Config{File: f, Static: map[string]any{}, Dir: run, Mode: Fresh, Front: front, Output: io.Discard})
	if err != nil || code != 0 {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	for _, item := range []string{"0", "1"} {
		child := filepath.Join(run, "steps", "w", "1", "items", item, "run", "logs", "0001", logs.RunProducer, "000001.jsonl")
		if _, err := os.Stat(child); err != nil {
			t.Errorf("the looprail step's run has no log of its own: %v", err)
		}
	}
	written, err := logs.Tail(run, math.MaxInt)
	if err != nil {
		t.Fatal(err)
	}
	key := func(r logs.Record) string { return fmt.Sprintf("%s %s %d %s", r.Step, r.Kind, r.Seq, r.Text) }
	var heard, want []string
	for _, r := range front.recs {
		heard = append(heard, key(r))
	}
	for _, r := range written {
		want = append(want, key(r))
	}
	slices.Sort(heard)
	slices.Sort(want)
	if !slices.Equal(heard, want) {
		t.Errorf("heard\n%v\nwant\n%v", heard, want)
	}
	if !slices.ContainsFunc(heard, func(k string) bool {
		return strings.HasPrefix(k, "w[1]/probe step ") && strings.HasSuffix(k, " passed")
	}) {
		t.Errorf("no prefixed record of w[1]/probe passing in %v", heard)
	}
}

// A gate that sends the run back over a looprail step runs its looprail
// again, and the steps of each loop's run carry that loop in their loop
// path, so a front end keeps the loops apart.
func TestEachLoopOfALooprailStepCarriesItsLoop(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	write("child.toml", `[metadata]
spec_version = "1.0.0"
name = "child"
[[step.probe]]
kind = "shell"
description = "Probes."
run = ["true"]
`)
	parent := write("parent.toml", `[metadata]
spec_version = "1.0.0"
name = "parent"
[[step.w]]
kind = "looprail"
description = "Runs the child."
looprail = "child.toml"
[[step.again]]
kind = "shell-gate"
description = "Sends the run back to w once."
needs = ["w"]
run = ["test -f `+filepath.Join(dir, "marker")+` || { touch `+filepath.Join(dir, "marker")+`; exit 1; }"]
accept_exit = [0]
on_fail = "w"
max_loops = 2
`)
	f, err := spec.Load(parent)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
	code, err := Run(context.Background(), Config{File: f, Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard})
	if err != nil || code != 0 {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	var got []string
	for _, ev := range front.events {
		if ev.Step == "w/probe" && ev.Status == engine.Passed {
			got = append(got, ev.LoopPath)
		}
		if ev.Step == "again" && ev.LoopPath != "" {
			t.Errorf("a step of the run itself has the loop path %q", ev.LoopPath)
		}
	}
	if !slices.Equal(got, []string{"w@1/probe", "w@2/probe"}) {
		t.Errorf("w/probe passed with the loop paths %v", got)
	}
}

// callChildAt is the looprail the explicit-input tests call: four inputs
// with defaults, a step that logs them to work/log, and its issue as the
// output seen. It fails while work/fail-<issue> exists, and first waits a
// minute, touching work/waiting, while work/hold-<issue> exists, removing
// either.
func callChildAt(work string) string {
	return fmt.Sprintf(`[metadata]
spec_version = "1.0.0"
name = "child"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer", minimum = 0 }, default = 0 }
parent = { description = "The parent.", schema = { type = "integer" }, default = 0 }
create_issue = { description = "Files an issue.", schema = { type = "boolean" }, default = false }
base = { description = "The base.", schema = { type = "string" }, default = "main" }
[[step.probe]]
kind = "shell"
description = "Logs its inputs."
run = ["if [ -f %[1]s/hold-{{ inputs.issue }} ]; then rm %[1]s/hold-{{ inputs.issue }}; touch %[1]s/waiting; sleep 60; fi; echo {{ inputs.issue }} {{ inputs.parent }} {{ inputs.create_issue }} {{ inputs.base }} >> %[1]s/log; if [ -f %[1]s/fail-{{ inputs.issue }} ]; then rm %[1]s/fail-{{ inputs.issue }}; exit 1; fi; printf '{\"seen\":%%s}' {{ inputs.issue }} > \"$LOOPRAIL_OUTPUTS\""]
[step.probe.outputs]
seen = { description = "The issue it saw.", schema = { type = "integer" } }
[outputs]
seen = { description = "The issue it saw.", from = "{{ steps.probe.outputs.seen }}" }
`, work)
}

// batchHead is the caller Batch, with issue 123 and base release.
const batchHead = `[metadata]
spec_version = "1.3.2"
name = "Batch"
[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" }, default = 123 }
base = { description = "The base.", schema = { type = "string" }, default = "release" }
`

// newCall writes parent, under the name, and child.toml into a folder of
// their own and loads them, as newParent does.
func newCall(t *testing.T, name, parent, child string) *parentRun {
	t.Helper()
	dir := t.TempDir()
	for file, text := range map[string]string{name: parent, "child.toml": child} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	f, err := spec.Load(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	if err := f.LoadRuns(dir); err != nil {
		t.Fatal(err)
	}
	return &parentRun{t: t, dir: dir, file: f, front: &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}}
}

// runCall runs the caller with its inputs at their defaults.
func (p *parentRun) runCall(ctx context.Context, mode Mode) (int, error) {
	static, errs := p.file.CheckInputs(nil)
	if len(errs) > 0 {
		p.t.Fatal(errs)
	}
	return Run(ctx, Config{File: p.file, Static: static, Dir: p.runDir(), Mode: mode, Front: p.front, Output: io.Discard, Report: &p.report})
}

func (p *parentRun) inputsOf(prefix string) map[string]any {
	p.front.mu.Lock()
	defer p.front.mu.Unlock()
	return p.front.inputs[prefix]
}

func (p *parentRun) outputsOf(step string) map[string]any {
	p.front.mu.Lock()
	defer p.front.mu.Unlock()
	return p.front.outputs[step]
}

func childArgs(issue, parent int64, create bool, base string) map[string]any {
	return map[string]any{"issue": issue, "parent": parent, "create_issue": create, "base": base}
}

// A single call passes the arguments its input gives, typed, and the
// defaults of the rest, in TOML and in JSON; with no input it passes the
// caller's inputs by name, and with input = {} none. Its outputs are the
// child's, one by one.
func TestAnExplicitInputPassesItsArguments(t *testing.T) {
	mapping := map[string]string{
		"toml": `input = { issue = "{{ inputs.issue }}", parent = "{{ inputs.issue }}", create_issue = true }`,
		"json": `"input": {"issue": "{{ inputs.issue }}", "parent": "{{ inputs.issue }}", "create_issue": true}`,
	}
	empty := map[string]string{"toml": "input = {}", "json": `"input": {}`}
	for _, c := range []struct {
		name  string
		input map[string]string
		want  map[string]any
	}{
		{"mapped", mapping, childArgs(123, 123, true, "main")},
		{"unset", map[string]string{"toml": "", "json": ""}, childArgs(123, 0, false, "release")},
		{"empty", empty, childArgs(0, 0, false, "main")},
	} {
		for _, form := range []string{"toml", "json"} {
			t.Run(c.name+"/"+form, func(t *testing.T) {
				work := t.TempDir()
				name, parent := "batch.toml", batchHead+"[[step.plan]]\nkind = \"looprail\"\ndescription = \"Plans.\"\nlooprail = \"child.toml\"\n"+c.input["toml"]+"\n"
				if form == "json" {
					input := ""
					if c.input["json"] != "" {
						input = ", " + c.input["json"]
					}
					name, parent = "batch.json", `{"metadata": {"spec_version": "1.3.2", "name": "Batch"},
"inputs": {"static": {"issue": {"description": "The issue.", "schema": {"type": "integer"}, "default": 123}, "base": {"description": "The base.", "schema": {"type": "string"}, "default": "release"}}},
"step": {"plan": {"kind": "looprail", "description": "Plans.", "looprail": "child.toml"`+input+`}}}`
				}
				p := newCall(t, name, parent, callChildAt(work))
				if code, err := p.runCall(context.Background(), Fresh); code != 0 || err != nil {
					t.Fatalf("run: exit %d, %v", code, err)
				}
				if got := p.inputsOf("plan/"); !reflect.DeepEqual(got, c.want) {
					t.Errorf("the child got %#v, want %#v", got, c.want)
				}
				if got := p.outputsOf("plan"); fmt.Sprint(got) != fmt.Sprintf("map[seen:%v]", c.want["issue"]) {
					t.Errorf("plan outputs %v, want the child's seen alone", got)
				}
			})
		}
	}
}

// listOf is a step list whose output items holds items, written as JSON.
func listOf(items string) string {
	return fmt.Sprintf(`
[[step.list]]
kind = "shell"
description = "Lists the tickets."
run = ["printf '{\"items\":%s}' > \"$LOOPRAIL_OUTPUTS\""]
[step.list.outputs]
items = { description = "The tickets.", schema = { type = "array", items = { type = "object", properties = { number = { type = "integer" }, after = { type = "array", items = { type = "integer" } } } } } }
`, items)
}

// entriesOutput gives the caller's output entries, the entries of plan.
const entriesOutput = "\n[outputs]\nentries = { description = \"The entries.\", from = \"{{ steps.plan.outputs }}\" }\n"

// ordered starts each item of plan once the items its field after names
// have passed.
const ordered = "each_key = \"{{ each.number }}\"\neach_needs = \"{{ each.after }}\"\n"

const eachPlan = `
[[step.plan]]
kind = "looprail"
description = "Plans each ticket."
looprail = "child.toml"
needs = ["list"]
for_each = "{{ steps.list.outputs.items }}"
`

// With for_each, each item gets only the arguments the input maps for it,
// never its fields of the same names, and the step's entries keep each item
// as it was, in order, with the child's outputs.
func TestAnExplicitInputMapsEachItem(t *testing.T) {
	items := `[{\"number\":123,\"issue\":999,\"base\":\"release\"},{\"number\":456,\"issue\":998,\"base\":\"release\"}]`
	for _, c := range []struct {
		name, input string
		want        [2]map[string]any
		seen        [2]int64
	}{
		{"mapped", "input = { issue = \"{{ each.number }}\" }\n", [2]map[string]any{childArgs(123, 0, false, "main"), childArgs(456, 0, false, "main")}, [2]int64{123, 456}},
		{"unset", "", [2]map[string]any{childArgs(999, 0, false, "release"), childArgs(998, 0, false, "release")}, [2]int64{999, 998}},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := newCall(t, "batch.toml", batchHead+listOf(items)+eachPlan+c.input+entriesOutput, callChildAt(t.TempDir()))
			if code, err := p.runCall(context.Background(), Fresh); code != 0 || err != nil {
				t.Fatalf("run: exit %d, %v", code, err)
			}
			for i, want := range c.want {
				if got := p.inputsOf(fmt.Sprintf("plan[%d]/", i)); !reflect.DeepEqual(got, want) {
					t.Errorf("item %d's child got %#v, want %#v", i, got, want)
				}
			}
			entries := p.report.Outputs["entries"]
			want := []any{
				map[string]any{"number": int64(123), "issue": int64(999), "base": "release", "seen": c.seen[0]},
				map[string]any{"number": int64(456), "issue": int64(998), "base": "release", "seen": c.seen[1]},
			}
			if fmt.Sprint(entries) != fmt.Sprint(want) {
				t.Errorf("plan's entries are %v, want %v", entries, want)
			}
		})
	}
}

// An argument that resolves to a value its input's schema rejects fails its
// item before that item's child starts, naming the step, the argument and
// the item; the item it needs, which passed first, keeps its run.
func TestAnInvalidArgumentFailsItsItemBeforeTheChildStarts(t *testing.T) {
	work := t.TempDir()
	items := `[{\"number\":1,\"after\":[]},{\"number\":-1,\"after\":[1]}]`
	p := newCall(t, "batch.toml", batchHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\" }\n", callChildAt(work))
	if code, _ := p.runCall(context.Background(), Fresh); code != 1 {
		t.Fatalf("exit %d, want 1", code)
	}
	p.want("plan", one(1), engine.Failed, "child.toml: step plan, item 1: input.issue: ")
	p.want("plan", one(1), engine.Failed, "-1")
	p.want("plan", one(0), engine.Passed, "")
	if exists(filepath.Join(p.runDir(), "steps", "plan", "1", "items", "1", "run")) {
		t.Error("the item with the invalid argument started its child")
	}
	if got := readLog(t, work); got != "1 0 false main\n" {
		t.Errorf("log %q, want item 0's child alone", got)
	}
}

// A retried item renders its arguments again, from the caller's state as
// it is, and the item that passed before it does not run again.
func TestARetriedItemRendersItsArgumentsAgain(t *testing.T) {
	work := t.TempDir()
	if err := os.WriteFile(filepath.Join(work, "fail-123"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	items := `[{\"number\":7,\"after\":[]},{\"number\":123,\"after\":[7]}]`
	p := newCall(t, "batch.toml", batchHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\" }\n", callChildAt(work))
	retried := false
	p.front.answer = func(q engine.Question) engine.Answer {
		if q.Step == "plan" && !retried {
			retried = true
			return engine.Answer{Action: engine.ActionRetry}
		}
		return engine.Answer{Action: engine.ActionStop}
	}
	if code, err := p.runCall(context.Background(), Fresh); code != 0 || err != nil {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	if !retried {
		t.Fatal("the failed item was never retried")
	}
	if got := readLog(t, work); got != "7 0 false main\n123 0 false main\n123 0 false main\n" {
		t.Errorf("log %q, want item 7 once and item 123 twice", got)
	}
}

// A looprail step an on_fail edge sends the run back to renders its
// arguments from the state as the loop left it.
func TestALoopRendersTheArgumentsFromTheNewState(t *testing.T) {
	work := t.TempDir()
	marker := filepath.Join(work, "marker")
	parent := batchHead + `
[state]
n = { description = "The issue.", schema = { type = "integer" }, default = 123 }

[[step.plan]]
kind = "looprail"
description = "Plans the issue in the state."
looprail = "child.toml"
input = { issue = "{{ state.n }}" }

[[step.bump]]
kind = "shell"
description = "Moves to issue 456."
needs = ["plan"]
run = ["printf '{\"n\":456}' > \"$LOOPRAIL_OUTPUTS\""]
state_update = { set = { n = "{{ outputs.n }}" } }
[step.bump.outputs]
n = { description = "The next issue.", schema = { type = "integer" } }

[[step.again]]
kind = "shell-gate"
description = "Sends the run back to plan once."
needs = ["bump"]
run = ["test -f ` + marker + ` || { touch ` + marker + `; exit 1; }"]
accept_exit = [0]
on_fail = "plan"
max_loops = 2
`
	p := newCall(t, "batch.toml", parent, callChildAt(work))
	if code, err := p.runCall(context.Background(), Fresh); code != 0 || err != nil {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	if got := readLog(t, work); got != "123 0 false main\n456 0 false main\n" {
		t.Errorf("log %q, want 123 and then 456", got)
	}
}

// A run stopped after one item passed, before the next did its work,
// continues with the next item's own arguments and defaults, keeps the
// passed item's output without running it again, and lists the entries in
// item order.
func TestAContinuedRunMapsThePendingItem(t *testing.T) {
	work := t.TempDir()
	if err := os.WriteFile(filepath.Join(work, "hold-456"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	items := `[{\"number\":123,\"after\":[]},{\"number\":456,\"after\":[123]}]`
	p := newCall(t, "batch.toml", batchHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\", base = \"{{ inputs.base }}\" }\n"+entriesOutput, callChildAt(work))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan int, 1)
	go func() {
		code, _ := p.runCall(ctx, Fresh)
		done <- code
	}()
	waitfor.WaitFor(t, "item 456's child to hold", func() bool { return exists(filepath.Join(work, "waiting")) })
	cancel()
	if code := <-done; code != 1 {
		t.Fatalf("cancelled: exit %d", code)
	}
	if code, err := p.runCall(context.Background(), Continue); code != 0 || err != nil {
		t.Fatalf("continued: exit %d, %v", code, err)
	}
	if got := readLog(t, work); got != "123 0 false release\n456 0 false release\n" {
		t.Errorf("log %q, want each item's child to do its work once", got)
	}
	want := []any{
		map[string]any{"number": int64(123), "after": []any{}, "seen": int64(123)},
		map[string]any{"number": int64(456), "after": []any{int64(123)}, "seen": int64(456)},
	}
	if got := p.report.Outputs["entries"]; fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("the entries are %v, want %v", got, want)
	}
}
