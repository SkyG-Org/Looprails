package simple

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

func TestMain(m *testing.M) { os.Exit(browsertest.Run(m)) }

// checkHead builds the <head> injection for a strict TypeScript browser check
// compiled from testdata/ together with the shared testkit. When data is
// non-nil it is serialized into a JSON data element read by check-data.ts.
func checkHead(t *testing.T, data any, scripts ...string) string {
	t.Helper()
	var head strings.Builder
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		head.WriteString(`<script type="application/json" id="simple-check-data">`)
		head.Write(b)
		head.WriteString(`</script>`)
	}
	js := checkts.CompileChecks(t, "testdata", scripts...)
	head.WriteString("<script>")
	head.WriteString(js)
	head.WriteString("</script>")
	return head.String()
}

// preludeCheckHead builds the <head> injection for a browser check that runs
// after render's live-prelude.js. data may include testDesign and testBriefs,
// which prelude-init.ts copies onto window before live-prelude.js runs.
func preludeCheckHead(t *testing.T, data any, script string) string {
	t.Helper()
	prelude, err := os.ReadFile(filepath.Join("..", "..", "render", "testdata", "live-prelude.js"))
	if err != nil {
		t.Fatal(err)
	}
	var head strings.Builder
	head.WriteString(checkHead(t, data, "prelude-init.ts"))
	head.WriteString("<script>")
	head.Write(prelude)
	head.WriteString("</script><script>")
	head.WriteString(checkts.CompileChecks(t, "testdata", "check-data.ts", script))
	head.WriteString("</script>")
	return head.String()
}

// TestSimpleCheckScriptsTypeCheck verifies that every browser check script in
// testdata/ compiles cleanly under strict TypeScript with the shared testkit
// even when Chromium tests are skipped, and that no raw .js file remains there.
func TestSimpleCheckScriptsTypeCheck(t *testing.T) {
	t.Parallel()
	entries, err := os.ReadDir("testdata")
	if err != nil {
		t.Fatal(err)
	}
	var tsScripts []string
	for _, e := range entries {
		name := e.Name()
		if strings.HasSuffix(name, ".js") {
			t.Errorf("testdata/%s: browser checks must be strict TypeScript (*.ts)", name)
		}
		if strings.HasSuffix(name, ".ts") && !strings.HasSuffix(name, ".d.ts") {
			tsScripts = append(tsScripts, name)
		}
	}
	if len(tsScripts) == 0 {
		t.Fatal("no *.ts browser check scripts found in testdata/")
	}
	for _, script := range tsScripts {
		if js := checkts.CompileChecks(t, "testdata", script); js == "" {
			t.Errorf("%s compiled to empty output", script)
		}
	}
}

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

// Serve the page below a run path, so the browser has to resolve the
// relative view stream and preserve the query when subscribing.
func browseServed(t *testing.T, page []byte, probe string, update any) {
	t.Helper()
	html := strings.Replace(string(page), "<head>", "<head>"+probe, 1)
	msg, err := json.Marshal(update)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /run/{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, html)
	})
	mux.HandleFunc("GET /run/view", func(w http.ResponseWriter, r *http.Request) {
		if update == nil || r.URL.RawQuery != "pin=ask" || r.Header.Get("Accept") != "text/event-stream" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: %s\n\n", msg)
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	browsertest.Browse(t, 4*time.Second, "1000,900", server.URL+"/run/?pin=ask")
}

func TestAnUpdateSwapsThePartsIn(t *testing.T) {
	browsertest.Chromium(t)
	page, update := runningUpdate(t)
	browseServed(t, page, checkHead(t, nil, "update-swaps.ts"), update)
}

// The page answers the run through the Expert page's scripts, which it
// carries and which read the run's events, as testdata/simple-modals.ts
// checks with render's stand-in for the server: the request and failure
// modals, a sign-in to agent harnesses, the Steps panel's row, Stop, the
// value viewer over an open modal, the +N chip's modal of every input and
// the Outputs modal.
func TestTheExpertModalsAnswerTheRunOnThePage(t *testing.T) {
	browsertest.Chromium(t)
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
	head := preludeCheckHead(t, map[string]any{
		"testDesign": map[string]any{
			"looprail": "demo",
			"steps": []map[string]any{
				{"step": "build", "kind": "shell"},
				{"step": "ask", "kind": "agent", "needs": []string{"build"}},
			},
		},
	}, "simple-modals.ts")
	html := strings.Replace(string(page), "<head>", "<head>"+head, 1)
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(html), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, size := range []string{"390,844", "1200,900"} {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browsertest.Browse(t, 6*time.Second, size, "file://"+file)
		})
	}
}

// Release… on the Steps panel of a wait on until.signal, which the server
// draws, asks in the Expert page's modal, which the page carries, and
// posts the signal, as testdata/simple-signal.ts checks.
func TestReleaseOnThePageAsksAndPostsTheSignal(t *testing.T) {
	browsertest.Chromium(t)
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
	head := preludeCheckHead(t, map[string]any{
		"testDesign": map[string]any{
			"looprail": "demo",
			"steps":    []map[string]any{{"step": "go", "kind": "wait"}},
		},
	}, "simple-signal.ts")
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+head, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	browsertest.Browse(t, 6*time.Second, "1200,900", "file://"+file)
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
	probe := checkHead(t, nil, "header-layout.ts")
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+probe, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, size := range []string{"390,844", "1440,900"} {
		for _, opts := range [][]browsertest.Option{nil, {browsertest.Dark}} {
			browsertest.Browse(t, 4*time.Second, size, "file://"+file, opts...)
		}
	}
}

// A path chip of the header shows its relative path while it has the
// focus, copies its absolute path on a press, flashes "copied" and tells a
// screen reader, as the Expert page's chips do.
func TestTheHeaderChipsCopyTheirPaths(t *testing.T) {
	browsertest.Chromium(t)
	r := replayRun(t, "single_ticket", atLine(400)).named("/home/a/proj/.looprail/runs/x-0123456789ab", "checkpoint.json", "Home", "/home/a/proj/ship.toml")
	page, err := Page(r.view(Input{Root: "/home/a/proj"}))
	if err != nil {
		t.Fatal(err)
	}
	probe := checkHead(t, map[string]any{"replay": browsertest.Replay("chips")}, "check-data.ts", "header-chips.ts")
	browseServed(t, page, probe, nil)
}

// browseProbe opens page with probe run before the page's own script, as
// the tests above do, and waits up to wait for it to pass.
func browseProbe(t *testing.T, page []byte, probe string, wait time.Duration) {
	t.Helper()
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+probe, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	browsertest.Browse(t, wait, "1000,900", "file://"+file)
}

// The time card shows the estimate with no text under it: what it is
// drawn from and leaves out shows in its tip while the estimate has the
// keyboard's focus, until Escape, which holds as the part is drawn anew,
// and once a click or a tap opens it, as the part is drawn anew, until a
// click outside closes it; drawn with no tip, it forgets it was open.
func TestTheEstimateExplainsItselfOnlyInItsTip(t *testing.T) {
	browsertest.Chromium(t)
	v := replayRun(t, "single_ticket", atLine(400)).view(Input{})
	page, err := Page(v)
	if err != nil {
		t.Fatal(err)
	}
	u, err := UpdateOf(v)
	if err != nil {
		t.Fatal(err)
	}
	probe := checkHead(t, map[string]any{"same": u}, "check-data.ts", "estimate-tip.ts")
	browseProbe(t, page, probe, 2*time.Second)
}

// A long value of the Run details card is a chip that opens the value
// viewer: a tree with its folds, Expand all and Copy, its secrets masked,
// which a live update of the card leaves open and as it was, and Esc gives
// the focus back to the chip drawn since. A value its line holds shows
// inline, text shows as text, and a secret's value shows the mask on its
// chip and under Reveal in the viewer.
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
	probe := checkHead(t, map[string]any{"changed": u.Parts["details"]}, "check-data.ts", "value-viewer.ts")
	browseProbe(t, page, probe, 4*time.Second)
}

// The Run details card is closed until a person opens it, and it stays
// open or closed as a person left it as it is swapped for a new one. The
// header's +N chip opens every input of the run in a modal of its own, a
// secret's masked, with no move of the page, and the open card fits a
// phone's width.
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
	probe := checkHead(t, map[string]any{"changed": u.Parts["details"]}, "check-data.ts", "run-details.ts")
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+probe, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	browsertest.Browse(t, 4*time.Second, "390,844", "file://"+file)
}

// At a desktop's width the panel takes at least 90% of the window, and at
// a phone's it takes the window less its padding, as it always did. Prose
// keeps to about 80 characters a line. Run details' inputs have no column
// of their own for a default: an input left at its default is marked
// default after its value, one given in place of its default says its
// default under it, and a state entry's note is under its value.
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
	probe := checkHead(t, nil, "page-layout.ts")
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+probe, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, size := range []string{"2000,1000", "390,844"} {
		browsertest.Browse(t, 4*time.Second, size, "file://"+file)
	}
}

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
	if browsertest.Replay("updates") {
		t.Run("TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing", func(t *testing.T) {
			replayUpdate(t, page, same)
		})
	}
	if browsertest.Replay("chips") {
		t.Run("TestTheHeaderKeepsItsChipsAsItIsDrawnAnew", func(t *testing.T) {
			replayHeader(t, chips, heads)
		})
	}
	running, check := runningUpdate(t)
	browsertest.Components(t, "../../ts", "simple", map[string]any{
		"page": string(page), "same": same, "chips": string(chips), "heads": heads,
		"running": string(running), "update": check,
	})
}

func replayUpdate(t *testing.T, page []byte, same Update) {
	browsertest.Chromium(t)
	probe := checkHead(t, map[string]any{"same": same}, "check-data.ts", "replay-update.ts")
	browseProbe(t, page, probe, 2*time.Second)
}

func replayHeader(t *testing.T, chips []byte, heads []string) {
	browsertest.Chromium(t)
	probe := checkHead(t, map[string]any{"heads": heads}, "check-data.ts", "replay-header.ts")
	browseProbe(t, chips, probe, 4*time.Second)
}
