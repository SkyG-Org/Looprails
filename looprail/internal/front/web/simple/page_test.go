package simple

import (
	"encoding/json"
	"html"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

func TestMain(m *testing.M) { os.Exit(hometest.Run(func() int { return browsertest.Run(m) })) }

// viewOf is the page of a run that went through evs, with the stop pin
// pinned.
func viewOf(t *testing.T, pin string, evs ...any) View {
	t.Helper()
	run := model.New()
	run.Apply(&events.Run{Event: "run", State: events.RunRunning, Controls: true})
	run.Apply(&events.Design{Event: "design", Looprail: "demo", Steps: []events.DesignStep{
		{Step: "build", Kind: "shell", Description: "Builds it."},
		{Step: "ask", Kind: "agent", Description: "Asks a person.", Needs: []string{"build"}},
	}})
	for _, ev := range evs {
		run.Apply(ev)
	}
	return Build(Input{Run: run, Now: time.Now(), Pin: pin})
}

func runningUpdate(t *testing.T) ([]byte, map[string]any) {
	t.Helper()
	started := time.Now()
	running := &events.Step{Event: "step", Step: "ask", Status: "running", Loops: 1, Started: &started}
	page, err := Page(viewOf(t, "", running))
	if err != nil {
		t.Fatal(err)
	}
	return page, map[string]any{"parts": map[string]string{"now": "<p>swapped in</p>"}, "title": "Needs you · demo", "icon": "", "end": "", "needs": 1}
}

// checks is the strict TypeScript checks of testdata/ named, compiled with
// the shared testkit and testdata/kit.ts, as one script for the page's
// head, where it runs before the page's own scripts.
func checks(t *testing.T, scripts ...string) string {
	t.Helper()
	return checkts.Script(checkts.CompileChecks(t, "testdata", append([]string{"kit.ts"}, scripts...)...))
}

// meta is v as JSON in a <meta> of the page's head named name, which a
// check reads: data, not code.
func meta(t *testing.T, name string, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return `<meta name="` + name + `" content="` + html.EscapeString(string(b)) + `">`
}

// fixture is what a test drew on the server for its check, which
// testdata/kit.ts reads as simpleTest.fixture().
func fixture(t *testing.T, f any) string {
	t.Helper()
	return meta(t, "looprail-test-fixture", f)
}

// prelude is render's testdata/live-prelude.js, which stands in for the
// server of the Expert page's scripts, after testdata/design.ts, which
// puts design, the looprail they are told of first, on window.testDesign.
func prelude(t *testing.T, design json.RawMessage) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "render", "testdata", "live-prelude.js"))
	if err != nil {
		t.Fatal(err)
	}
	return meta(t, "looprail-test-design", design) + checkts.Script(checkts.CompileChecks(t, "testdata", "design.ts")) + checkts.Script(string(b))
}

// pageFile writes page with head first in its <head>, and gives its
// address.
func pageFile(t *testing.T, page []byte, head string) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+head, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	return "file://" + file
}

// TestTheSimpleChecksTypeCheck compiles every check of testdata/ under
// strict mode with the shared testkit, even where no browser runs them.
func TestTheSimpleChecksTypeCheck(t *testing.T) {
	t.Parallel()
	if js := checkts.CompileChecks(t, "testdata"); js == "" {
		t.Error("testdata/ compiled to nothing")
	}
}

// modalsPage is the Simple page of a run whose step build failed and asks
// what to do, pinned, with the Expert page's scripts it carries fed by
// render's live-prelude.js: testdata/modals.ts checks in a browser what
// only a browser lays out of the Expert page's modals there, and
// ts/simple/page.component.js what they answer and post.
func modalsPage(t *testing.T) []byte {
	t.Helper()
	started := time.Now()
	evs := []any{
		&events.Run{Event: "run", State: events.RunRunning, Controls: true, Inputs: map[string]map[string]any{"": {
			"slug": "fix-login", "api_token": "hunter2", "files": []any{"a.go", "b.go"}, "notes": "short", "target": "unit"}}},
		&events.Step{Event: "step", Step: "build", Status: "failed", Loops: 1, Started: &started, Error: "exit 1"},
		&events.Question{Event: "question", ID: "f1", Step: "build", Ask: "Step build failed.", Choices: []string{"retry", "skip", "stop"}, Failure: &events.Failure{Error: "exit 1"}},
	}
	page, err := Page(viewOf(t, "build", evs...))
	if err != nil {
		t.Fatal(err)
	}
	head := prelude(t, json.RawMessage(`{"looprail":"demo","steps":[{"step":"build","kind":"shell"},{"step":"ask","kind":"agent","needs":["build"]}]}`))
	return []byte(strings.Replace(string(page), "<head>", "<head>"+head, 1))
}

// signalPage is the Simple page of a run whose wait step go waits on
// until.signal, pinned, after render's live-prelude.js: Release… on the
// Steps panel the server drew asks in the Expert page's modal, which
// ts/simple/page.component.js checks.
func signalPage(t *testing.T) []byte {
	t.Helper()
	at := time.Now()
	run := model.New()
	run.Apply(&events.Run{Event: "run", State: events.RunRunning})
	run.Apply(&events.Design{Event: "design", Looprail: "demo", Steps: []events.DesignStep{{Step: "go", Kind: "wait", Wait: &events.DesignWait{Until: "signal"}}}})
	run.Apply(&events.Step{Event: "step", Step: "go", Status: "running", Loops: 1, Started: &at})
	run.Apply(&events.Question{Event: "question", ID: "w1", Step: "go", WaitingOn: events.WaitingOnWait, Description: "a go", Until: "signal", Since: &at, TakesSignal: true})
	page, err := Page(Build(Input{Run: run, Now: at, Pin: "go"}))
	if err != nil {
		t.Fatal(err)
	}
	head := prelude(t, json.RawMessage(`{"looprail":"demo","steps":[{"step":"go","kind":"wait"}]}`))
	return []byte(strings.Replace(string(page), "<head>", "<head>"+head, 1))
}

// The page answers the run through the Expert page's scripts, which it
// carries and which read the run's events, as testdata/modals.ts checks
// at a phone's width and a desktop's of what only a browser lays out: a
// value viewer over an open modal is a native modal, the header's +N chip
// is pressable above the failure modal, which starts below the inputs,
// a group's heading reads as its options, and a tall modal keeps its head
// and foot in the window. What they answer and post is
// ts/simple/page.component.js's.
func TestTheExpertModalsAnswerTheRunOnThePage(t *testing.T) {
	browsertest.Chromium(t)
	html := strings.Replace(string(modalsPage(t)), "</head>", checks(t, "modals.ts")+"</head>", 1)
	url := pageFile(t, []byte(html), "")
	tab := browsertest.NewTab(t)
	for _, size := range []string{"390,844", "1200,900"} {
		tab.Browse(t, 6*time.Second, size, url)
	}
}

// The header fits a phone's width as a desktop's: no row of it runs past
// the window, the description keeps to one line until a press opens it
// whole and readable, the folded status bar holds its progress bar on a
// row of its own across its width, the button rows are centred, Pause and
// Stop… alike wide, and the status bar takes at most a third of the
// window. The title row holds Ask Operator, the selector of the views
// with its four entries, State with a count of three digits, in one row,
// each at least 44px high and none cut, and the theme button, none over
// another. Scrolled down, only the title row and the status bar under it
// are left at the top.
func TestTheHeaderAtAPhonesWidthAndADesktops(t *testing.T) {
	browsertest.Chromium(t)
	r := replayRun(t, "wave_tickets", atQuestion("q1")).named("/home/a/proj/.looprail/runs/20261206-0123456789ab", "checkpoint.json",
		"Ship the header of the simple page with its chips", "/home/a/proj/.looprail/wave_tickets.toml")
	r.run.Apply(&events.Operator{Event: "operator", Kind: "started", Text: "the operator started"})
	r.run.Apply(status("Watching the tickets", nil, "medium"))
	d := *r.run.Design
	d.State = []events.DesignState{{Name: "phase", Default: "plan"}}
	r.run.Apply(&d)
	v := r.view(Input{Root: "/home/a/proj", Gen: true})
	v.Changes = 123
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	// The run's events offer its controls, which the Expert page's script
	// draws in the status bar, as testdata/header.ts checks.
	url := pageFile(t, page, checks(t, "header.ts"))
	tab := browsertest.NewTab(t)
	for _, size := range []string{"390,844", "1440,900"} {
		for _, opts := range [][]browsertest.Option{nil, {browsertest.Dark}} {
			tab.Browse(t, 4*time.Second, size, url, opts...)
		}
	}
}

// A long value of the Run details card is a chip that opens the value
// viewer: a tree with its folds, Expand all and Copy, its secrets masked,
// which a live update of the card leaves open and as it was, and Esc gives
// the focus back to the chip drawn since. A value its line holds shows
// inline, text shows as text, and a secret's value shows the mask on its
// chip and under Reveal in the viewer, as testdata/viewer.ts checks of the
// native viewer, its text as laid out and where the focus goes.
func TestAValueOpensInTheViewer(t *testing.T) {
	browsertest.Chromium(t)
	run := model.New()
	run.Apply(&events.Design{Event: "design", Looprail: "demo", Steps: []events.DesignStep{{Step: "build", Kind: "shell"}}})
	run.Apply(&events.Run{Event: "run", State: events.RunRunning, Inputs: map[string]map[string]any{"": {
		"body":        strings.Repeat("a long body of text ", 30),
		"slug":        "fix-login",
		"api_key":     map[string]any{"id": "k1", "value": "s3cret-key", "note": strings.Repeat("z", 90)},
		"private_key": "-----BEGIN KEY----- " + strings.Repeat("pemsecret ", 40),
		"config":      map[string]any{"db": map[string]any{"host": "db.internal", "token": "s3cret", "pool": map[string]any{"min": 1.0, "max": 9.0, "note": strings.Repeat("p", 70)}}, "note": strings.Repeat("x", 60)},
	}}})
	v := Build(Input{Run: run, Now: time.Now()})
	run.Apply(&events.State{Event: "state", Values: map[string]any{"n": 1.0}, Change: &events.StateChange{Step: "build", Loop: 1, Op: "set", Name: "n"}})
	u, err := UpdateOf(Build(Input{Run: run, Now: time.Now()}))
	if err != nil {
		t.Fatal(err)
	}
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	html := string(page)
	for _, not := range []string{"data-value-dialog", "data-view-all", "Show all", "s3cret-key</"} {
		if strings.Contains(html, not) {
			t.Errorf("the page draws %s", not)
		}
	}
	browsertest.Shared(t).Browse(t, 4*time.Second, "1000,900", pageFile(t, page, fixture(t, map[string]any{"details": u.Parts["details"]})+checks(t, "viewer.ts")))
}

// The Run details card is closed until a person opens it, and it stays
// open or closed as a person left it as it is swapped for a new one. The
// header's +N chip opens every input of the run in a modal of its own, a
// secret's masked, with no move of the page, and the open card fits a
// phone's width, as testdata/details.ts checks.
func TestTheRunDetailsCardAndEveryInput(t *testing.T) {
	browsertest.Chromium(t)
	run := model.New()
	run.Apply(&events.Design{Event: "design", Looprail: "demo", Steps: []events.DesignStep{{Step: "build", Kind: "shell"}}})
	run.Apply(&events.Run{Event: "run", State: events.RunRunning, Inputs: map[string]map[string]any{"": {
		"a": "1", "b": "2", "body": strings.Repeat("a long body of text ", 30), "db_password": "hunter2", "labels": []any{"ui", "web"},
		"config": map[string]any{"db": map[string]any{"host": "db.internal", "token": "s3cret"}, "note": strings.Repeat("x", 60)},
	}}})
	run.Apply(&events.State{Event: "state", Values: map[string]any{"n": 0.0}})
	v := Build(Input{Run: run, Now: time.Now()})
	run.Apply(&events.State{Event: "state", Values: map[string]any{"n": 1.0}, Change: &events.StateChange{Step: "build", Loop: 1, Op: "set", Name: "n"}})
	u, err := UpdateOf(Build(Input{Run: run, Now: time.Now()}))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(u.Parts["details"], "last set by build") {
		t.Fatalf("the changed card does not show the change: %s", u.Parts["details"])
	}
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	browsertest.Shared(t).Browse(t, 4*time.Second, "390,844", pageFile(t, page, fixture(t, map[string]any{"details": u.Parts["details"]})+checks(t, "details.ts")))
}

// At a desktop's width the panel takes at least 90% of the window, and at
// a phone's it takes the window less its padding, as it always did. Prose
// keeps to about 80 characters a line. Run details' inputs have no column
// of their own for a default: an input left at its default is marked
// default after its value, one given in place of its default says its
// default under it, and a state entry's note is under its value, as
// testdata/widths.ts checks.
func TestThePageAtADesktopsWidthAndAPhones(t *testing.T) {
	browsertest.Chromium(t)
	n := events.DesignState{Name: "n", Schema: map[string]any{"type": "integer"}, Default: 0.0}
	run, w := runOf(demoDesign(n),
		&events.Confirm{Event: "confirm", Inputs: []events.ConfirmInput{{Name: "issue", Default: 1.0, Value: 1.0, Source: "default"},
			{Name: "draft", Default: false, Value: true, Source: "given"}}},
		&events.Closed{Event: "closed", ID: "confirm"},
		running(map[string]map[string]any{"": {"issue": 1.0, "draft": true}}),
		&events.State{Event: "state", Values: map[string]any{"n": 0.0}},
		&events.State{Event: "state", Values: map[string]any{"n": 1.0}, Change: &events.StateChange{Step: "build", Loop: 1, Op: "set", Name: "n"}})
	page, err := Page(Build(Input{Run: run, Now: time.Now(), Waits: w}))
	if err != nil {
		t.Fatal(err)
	}
	url := pageFile(t, page, checks(t, "widths.ts"))
	for _, size := range []string{"2000,1000", "390,844"} {
		browsertest.Shared(t).Browse(t, 4*time.Second, size, url)
	}
}

// TestSimpleComponents runs ts/simple/page.component.js in jsdom against
// pages drawn here: the parts a change swaps in, the header's chips, the
// estimate's tip, the Expert page's modals the page carries, which answer
// and post as on the Expert page, and Release… of a wait on until.signal.
func TestSimpleComponents(t *testing.T) {
	r := replayRun(t, "wave_tickets", atQuestion("q1")).named("/home/a/proj/.looprail/runs/20261206-0123456789ab", "checkpoint.json", "Ship the header", "/home/a/proj/.looprail/wave_tickets.toml")
	v := r.view(Input{Root: "/home/a/proj"})
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	same, err := UpdateOf(v)
	if err != nil {
		t.Fatal(err)
	}
	header := replayRun(t, "single_ticket", atLine(400)).named("/home/a/proj/.looprail/runs/x-0123456789ab", "checkpoint.json", "Home", "/home/a/proj/ship.toml")
	chips, err := Page(header.view(Input{Root: "/home/a/proj"}))
	if err != nil {
		t.Fatal(err)
	}
	var heads []string
	for _, title := range []string{"Second", "Third"} {
		update, err := UpdateOf(header.view(Input{Root: "/home/a/proj", Title: &title}))
		if err != nil {
			t.Fatal(err)
		}
		heads = append(heads, update.Parts["head"])
	}
	estimate := replayRun(t, "single_ticket", atLine(400)).view(Input{})
	estimatePage, err := Page(estimate)
	if err != nil {
		t.Fatal(err)
	}
	estimateSame, err := UpdateOf(estimate)
	if err != nil {
		t.Fatal(err)
	}
	if browsertest.Replay("updates") {
		t.Run("TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing", func(t *testing.T) {
			browsertest.Chromium(t)
			browsertest.Shared(t).Browse(t, 2*time.Second, "1000,900", pageFile(t, page, fixture(t, map[string]any{"same": same})+checks(t, "replay-update.ts")))
		})
	}
	if browsertest.Replay("chips") {
		t.Run("TestTheHeaderKeepsItsChipsAsItIsDrawnAnew", func(t *testing.T) {
			browsertest.Chromium(t)
			browsertest.Shared(t).Browse(t, 4*time.Second, "1000,900", pageFile(t, chips, fixture(t, map[string]any{"heads": heads})+checks(t, "replay-header.ts")))
		})
	}
	running, check := runningUpdate(t)
	browsertest.Components(t, "../../ts", "simple", map[string]any{
		"page": string(page), "same": same, "chips": string(chips), "heads": heads,
		"running": string(running), "update": check,
		"estimate": string(estimatePage), "estimateSame": estimateSame,
		"modals": string(modalsPage(t)), "signal": string(signalPage(t)),
	})
}
