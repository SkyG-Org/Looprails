package simple

import (
	"flag"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

var update = flag.Bool("update", false, "rewrite the golden files of testdata: no_operator.html, gen_scenes.txt and script_detail.html")

// withEvents is an edit that adds evs after line n.
func withEvents(n int, evs ...any) edit {
	return func(at int, v any) []any {
		if at == n {
			return append([]any{v}, evs...)
		}
		return []any{v}
	}
}

// withoutOperator is an edit that takes the operator out of a run.
func withoutOperator(_ int, v any) []any {
	if r, ok := v.(*events.Run); ok {
		cp := *r
		cp.Operator = false
		return []any{&cp}
	}
	return []any{v}
}

var styleOrScript = regexp.MustCompile(`(?s)<(style|script)>.*?</(?:style|script)>`)

// markup is a page with the content of its styles and scripts left out.
func markup(page []byte) string {
	return styleOrScript.ReplaceAllString(string(page), "<$1></$1>")
}

// partsOf are the parts of the replay's page, as the server sends them.
func partsOf(t *testing.T, r *replay) map[string]string {
	t.Helper()
	u, err := UpdateOf(r.view(Input{}))
	if err != nil {
		t.Fatal(err)
	}
	return u.Parts
}

func status(headline string, eta *events.ETA, confidence string, worries ...string) *events.Operator {
	return &events.Operator{Event: "operator", Kind: "status", Headline: headline, ETA: eta, Confidence: confidence, Worries: worries}
}

func ringWidth(t *testing.T, r Ring) float64 {
	t.Helper()
	w, err := strconv.ParseFloat(r.Width, 64)
	if err != nil || !r.Known {
		t.Fatalf("the ring has no end arc: %+v", r)
	}
	return w
}

// The three scenarios, from copies of real runs with the operator's events
// added: the line is where each stops.
const (
	smoothAt = 400
	longAt   = 2000
)

// smooth is single_ticket mid-run, with the operator started and two
// updates, the second with a narrow estimate it is sure of.
func smooth(t *testing.T) *replay {
	t.Helper()
	return replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(smoothAt-50, smoothEvents(t)...))
}

func smoothEvents(t *testing.T) []any {
	t.Helper()
	now := replayRun(t, "single_ticket", atLine(smoothAt)).now
	return []any{
		&events.Operator{Event: "operator", Kind: "started", Text: "the operator started"},
		status("Planning the change", nil, "medium"),
		status("The coder is on round 2", &events.ETA{From: now.Add(10 * time.Minute), To: now.Add(12 * time.Minute), Basis: "round 1 took 19 min"}, "high"),
	}
}

// later is smooth once a third update came and the operator works on a
// question a person put to it.
func later(t *testing.T) *replay {
	t.Helper()
	return replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(smoothAt-50, append(smoothEvents(t),
		status("Review is next", nil, "medium"),
		&events.OperatorWork{Event: "operator_work", Running: []events.Turn{{ID: "t3", Kind: "answer", Ask: "How long left?"}}})...))
}

// long is wave_tickets on a long step, with an update whose estimate is
// wide, that the operator is not sure of and that worries it twice.
func long(t *testing.T) *replay {
	t.Helper()
	now := replayRun(t, "wave_tickets", atLine(longAt)).now
	return replayEdited(t, "wave_tickets", atLine(longAt), withEvents(longAt-10,
		status("The tickets take long", &events.ETA{From: now.Add(5 * time.Minute), To: now.Add(90 * time.Minute), Basis: "one ticket of five passed"}, "low",
			"The review gate sent ticket 2 back twice", "The `e2e` suite is slow")))
}

// failing is single_ticket stopped at a failed step that the operator
// investigated, with a command it asks a person to run.
func failing(t *testing.T) *replay {
	t.Helper()
	base := replayRun(t, "single_ticket", atLine(smoothAt))
	started := base.now.Add(-time.Minute)
	const step, path = "code[0]/implement[0]/code", "code@1[0]/implement@1[0]/code"
	return replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(smoothAt,
		&events.Step{Event: "step", Step: step, LoopPath: path, Status: "failed", Loops: 2, Started: &started, Error: "exit 1"},
		&events.Operator{Event: "operator", Kind: "investigation", Step: step, Text: "The fixture testdata/login.json was never copied", Verdict: "answer"},
		&events.Operator{Event: "operator", Kind: "proposal", Step: step, Text: "A fix step that copies the fixture"},
		&events.Question{Event: "question", ID: "qf", Step: step, Ask: "Step code failed.", Choices: []string{"retry", "skip", "stop", "fix"},
			Failure: &events.Failure{Error: "exit 1", Operator: &events.OperatorResponse{Verdict: "answer", WhatHappened: "The **fixture** was missing.",
				LikelyCause: "A stale cache", Confidence: "high", Recommended: &events.Recommendation{Choice: "fix", Text: "copy it first"},
				Fix: &events.FixProposal{Number: 1, Kind: "shell", Description: "Copy the fixture", Commands: []string{"cp a b", "make test"}}}}},
		&events.Question{Event: "question", ID: "qc", Ask: "Run make test to see the failure?", Choices: []string{"run", "run_edited", "decline"},
			About: events.AboutOperatorCommand, Command: &events.CommandAsk{Run: "make test", Cwd: "/w/proj", Why: "to see the failure"}}))
}

// A run with no operator draws the page as before the operator had a
// place on it: its markup is the golden copy's.
func TestARunWithNoOperatorDrawsThePageAsBefore(t *testing.T) {
	r := replayEdited(t, "single_ticket", atLine(smoothAt), withoutOperator)
	if r.run.Operator != nil {
		t.Fatal("the run has an operator")
	}
	v := r.view(Input{})
	if v.Operator != nil {
		t.Fatalf("a run with no operator shows one: %+v", v.Operator)
	}
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	got := markup(page)
	golden := filepath.Join("testdata", "no_operator.html")
	if *update {
		if err := os.WriteFile(golden, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(golden)
	if err != nil {
		t.Fatal(err)
	}
	if got != string(want) {
		t.Errorf("the page of a run with no operator changed:\n%s", firstDiff(string(want), got))
	}
	u, err := UpdateOf(v)
	if err != nil {
		t.Fatal(err)
	}
	if u.Parts["op"] != "" {
		t.Errorf("an update of a run with no operator draws it: %q", u.Parts["op"])
	}
}

// Running smoothly: the control watches, with the latest headline and a
// narrow end arc. The update shows on the control, not in the Now strip,
// and the page draws no sheet of its own: the control shows the Expert
// page's Ask Operator view.
func TestTheOperatorWhileTheRunGoesSmoothly(t *testing.T) {
	r := smooth(t)
	p := r.view(Input{}).Operator
	if p == nil || p.Word != "Watching" || p.Line != "The coder is on round 2" || p.Left != "about 10 to 12 min more" || len(strings.Fields(p.Updates)) != 2 {
		t.Fatalf("presence %+v", p)
	}
	if w := ringWidth(t, p.Ring); w > 10 {
		t.Errorf("the end arc of a narrow estimate is %v%% of the ring", w)
	}
	parts := partsOf(t, r)
	for _, want := range []string{`class="opctl op-watching" data-op-open data-updates="` + p.Updates + `" data-run=`, `<span class="opcta">Ask Operator</span>`, `<span class="opline">The coder is on round 2</span>`, `stroke-dasharray=`} {
		if !strings.Contains(parts["op"], want) {
			t.Errorf("the control holds no %s:\n%s", want, parts["op"])
		}
	}
	if _, ok := parts["sheet"]; ok {
		t.Error("the page draws a sheet of the operator")
	}
	if strings.Contains(parts["now"], "The coder is on round 2") || strings.Contains(parts["now"], "opby") {
		t.Errorf("the Now strip shows the update the control shows:\n%s", parts["now"])
	}
}

// The control marks each update by its place among the run's updates: a
// server that follows the run anew, as status --web or a resume does, reads
// its events from the start and marks the updates it keeps as the first
// did, so a browser counts what is new to it across both; a later update
// adds its mark after them, and an operator with no update marks none.
func TestTheUpdatesKeepTheirMarksAcrossServers(t *testing.T) {
	first := smooth(t)
	marks := first.view(Input{}).Operator.Updates
	// A Waits that saw the run come line by line, and one that found it
	// whole, as a server that starts on a run already going does.
	fresh := smooth(t)
	fresh.waits = NewWaits(fresh.now)
	fresh.waits.Observe(fresh.run, fresh.now)
	if again := fresh.view(Input{}).Operator.Updates; again != marks || len(strings.Fields(marks)) != 2 {
		t.Errorf("a new server marks the updates %q, not %q", again, marks)
	}
	if got := later(t).view(Input{}).Operator.Updates; !strings.HasPrefix(got, marks+" ") || len(strings.Fields(got)) != 3 {
		t.Errorf("a later update marks them %q, after %q", got, marks)
	}
	if got := replayRun(t, "single_ticket", atLine(smoothAt)).view(Input{}).Operator.Updates; got != "" {
		t.Errorf("no update is marked %q", got)
	}
}

// A long step with an estimate: the end arc is wide, and the control says
// the operator's range.
func TestTheOperatorOnALongStep(t *testing.T) {
	p := long(t).view(Input{}).Operator
	if p == nil || p.Left != "about 5 to 90 min more" {
		t.Fatalf("presence %+v", p)
	}
	if w := ringWidth(t, p.Ring); w < 40 {
		t.Errorf("the end arc of a wide estimate is %v%% of the ring", w)
	}
}

// A failure the operator investigated, and a command it asks a person to
// run: the control needs a person. The page answers neither itself: the
// Expert page's modals do.
func TestTheOperatorOnAFailure(t *testing.T) {
	r := failing(t)
	v := r.view(Input{})
	if p := v.Operator; p == nil || p.Word != "Needs you" || p.Class != "op-needs" {
		t.Fatalf("presence %+v", p)
	}
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	for _, not := range []string{"data-reply-form", "data-op-sheet", "qcons"} {
		if strings.Contains(string(page), not) {
			t.Errorf("the page draws %s", not)
		}
	}
}

// Before its first update the control shows the operator's note, and
// before either that it watches the run; an operator that works on a
// question is looking into it; an operator that failed has stopped. An
// update with no estimate says unknown, and once the run ended the
// operator is done, but not while its closing note on the run is still
// owed, and not on a page that stopped following a run with no end.
func TestTheOperatorsWords(t *testing.T) {
	plainRun := replayRun(t, "single_ticket", atLine(smoothAt)).view(Input{}).Operator
	if plainRun == nil || plainRun.Word != "Watching" || plainRun.Line != "Watching the run" || plainRun.Left != "unknown" || plainRun.Ring.Known {
		t.Errorf("no update: %+v", plainRun)
	}
	noted := replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(100, &events.Operator{Event: "operator", Kind: "note", Text: "The run *looks* fine"})).view(Input{}).Operator
	if noted.Line != "The run looks fine" {
		t.Errorf("a note: %+v", noted)
	}
	busy := replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(smoothAt, &events.OperatorWork{Event: "operator_work",
		Running: []events.Turn{{ID: "t3", Kind: "answer", Ask: "How long left?"}, {ID: "t4", Kind: "note"}}}))
	if p := busy.view(Input{}).Operator; p.Word != "Looking into it" {
		t.Errorf("a turn running: %+v", p)
	}
	failed := replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(smoothAt-50, status("Planning the change", nil, "low"),
		&events.Operator{Event: "operator", Kind: "failed", Text: "the harness quit"}))
	if p := failed.view(Input{}).Operator; p.Word != "Operator stopped" || p.Line != "the harness quit" {
		t.Errorf("a failed operator: %+v", p)
	}
	unknown := replayEdited(t, "single_ticket", atLine(smoothAt), withEvents(100, status("Waiting on the gate", nil, "low"))).view(Input{}).Operator
	if unknown.Left != "unknown" || unknown.Ring.Known {
		t.Errorf("an update with no estimate: %+v", unknown)
	}
	ended := replayEdited(t, "single_ticket", nil, withEvents(100, status("Planning the change", nil, "low"))).view(Input{}).Operator
	if ended.Word != "Done" || ended.Left != "" {
		t.Errorf("a run that ended: %+v", ended)
	}
	closing := replayEdited(t, "single_ticket", nil, withEvents(100, status("Planning the change", nil, "low")))
	for _, work := range []events.OperatorWork{
		{Event: "operator_work", Queue: []events.Turn{{ID: "t9", Kind: "note"}}},
		{Event: "operator_work", Running: []events.Turn{{ID: "t9", Kind: "note"}}},
	} {
		closing.run.Apply(&work)
		if p := closing.view(Input{}).Operator; p.Word != "Wrapping up" {
			t.Errorf("a run that ended while its closing note is owed, %+v: %+v", work, p)
		}
	}
	closing.run.Apply(&events.OperatorWork{Event: "operator_work"})
	if p := closing.view(Input{}).Operator; p.Word != "Done" {
		t.Errorf("a run that ended once its closing note is in: %+v", p)
	}
	if p := replayRun(t, "single_ticket", atLine(smoothAt)).view(Input{Over: true, Left: "the runner went away"}).Operator; p.Word == "Done" {
		t.Errorf("a run the page no longer follows: %+v", p)
	}
}

// opCheck is what the control's test script does, as check() in it says.
type opCheck struct {
	Run string `json:"run"`
	// Later is the change the view stream sends once a third update came,
	// as later draws it.
	Later *Update `json:"later,omitempty"`
}

// The control in a browser, at a phone's width and on a desktop, in the
// light and the dark: it is a button that says how many updates are new,
// and Ask Operator shows the Ask Operator view in place of the run, which
// the address names as #operator; there it reads Close Operator and is
// the page current, and the selector's Simple is not; the badge counts
// none of what the view shows, also as a new update comes; Close
// Operator shows the run again, gives the focus back to the control and
// keeps Simple as the mode last used; from the view, the selector's
// Simple shows the run and its Expert leads to the Expert page's Line; and
// nothing is wider than the screen.
func TestTheOperatorsControl(t *testing.T) {
	browsertest.Chromium(t)
	smoothPage, err := Page(smooth(t).view(Input{}))
	if err != nil {
		t.Fatal(err)
	}
	laterUpdate, err := UpdateOf(later(t).view(Input{}))
	if err != nil {
		t.Fatal(err)
	}
	probe := checkHead(t, opCheck{Run: "smooth", Later: &laterUpdate}, "check-data.ts", "operator-control.ts")
	file := filepath.Join(t.TempDir(), "page.html")
	html := strings.Replace(string(smoothPage), "<head>", "<head>"+probe, 1)
	if err := os.WriteFile(file, []byte(html), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, look := range []struct {
		size string
		opts []browsertest.Option
	}{{"390,844", nil}, {"1200,900", []browsertest.Option{browsertest.Dark}}} {
		t.Run(look.size, func(t *testing.T) {
			t.Parallel()
			browsertest.Browse(t, 3*time.Second, look.size, "file://"+file, look.opts...)
		})
	}
}

// Two updates that say the same are two marks, so the badge counts both,
// and the marks go on from the last once the model keeps the oldest no
// more: the badge of a browser that saw one counts only what came after it.
func TestEachUpdateHasItsOwnMark(t *testing.T) {
	run := model.New()
	same := status("Waiting on the gate", nil, "low")
	run.Apply(same)
	run.Apply(same)
	if got := updateMarks(run.Operator); got != "1 2" {
		t.Errorf("two updates that say the same are marked %q", got)
	}
	for range model.KeptStatuses + 1 {
		run.Apply(same)
	}
	marks := strings.Fields(updateMarks(run.Operator))
	if len(marks) != model.KeptStatuses+1 || marks[0] != "3" || marks[len(marks)-1] != strconv.Itoa(model.KeptStatuses+3) {
		t.Errorf("once the oldest are kept no more, the marks run %s to %s, %d of them", marks[0], marks[len(marks)-1], len(marks))
	}
}
