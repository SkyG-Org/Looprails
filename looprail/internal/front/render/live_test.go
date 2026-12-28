package render

import (
	"encoding/json"
	"html"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/design"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// builtScript is the compiled script of the base name name, as the pages
// carry it.
func builtScript(t *testing.T, name string) string {
	t.Helper()
	p, ok := scriptPaths()[name]
	if !ok {
		t.Fatalf("%s is not in %s", name, builtDir)
	}
	b, err := assetFiles.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func livePage(t *testing.T) string {
	t.Helper()
	page, err := Live("")
	if err != nil {
		t.Fatal(err)
	}
	return string(page)
}

// The live page is drawn with no looprail: it carries the run bar, the
// requests, both live assets and the elements its scripts draw the
// looprail around, and draws no view of its own.
func TestLivePage(t *testing.T) {
	page := livePage(t)
	for _, want := range []string{
		`<div id="runbar" class="runbar" data-el="run-bar" role="status" aria-live="polite">`,
		`<section id="requests" class="requests" data-el="requests" aria-label="What the run asks" hidden></section>`,
		`<header class="top blend c-slots c-inputs c-now" data-el="header">`, `<section class="railhost" data-el="line"`, `<div class="build-version" data-el="version">`,
		`Served by looprail run --web`, pageAssets().LiveCSS, pageAssets().LiveJS,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the live page has no %.80s", want)
		}
	}
	for _, gone := range []string{`class="view"`, `class="stepdata"`, `<article class="card`, `class="setup"`, `class="title vtitle"`} {
		if strings.Contains(body(page), gone) {
			t.Errorf("the live page draws a looprail: %s", gone)
		}
	}
}

// The live page run --web serves beside the Simple page draws the
// selector of the views, Simple, Expert and Setup, once, before the Theme
// button, as the views part, right after the run's Ask Operator control,
// and draws both, its inputs and its status bar from the Simple page's
// changes, at view. The live page served by no server draws the selector
// without Simple, with addresses of its own views, and none of the parts.
func TestLiveServedPageSwitchesToTheSimplePage(t *testing.T) {
	page := body(livePage(t))
	for _, gone := range []string{`data-to="simple"`, `data-view="view"`, `data-part=`, `data-el="status-bar"`, `data-to="state"`} {
		if strings.Contains(page, gone) {
			t.Errorf("the live page served by no server has %s", gone)
		}
	}
	if !strings.Contains(page, `<a href="#overview~line" data-to="expert"`) || !strings.Contains(page, `<a href="#overview~setup" data-to="setup"`) {
		t.Error("the live page served by no server has no selector of its own views")
	}
	b, err := LiveServed("")
	if err != nil {
		t.Fatal(err)
	}
	served := string(b)
	const sw = `<div class="viewswrap" data-part="views"><nav class="pageswitch" data-el="view-selector" aria-label="Views of the run" data-view="overview">` +
		`<a href="simple" data-to="simple" title="The Simple page of this run">Simple</a>` +
		`<a href="expert#overview~line" data-to="expert" title="The Expert page of this run, at the Line of its steps">Expert</a>` +
		`<a href="expert#overview~setup" data-to="setup" title="The agents, decision models and limits the looprail runs with">Setup</a></nav></div>`
	if n := strings.Count(served, `data-el="view-selector"`); n != 1 || !strings.Contains(served, sw) {
		t.Fatalf("the served Expert page has %d selectors, or not %s", n, sw)
	}
	if strings.Index(served, sw) > strings.Index(served, `id="theme-open"`) {
		t.Error("the selector comes after the Theme button")
	}
	for _, want := range []string{` data-view="view">`, `<div class="opwrap" data-part="op"></div>` + "\n" + sw, `<span data-part="inputs"></span>`, `<div data-part="now"></div>`, `data-el="status-bar"`} {
		if !strings.Contains(served, want) {
			t.Errorf("the served Expert page has no %s", want)
		}
	}
	if strings.Contains(served, `class="modes`) || strings.Contains(served, ">Line<") {
		t.Error("the served Expert page still has a nav of modes, or an entry named Line")
	}
}

func TestStaticPageIsNotLive(t *testing.T) {
	for name, page := range map[string]string{"file": filePage(t), "folder": folderPage(t)} {
		for _, gone := range []string{pageAssets().LiveJS, pageAssets().LiveCSS, `id="runbar"`, `id="requests"`, "runchips", "runtitle", "EventSource", "--web", `data-to="simple"`, `data-part=`} {
			if strings.Contains(page, gone) {
				t.Errorf("the static %s page has %.80s", name, gone)
			}
		}
	}
}

// liveFixture is what a live page's test hands testdata/checks/live-prelude.ts, in
// <meta name="looprail-test-live">, as its LiveFixture: the design the
// runner sends, the text of the briefs it names, the views part of a run
// that keeps state, whether the prelude keeps the design back, and whether
// a reduction replays its Chromium checks.
type liveFixture struct {
	Design any               `json:"design,omitempty"`
	Briefs map[string]string `json:"briefs,omitempty"`
	Views  string            `json:"views,omitempty"`
	Held   bool              `json:"held,omitempty"`
	Replay bool              `json:"replay,omitempty"`
}

// liveMeta is fixture as the <meta name="looprail-test-live"> the prelude
// reads.
func liveMeta(t *testing.T, fixture any) string {
	t.Helper()
	b, err := json.Marshal(fixture)
	if err != nil {
		t.Fatal(err)
	}
	return `<meta name="looprail-test-live" content="` + html.EscapeString(string(b)) + `">`
}

// livePrelude is the fake server a live check runs after, as one script
// element: the testkit and checksDir's live-search.ts and live-prelude.ts,
// compiled.
func livePrelude(t *testing.T) string {
	t.Helper()
	return checkts.Script(checkts.CompileChecks(t, checksDir, "live-search.ts", "live-prelude.ts"))
}

// liveCheck is the script element of the check name of checksDir, which
// runs after livePrelude: strict TypeScript, compiled against the page's
// declarations and the testkit the prelude carries.
func liveCheck(t *testing.T, name string) string {
	t.Helper()
	return checkts.Script(checkts.Compiled(t, checksDir, name))
}

// liveFile writes the live page with the design the runner sends for
// fixture, the text of the briefs it names, the prelude that fakes the
// server and then each of scripts: a .js from testdata, or a check in
// strict TypeScript from testdata/checks, compiled with the shared
// testkit. It answers its path.
func liveFile(t *testing.T, fixture string, scripts ...string) string {
	t.Helper()
	page, err := Live("")
	if err != nil {
		t.Fatal(err)
	}
	return livePageFile(t, page, fixture, scripts...)
}

// servedFile is liveFile for the Expert page run --web serves, whose
// header draws its parts, the selector of the views among them, from the
// Simple page's changes, which a script sends with sendParts.
func servedFile(t *testing.T, fixture string, scripts ...string) string {
	t.Helper()
	page, err := LiveServed("")
	if err != nil {
		t.Fatal(err)
	}
	return livePageFile(t, page, fixture, scripts...)
}

// livePageFile writes page, a live page, as liveFile does.
func livePageFile(t *testing.T, page []byte, fixture string, scripts ...string) string {
	t.Helper()
	return writeLivePage(t, page, fixture, false, scripts)
}

// writeLivePage writes page as livePageFile does, and with held the
// prelude keeps the design back for the case to send, as undesignedFile's.
func writeLivePage(t *testing.T, page []byte, fixture string, held bool, scripts []string) string {
	t.Helper()
	ds := design.Of(loadFixture(t, fixture), fixtures)
	briefs := map[string]string{}
	for _, s := range ds.Steps {
		if s.Brief == "" {
			continue
		}
		b, err := os.ReadFile(s.Brief)
		if err != nil {
			t.Fatal(err)
		}
		briefs[s.Brief] = string(b)
	}
	// views is the views part of a run that keeps state, as the Simple
	// page's changes draw it, with 987654 for its count of changes.
	views, err := ViewSelector(Selector{Simple: "simple", Expert: "expert", View: overviewID, Label: runViews, State: true, Changes: 987654, Here: "simple"})
	if err != nil {
		t.Fatal(err)
	}
	replay := false
	for _, name := range scripts {
		replay = replay || browsertest.Replay(strings.TrimPrefix(strings.TrimSuffix(name, filepath.Ext(name)), "live-"))
	}
	var head strings.Builder
	head.WriteString(liveMeta(t, liveFixture{Design: ds, Briefs: briefs, Views: string(views), Held: held, Replay: replay}))
	head.WriteString(livePrelude(t))
	for _, name := range scripts {
		head.WriteString(liveCheck(t, name))
	}
	file := filepath.Join(t.TempDir(), "live.html")
	if err := os.WriteFile(file, []byte(strings.Replace(string(page), "<head>", "<head>"+head.String(), 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	return file
}

// checksDir holds the strict TypeScript checks the page's tests put on it,
// on the shared testkit, ts/testkit, after its live-prelude.ts on a
// live page, whether they run in jsdom or in Chromium.
// internal/browsertest compiles them once per test binary.
const checksDir = "testdata/checks"

// testScript is the script element of the check name of checksDir, with
// the testkit before it, for a page that carries no prelude, as a static
// page.
func testScript(t *testing.T, name string) string {
	t.Helper()
	return checkts.Script(checkts.CompileChecks(t, checksDir, name))
}

// liveComponent runs file, a page with the checks of a scenario in its
// head, in a jsdom window of Node at each of widths, 1440 with none, with
// query in its address, as ts/expert/core/scenario/scenario.component.ts
// does: the scenario passes once it marks the body data-test="passed",
// and fails on a page error, data-failure, or after a minute of the
// page's clock. A scenario that measures no layout runs here and not in
// Chromium.
func liveComponent(t *testing.T, file, query string, widths ...int) {
	t.Helper()
	if len(widths) == 0 {
		widths = []int{1440}
	}
	t.Parallel()
	browsertest.Components(t, "../ts", "expert/core/scenario", map[string]any{"scenario": file, "query": query, "widths": widths})
}

// liveScenario draws the live page of fixture, as liveFile does, with
// testdata/script, and runs it in headless Chromium at a phone's size and
// a desktop's, or at sizes, one after another in one tab.
func liveScenario(t *testing.T, fixture, script string, sizes ...string) {
	t.Helper()
	if len(sizes) == 0 {
		liveScenarioWith(t, fixture, script)
		return
	}
	browsertest.Chromium(t)
	browseSizes(t, "file://"+liveFile(t, fixture, script), sizes...)
}

func browserTest(t *testing.T) {
	t.Helper()
	browsertest.Chromium(t)
	t.Parallel()
}

// The live page holds and shows the run as it goes, as
// testdata/checks/live-core.ts checks, in jsdom.
func TestLiveCore(t *testing.T) {
	liveComponent(t, liveFile(t, "ship.toml", "live-core.ts"), "")
}

// The header of a busy run: the meters, saturated first and the idle
// dimmed, with what a screen reader hears; the stat groups; the identity
// line with its short run id, its path chips that show their relative
// path in a tip under the chip and copy the absolute one, falling back
// when the clipboard refuses,
// and its description that opens; the bar's edge cases and every state of
// the run, at a phone's width, about 900px and a desktop's, in both
// themes, as testdata/checks/live-header.ts checks.
func TestLiveHeader(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-header.ts", "390,844", "900,900", "1400,1000")
}

// The end of a run takes over the header: each end with its word, its
// icon and its colour, legible in both themes, its words, counts and the
// command to continue it, and no overflow, at 320px, about 900px and
// 1600px wide; with no entrance on a page opened once the run was over,
// nothing that animates under reduced motion, and no end for a run
// looprail stopped following, as testdata/checks/live-end.ts checks.
func TestLiveEnd(t *testing.T) {
	browserTest(t)
	file := liveFile(t, "ship.toml", "live-end.ts")
	tab := browsertest.NewTab(t)
	for _, c := range []struct {
		name, size, query string
		opts              []browsertest.Option
	}{
		{"320", "320,568", "", nil}, {"900", "900,900", "", nil}, {"1600", "1600,1000", "", nil},
		{"opened", "1400,1000", "?opened", nil}, {"left", "1400,1000", "?left", nil},
		{"still", "1400,1000", "?still", []browsertest.Option{browsertest.ReducedMotion}},
	} {
		t.Run(c.name, func(t *testing.T) {
			tab.Browse(t, 20*time.Second, c.size, "file://"+file+c.query, c.opts...)
		})
	}
}

// The status bar of the Expert page run --web serves hides while it holds
// no Now strip and no control shows, as shell.css says, so it shows once
// the server offers Pause and Stop…, before the view stream delivers or
// when it never does; and base.css hides whatever is [hidden], as the
// component tests read a control that does not show. That the controls
// show, post and follow the run is ts/expert/shell/control.component.ts's.
func TestTheEmptyStatusBarHides(t *testing.T) {
	hides := map[string]string{}
	for _, name := range []string{"base.css", "shell.css"} {
		css, err := assetFiles.ReadFile("assets/css/" + name)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range cssRules(string(css)) {
			for _, d := range r.decls {
				if d[0] == "display" && strings.HasPrefix(d[1], "none") {
					for _, sel := range strings.Split(r.selector, ", ") {
						hides[sel] = d[1]
					}
				}
			}
		}
	}
	for sel, how := range map[string]string{
		`[hidden]`: "none !important",
		`.blend .nowbox:not(:has([data-part="now"] > *)):not(:has(.runcontrols:not([hidden])))`: "none",
	} {
		if hides[sel] != how {
			t.Errorf("the page's CSS does not hide %s with display: %s", sel, how)
		}
	}
}

// The Expert page run --web serves shows the Simple page's Ask Operator
// control, which the Simple page's changes bring as the header's op part,
// with its badge, with the Simple page's look and within the screen, as
// testdata/checks/live-opctl.ts checks. Where it sits, its badge's count, the
// view it opens and the view Close Operator returns to are
// TestLiveComponents' (../ts/expert/op/opctl.component.ts).
func TestLiveServedAskOperatorIsTheSimplePagesControl(t *testing.T) {
	browserTest(t)
	liveServedScenario(t, "live-opctl.ts")
}

// liveServedScenario draws the Expert page run --web serves for ship.toml,
// as liveFile does, with testdata/script, at a phone's size and a
// desktop's, one after another in one tab.
func liveServedScenario(t *testing.T, script string) {
	t.Helper()
	page, err := LiveServed("")
	if err != nil {
		t.Fatal(err)
	}
	browseSizes(t, "file://"+livePageFile(t, page, "ship.toml", script), "390,844", "1400,1000")
}

// On the Expert page run --web serves, the header's +N chip opens every
// input of the run in a modal of its own, and over an open modal too: the
// header's row of inputs stays pressable above the scrim, and Esc closes
// the inputs modal alone, as testdata/checks/live-inputs.ts checks.
func TestLiveServedInputsChipOpensEveryInput(t *testing.T) {
	browserTest(t)
	page, err := LiveServed("")
	if err != nil {
		t.Fatal(err)
	}
	file := livePageFile(t, page, "ship.toml", "live-inputs.ts")
	for _, size := range []string{"390,844", "1400,1000"} {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, "file://"+file)
		})
	}
}

// On the Expert page run --web serves, scrolling the Outputs modal's body
// leaves the header and the modal as they are, and scrolling the line
// with no modal open drops the parts of the header that scroll away and
// brings them back at its top, as testdata/checks/live-scroll.ts checks.
func TestLiveServedHeaderStaysWhileAModalScrolls(t *testing.T) {
	browserTest(t)
	liveServedScenario(t, "live-scroll.ts")
}

// Every element of the web inventory on the live page is found by its
// data-el, as testdata/checks/live-elements.ts checks, in jsdom.
func TestLiveElementsAreFoundByTheirName(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-elements.ts"), "")
}

// The Outputs modal of a run that is over, at a phone's size and a
// desktop's: its size, its foot in view, focus on Close and back on the
// button, and the value viewer, a native modal dialog above it, which
// copies a secret as the mask until a reader reveals it, as
// testdata/checks/live-outputs.ts checks. What it shows and copies, and when it
// opens by itself, is ts/expert/shell/outputs.component.ts's.
func TestLiveOutputs(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-outputs.ts", "390,844", "1440,1000")
}
