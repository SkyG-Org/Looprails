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
	t.Parallel()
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
	t.Parallel()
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
	t.Parallel()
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
	t.Parallel()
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

// batchChild is LRP-0052's child, batch: it inherits ticket by name,
// records each call in calls and hands back report = "done" and its ticket.
// Ticket 3 fails its first call.
const batchChild = `[metadata]
spec_version = "1.0.0"
name = "batch"
[inputs.static]
ticket = { description = "The ticket.", schema = { type = "integer" } }
[[step.record]]
kind = "shell"
description = "Records the call."
run = ["echo call {{ inputs.ticket }} >> calls; test {{ inputs.ticket }} != 3 || test -f failed || { touch failed; exit 1; }; printf '{\"report\":\"done\",\"ticket\":%s}' {{ inputs.ticket }} > \"$LOOPRAIL_OUTPUTS\""]
[step.record.outputs]
report = { description = "The report.", schema = { type = "string" } }
ticket = { description = "The ticket it ran.", schema = { type = "integer" } }
[outputs.report]
description = "The report."
from = "{{ steps.record.outputs.report }}"
[outputs.ticket]
description = "The ticket it ran."
from = "{{ steps.record.outputs.ticket }}"
`

// batchHead starts a caller of batch.toml with its report in the state.
const batchHead = `[metadata]
spec_version = "1.3.2"
name = "caller"
[state.report]
description = "The last report of batch."
schema = { type = "string" }
default = "none"
`

// batchRun runs caller in a folder of its own, beside batch.toml, with the
// static inputs, and returns the exit code and the front that heard it.
// answer, when not nil, answers the front's questions.
func batchRun(t *testing.T, caller string, static map[string]any, answer func(engine.Question) engine.Answer) (int, *childFront, Report) {
	t.Helper()
	dir := writeLooprails(t, map[string]string{"batch.toml": batchChild, "caller.toml": batchHead + caller})
	inDir(t, dir)
	front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}, answer: answer}
	var report Report
	code, err := Run(context.Background(), Config{File: loadIn(t, dir, "caller.toml"), Static: static, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard, Report: &report})
	if err != nil {
		t.Fatal(err)
	}
	return code, front, report
}

// lastStatus is the last status front heard of step, or of its item i
// when i is not negative.
func (f *childFront) lastStatus(step string, i int) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	status := ""
	for _, ev := range f.events {
		if ev.Step == step && ev.Status != "" && (i < 0 && ev.Item == nil || ev.Item != nil && *ev.Item == i) {
			status = ev.Status
		}
	}
	return status
}

// heard tells whether front heard of any step whose name starts with
// prefix.
func (f *childFront) heard(prefix string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.ContainsFunc(f.events, func(ev engine.Event) bool { return strings.HasPrefix(ev.Step, prefix) })
}

func readOr(name, none string) string {
	b, err := os.ReadFile(name)
	if err != nil {
		return none
	}
	return string(b)
}

const batchCall = `
[inputs.static]
approved = { description = "Whether to run the batch.", schema = { type = "boolean" } }
ticket = { description = "The ticket.", schema = { type = "integer" } }
[[step.batch]]
kind = "looprail"
description = "Runs the approved batch."
looprail = "batch.toml"
when = "{{ inputs.approved }}"
state_update = { set = { report = "{{ outputs.report }}" } }
[[step.status]]
kind = "shell"
description = "Reads the batch's status."
needs = ["batch"]
run = ["echo {{ steps.batch.status }} > status"]
`

func TestALooprailStepRunsOnlyWhenItsConditionHolds(t *testing.T) {
	const show = `
[[step.show]]
kind = "shell"
description = "Prints the report of a batch that ran."
needs = ["batch"]
when = "{{ steps.batch.status == 'passed' }}"
run = ["echo {{ steps.batch.outputs.report }} > shown"]
`
	for _, c := range []struct {
		approved                       bool
		status, calls, shown, reported string
	}{
		{false, engine.Skipped, "", "", "none"},
		{true, engine.Passed, "call 7\n", "done\n", "done"},
	} {
		t.Run(fmt.Sprint("approved ", c.approved), func(t *testing.T) {
			code, front, report := batchRun(t, batchCall+show, map[string]any{"approved": c.approved, "ticket": int64(7)}, nil)
			if code != 0 {
				t.Fatalf("exit %d", code)
			}
			if got := front.lastStatus("batch", -1); got != c.status {
				t.Errorf("batch %s, want %s", got, c.status)
			}
			if got := readOr("calls", ""); got != c.calls {
				t.Errorf("the child was called %q, want %q", got, c.calls)
			}
			if front.heard("batch/") != c.approved {
				t.Errorf("the front heard of the child's steps: %v, want %v", front.heard("batch/"), c.approved)
			}
			if got := readOr("status", ""); got != c.status+"\n" {
				t.Errorf("status read %q, want %s", got, c.status)
			}
			if got := readOr("shown", ""); got != c.shown {
				t.Errorf("show printed %q, want %q", got, c.shown)
			}
			if got := report.State["report"]; got != c.reported {
				t.Errorf("the state's report is %v, want %q", got, c.reported)
			}
		})
	}
}

func TestASkippedLooprailStepHasNoOutputsToRead(t *testing.T) {
	code, front, _ := batchRun(t, batchCall+`
[[step.read]]
kind = "shell"
description = "Reads the report without a guard."
needs = ["batch"]
run = ["echo {{ steps.batch.outputs.report }} > shown"]
`, map[string]any{"approved": false, "ticket": int64(7)}, nil)
	front.mu.Lock()
	defer front.mu.Unlock()
	failed := slices.ContainsFunc(front.events, func(ev engine.Event) bool {
		return ev.Step == "read" && ev.Status == engine.Failed && strings.Contains(ev.Error, "steps.batch.outputs.report has no value")
	})
	if code == 0 || !failed || readOr("shown", "") != "" {
		t.Errorf("exit %d, shown %q: want read failed, as batch has no report", code, readOr("shown", ""))
	}
}

// A loop that reaches a conditional looprail step again evaluates its
// condition again, and a skip hands back nothing from the pass before: an
// unguarded read of its report fails on the skipped pass, and the person
// skips that read so the loop goes on.
func TestALoopEvaluatesALooprailStepsConditionAgain(t *testing.T) {
	var asked []string
	skipRead := func(q engine.Question) engine.Answer {
		asked = append(asked, q.Step)
		if q.Step == "read" {
			return engine.Answer{Action: engine.ActionSkip}
		}
		return engine.Answer{Action: engine.ActionStop}
	}
	code, front, report := batchRun(t, `
[inputs.static]
ticket = { description = "The ticket.", schema = { type = "integer" } }
[state.approved]
description = "Whether this pass runs the batch."
schema = { type = "boolean" }
default = false
[[step.decide]]
kind = "shell"
description = "Approves the first and the third pass."
run = ["n=$(( $(cat passes 2>/dev/null || echo 0) + 1 )); echo $n > passes; a=true; test $n != 2 || a=false; printf '{\"approved\":%s}' $a > \"$LOOPRAIL_OUTPUTS\""]
state_update = { set = { approved = "{{ outputs.approved }}" } }
[step.decide.outputs]
approved = { description = "Whether to run the batch.", schema = { type = "boolean" } }
[[step.batch]]
kind = "looprail"
description = "Runs the approved batch."
needs = ["decide"]
looprail = "batch.toml"
when = "{{ state.approved }}"
state_update = { set = { report = "{{ outputs.report }}" } }
[[step.show]]
kind = "shell"
description = "Prints the report of a batch that ran."
needs = ["batch"]
when = "{{ steps.batch.status == 'passed' }}"
run = ["echo {{ steps.batch.outputs.report }} >> shown"]
[[step.read]]
kind = "shell"
description = "Reads the report without a guard."
needs = ["batch"]
run = ["echo {{ steps.batch.outputs.report }} >> read"]
[[step.again]]
kind = "shell-gate"
description = "Records the pass, and sends the run back until the third."
needs = ["show", "read"]
run = ["S={{ steps.batch.status }}; R={{ state.report }}; echo $S $(cat calls 2>/dev/null | wc -l) $R >> log; test $(cat passes) -ge 3"]
accept_exit = [0]
on_fail = "decide"
max_loops = 2
`, map[string]any{"ticket": int64(7)}, skipRead)
	if code != 0 {
		t.Fatalf("exit %d, asked about %v", code, asked)
	}
	if got, want := readOr("log", ""), "passed 1 done\nskipped 1 done\npassed 2 done\n"; got != want {
		t.Errorf("the passes were %q, want %q", got, want)
	}
	if got := readOr("shown", ""); got != "done\ndone\n" {
		t.Errorf("show printed %q, want the report of the first and the third pass only", got)
	}
	if got := readOr("read", ""); got != "done\ndone\n" {
		t.Errorf("read printed %q, want the report of the first and the third pass only", got)
	}
	if !slices.Equal(asked, []string{"read"}) {
		t.Errorf("the person was asked about %v, want read once, on the skipped pass", asked)
	}
	front.mu.Lock()
	failed := 0
	for _, ev := range front.events {
		if ev.Step == "read" && ev.Status == engine.Failed && strings.Contains(ev.Error, "steps.batch.outputs.report has no value") {
			failed++
		}
	}
	front.mu.Unlock()
	if failed != 1 {
		t.Errorf("read failed %d times for want of the report, want once", failed)
	}
	if report.State["report"] != "done" {
		t.Errorf("the state's report is %v", report.State["report"])
	}
}

// A retry of a looprail step evaluates each item's condition again: the
// item that passed is kept, the skipped one stays skipped without its child
// ever starting, and the failed one runs again. The items are ordered, as
// only ordered items keep the ones that passed across a retry (LRP-0049).
// D needs C, so it first runs in the retry, and hands back A's ticket.
//
// The failed attempt applies what its children handed back, A's ticket, as
// a failed looprail step does. A kept item does not apply its outputs again
// (state.md, "Each time"): neither a person's retry nor a run stopped at the
// question and continued puts A's ticket in twice, and D's equal one is
// D's own.
func TestARetriedLooprailStepKeepsItsSkippedItems(t *testing.T) {
	for _, c := range []struct {
		name string
		// resume is how the run goes on after C fails: a person's retry, or
		// a stop at the question and a continued run.
		resume string
	}{{"retry", engine.ActionRetry}, {"stop and continue", engine.ActionStop}} {
		t.Run(c.name, func(t *testing.T) {
			dir := writeLooprails(t, map[string]string{"batch.toml": batchChild, "caller.toml": batchHead + `
[state.tickets]
description = "The tickets. B has no ticket, which batch.toml needs, so it would fail if it ran."
schema = { type = "array", items = { type = "object" } }
default = [{ name = "A", needs = [], run = true, ticket = 1 }, { name = "B", needs = [], run = false }, { name = "C", needs = [], run = true, ticket = 3 }, { name = "D", needs = ["C"], run = true, ticket = 1 }]
[state.ran]
description = "The tickets whose outputs were applied, in order."
schema = { type = "array", items = { type = "integer" } }
default = []
[[step.batch]]
kind = "looprail"
description = "Runs the approved tickets."
looprail = "batch.toml"
for_each = "{{ state.tickets }}"
each_key = "{{ each.name }}"
each_needs = "{{ each.needs }}"
when = "{{ each.run }}"
state_update = { append = [{ ran = "{{ outputs.ticket }}" }] }
`})
			inDir(t, dir)
			front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
			asked := false
			front.answer = func(q engine.Question) engine.Answer {
				if q.Step == "batch" && !asked {
					asked = true
					return engine.Answer{Action: c.resume}
				}
				return engine.Answer{Action: engine.ActionStop}
			}
			var report Report
			config := Config{File: loadIn(t, dir, "caller.toml"), Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard, Report: &report}
			code, err := Run(context.Background(), config)
			if err != nil {
				t.Fatal(err)
			}
			if !asked {
				t.Fatal("the person was never asked about batch")
			}
			if c.resume == engine.ActionStop {
				if code == 0 {
					t.Fatal("the run passed, want it stopped at the question")
				}
				if got := report.State["ran"]; !reflect.DeepEqual(got, []any{int64(1)}) {
					t.Errorf("the stopped run's ran is %v, want A's ticket alone", got)
				}
				front = &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
				report = Report{}
				config.Mode, config.Front = Continue, front
				if code, err = Run(context.Background(), config); err != nil {
					t.Fatal(err)
				}
			}
			if code != 0 {
				t.Fatalf("exit %d", code)
			}
			var got []string
			for i := range 4 {
				got = append(got, front.lastStatus("batch", i))
			}
			if want := []string{engine.Passed, engine.Skipped, engine.Passed, engine.Passed}; !slices.Equal(got, want) {
				t.Errorf("the items are %v, want %v", got, want)
			}
			calls := strings.Split(strings.TrimSpace(readOr("calls", "")), "\n")
			slices.Sort(calls)
			if want := []string{"call 1", "call 1", "call 3", "call 3"}; !slices.Equal(calls, want) {
				t.Errorf("the child was called %q, want A and D once, B never and C twice", calls)
			}
			if front.heard("batch[1]/") {
				t.Error("the front heard of a step of the skipped item's child")
			}
			if got := report.State["ran"]; !reflect.DeepEqual(got, []any{int64(1), int64(3), int64(1)}) {
				t.Errorf("the state's ran is %v, want [1 3 1]: A's on the failed attempt, then C's and D's, never B's nor A's again", got)
			}
		})
	}
}

// A gate's on_fail that sends the run back to a looprail step runs its
// items afresh: each that passed in the visit before runs again and
// applies its outputs again (state.md, "Each time").
func TestALooprailStepAppliesItsItemsAgainOnAFreshLoop(t *testing.T) {
	code, _, report := batchRun(t, `
[state.tickets]
description = "The tickets."
schema = { type = "array", items = { type = "object" } }
default = [{ name = "A", needs = [], run = true, ticket = 1 }, { name = "B", needs = [], run = false }, { name = "C", needs = ["A"], run = true, ticket = 5 }]
[state.ran]
description = "The tickets whose outputs were applied, in order."
schema = { type = "array", items = { type = "integer" } }
default = []
[[step.batch]]
kind = "looprail"
description = "Runs the approved tickets."
looprail = "batch.toml"
for_each = "{{ state.tickets }}"
each_key = "{{ each.name }}"
each_needs = "{{ each.needs }}"
when = "{{ each.run }}"
state_update = { append = [{ ran = "{{ outputs.ticket }}" }] }
[[step.again]]
kind = "shell-gate"
description = "Sends the run back to batch once."
needs = ["batch"]
run = ["test -f looped || { touch looped; exit 1; }"]
accept_exit = [0]
on_fail = "batch"
max_loops = 1
`, map[string]any{}, nil)
	if code != 0 {
		t.Fatalf("exit %d", code)
	}
	if got := readOr("calls", ""); got != "call 1\ncall 5\ncall 1\ncall 5\n" {
		t.Errorf("the child was called %q, want A and C on each visit", got)
	}
	if got := report.State["ran"]; !reflect.DeepEqual(got, []any{int64(1), int64(5), int64(1), int64(5)}) {
		t.Errorf("the state's ran is %v, want A's and C's tickets on each visit", got)
	}
}

// heldChild records its call and hands back its ticket, then waits for the
// file go-<ticket> before it passes.
const heldChild = `[metadata]
spec_version = "1.3.2"
name = "held"
[inputs.static]
ticket = { description = "The ticket.", schema = { type = "integer" } }
[[step.record]]
kind = "shell"
description = "Records the call."
run = ["echo call {{ inputs.ticket }} >> calls; printf '{\"ticket\":%s}' {{ inputs.ticket }} > \"$LOOPRAIL_OUTPUTS\""]
[step.record.outputs]
ticket = { description = "The ticket it ran.", schema = { type = "integer" } }
[[step.hold]]
kind = "wait"
description = "Waits for the ticket's go."
needs = ["record"]
until = { file = "go-{{ inputs.ticket }}" }
[outputs.ticket]
description = "The ticket it ran."
from = "{{ steps.record.outputs.ticket }}"
`

// A run of a looprail step's ordered items A → B → C, B skipped by its
// when, stopped while C's child waits, continues the unchanged run: A
// stays passed and is not called again, B stays skipped and its child
// never starts, and C finishes without waiting for B to run. Only A and C
// put their tickets into the state, in order. C needs A too, as B is
// skipped at once and so would hold C back from nothing.
func TestAContinuedLooprailStepKeepsItsSkippedItemThroughItsChild(t *testing.T) {
	dir := writeLooprails(t, map[string]string{"held.toml": heldChild, "go-1": "", "caller.toml": `[metadata]
spec_version = "1.3.2"
name = "caller"
[state.tickets]
description = "The tickets, each after the one before."
schema = { type = "array", items = { type = "object" } }
default = [{ name = "A", needs = [], run = true, ticket = 1 }, { name = "B", needs = ["A"], run = false }, { name = "C", needs = ["A", "B"], run = true, ticket = 3 }]
[state.ran]
description = "The tickets whose outputs were applied, in order."
schema = { type = "array", items = { type = "integer" } }
default = []
[[step.batch]]
kind = "looprail"
description = "Runs the approved tickets."
looprail = "held.toml"
for_each = "{{ state.tickets }}"
each_key = "{{ each.name }}"
each_needs = "{{ each.needs }}"
when = "{{ each.run }}"
state_update = { append = [{ ran = "{{ outputs.ticket }}" }] }
`})
	inDir(t, dir)
	run := func(ctx context.Context, mode Mode, front *childFront, report *Report) int {
		code, err := Run(ctx, Config{File: loadIn(t, dir, "caller.toml"), Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: mode, Front: front, Output: io.Discard, Report: report})
		if err != nil {
			t.Fatal(err)
		}
		return code
	}
	first := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan int, 1)
	go func() { done <- run(ctx, Fresh, first, nil) }()
	waitfor.WaitFor(t, "C's child to wait", func() bool {
		first.mu.Lock()
		defer first.mu.Unlock()
		return slices.ContainsFunc(first.events, func(ev engine.Event) bool { return ev.Step == "batch[2]/hold" && ev.Status == engine.Running })
	})
	cancel()
	if code := <-done; code != 1 {
		t.Fatalf("the first run: exit %d, want it stopped", code)
	}
	if got := readOr("calls", ""); got != "call 1\ncall 3\n" {
		t.Errorf("the first run called the child %q, want A and C, never B", got)
	}
	if err := os.WriteFile("go-3", nil, 0o600); err != nil {
		t.Fatal(err)
	}
	again := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
	var report Report
	if code := run(context.Background(), Continue, again, &report); code != 0 {
		t.Fatalf("the continued run: exit %d", code)
	}
	var got []string
	for i := range 3 {
		got = append(got, again.lastStatus("batch", i))
	}
	if want := []string{engine.Passed, engine.Skipped, engine.Passed}; !slices.Equal(got, want) {
		t.Errorf("the continued run's items are %v, want %v", got, want)
	}
	if got := readOr("calls", ""); got != "call 1\ncall 3\n" {
		t.Errorf("the child was called %q, want A and C once each", got)
	}
	if again.heard("batch[0]/") || again.heard("batch[1]/") {
		t.Error("the continued run ran a step of A's or B's child")
	}
	if got := report.State["ran"]; !reflect.DeepEqual(got, []any{int64(1), int64(3)}) {
		t.Errorf("the state's ran is %v, want A's and C's tickets, in order", got)
	}
}

// A JSON caller's for_each looprail step with when (LRP-0052) is skipped
// when its list is empty or every item's condition is false, and a false
// condition hides no broken list: a duplicate key, a missing need or a
// cycle fails the step before any item's child runs.
func TestAJSONLooprailStepsWhenSkipsOrFailsItsWholeList(t *testing.T) {
	for _, c := range []struct {
		name, tickets, status, err string
	}{
		{"empty", `[]`, engine.Skipped, ""},
		{"every item false", `[{"name": "A", "needs": [], "run": false, "ticket": 1}, {"name": "B", "needs": ["A"], "run": false, "ticket": 2}]`, engine.Skipped, ""},
		{"duplicate key", `[{"name": "A", "needs": [], "run": true, "ticket": 1}, {"name": "A", "needs": [], "run": false, "ticket": 2}]`, engine.Failed, `items 0 and 1 have the same key "A"`},
		{"missing need", `[{"name": "A", "needs": [], "run": true, "ticket": 1}, {"name": "B", "needs": ["Z"], "run": false, "ticket": 2}]`, engine.Failed, `item 1 ("B") needs "Z", which no item has`},
		{"cycle", `[{"name": "A", "needs": ["B"], "run": true, "ticket": 1}, {"name": "B", "needs": ["A"], "run": false, "ticket": 2}]`, engine.Failed, `items 0 ("A") and 1 ("B") need each other in a cycle`},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := writeLooprails(t, map[string]string{"batch.toml": batchChild, "caller.json": `{"metadata": {"spec_version": "1.3.2", "name": "caller"},
"state": {"tickets": {"description": "The tickets.", "schema": {"type": "array", "items": {"type": "object"}}, "default": ` + c.tickets + `}},
"step": {"batch": {"kind": "looprail", "description": "Runs the approved tickets.", "looprail": "batch.toml",
"for_each": "{{ state.tickets }}", "each_key": "{{ each.name }}", "each_needs": "{{ each.needs }}", "when": "{{ each.run }}"}}}`})
			inDir(t, dir)
			front := &childFront{outputs: map[string]map[string]any{}, inputs: map[string]map[string]any{}}
			if _, err := Run(context.Background(), Config{File: loadIn(t, dir, "caller.json"), Static: map[string]any{}, Dir: filepath.Join(dir, "run"), Mode: Fresh, Front: front, Output: io.Discard}); err != nil {
				t.Fatal(err)
			}
			if got := front.lastStatus("batch", -1); got != c.status {
				t.Errorf("batch %s, want %s", got, c.status)
			}
			if got := readOr("calls", ""); got != "" || front.heard("batch[") {
				t.Errorf("the child ran: calls %q", got)
			}
			failed := slices.ContainsFunc(front.events, func(ev engine.Event) bool {
				return ev.Step == "batch" && ev.Status == engine.Failed && strings.Contains(ev.Error, c.err)
			})
			if c.err != "" && !failed {
				t.Errorf("batch never failed with %q", c.err)
			}
		})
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

// callHead is the caller Batch, with issue 123 and base release.
const callHead = `[metadata]
spec_version = "1.3.3"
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
	t.Parallel()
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
				t.Parallel()
				work := t.TempDir()
				name, parent := "batch.toml", callHead+"[[step.plan]]\nkind = \"looprail\"\ndescription = \"Plans.\"\nlooprail = \"child.toml\"\n"+c.input["toml"]+"\n"
				if form == "json" {
					input := ""
					if c.input["json"] != "" {
						input = ", " + c.input["json"]
					}
					name, parent = "batch.json", `{"metadata": {"spec_version": "1.3.3", "name": "Batch"},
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
	t.Parallel()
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
			t.Parallel()
			p := newCall(t, "batch.toml", callHead+listOf(items)+eachPlan+c.input+entriesOutput, callChildAt(t.TempDir()))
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
	t.Parallel()
	work := t.TempDir()
	items := `[{\"number\":1,\"after\":[]},{\"number\":-1,\"after\":[1]}]`
	p := newCall(t, "batch.toml", callHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\" }\n", callChildAt(work))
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

// An item its when skips never renders its arguments: the argument -1,
// below the child's minimum, does not fail it, and its child never starts.
func TestASkippedItemDoesNotRenderItsArguments(t *testing.T) {
	t.Parallel()
	work := t.TempDir()
	list := `
[[step.list]]
kind = "shell"
description = "Lists the tickets."
run = ["printf '{\"items\":[{\"number\":1,\"run\":true},{\"number\":-1,\"run\":false}]}' > \"$LOOPRAIL_OUTPUTS\""]
[step.list.outputs]
items = { description = "The tickets.", schema = { type = "array", items = { type = "object", properties = { number = { type = "integer" }, run = { type = "boolean" } } } } }
`
	p := newCall(t, "batch.toml", callHead+list+eachPlan+"when = \"{{ each.run }}\"\ninput = { issue = \"{{ each.number }}\" }\n", callChildAt(work))
	if code, err := p.runCall(context.Background(), Fresh); code != 0 || err != nil {
		t.Fatalf("run: exit %d, %v", code, err)
	}
	p.want("plan", one(0), engine.Passed, "")
	p.want("plan", one(1), engine.Skipped, "")
	if got := readLog(t, work); got != "1 0 false main\n" {
		t.Errorf("log %q, want item 0's child alone", got)
	}
}

// A retried item renders its arguments again, from the caller's state as
// it is, and the item that passed before it does not run again.
func TestARetriedItemRendersItsArgumentsAgain(t *testing.T) {
	t.Parallel()
	work := t.TempDir()
	if err := os.WriteFile(filepath.Join(work, "fail-123"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	items := `[{\"number\":7,\"after\":[]},{\"number\":123,\"after\":[7]}]`
	p := newCall(t, "batch.toml", callHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\" }\n", callChildAt(work))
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
	t.Parallel()
	work := t.TempDir()
	marker := filepath.Join(work, "marker")
	parent := callHead + `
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
	t.Parallel()
	work := t.TempDir()
	if err := os.WriteFile(filepath.Join(work, "hold-456"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	items := `[{\"number\":123,\"after\":[]},{\"number\":456,\"after\":[123]}]`
	p := newCall(t, "batch.toml", callHead+listOf(items)+eachPlan+ordered+"input = { issue = \"{{ each.number }}\", base = \"{{ inputs.base }}\" }\n"+entriesOutput, callChildAt(work))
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
