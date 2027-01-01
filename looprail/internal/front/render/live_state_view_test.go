package render

import (
	"strings"
	"testing"
)

// The State view lists the runs that keep a state and shows each entry of
// the one chosen: its type, description, value by its type and changes,
// its History and the runs of a step that ran twice. A value that changes
// updates and flashes its row, the keyboard reaches every control and
// shows its focus, the list follows the theme, sits beside the entries on
// a desktop and over them at 820px and narrower with nothing wider than
// the window, and a reload opens the same run, as
// testdata/checks/live-state-view.ts checks on the run
// testdata/checks/live-state-run.ts sets on the Expert page run --web
// serves, whose selector of the views the Simple page's changes draw. It
// runs in headless Chromium, for the focus, the layout and the reload, at
// a phone's size, at 820px, where the State view stacks, and at a
// desktop's.
func TestLiveStateView(t *testing.T) {
	browserTest(t)
	file := servedFile(t, "state.toml", "live-state-run.ts", "live-state-view.ts")
	for _, size := range []string{"390,844", "820,1000", "1440,1000"} {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browseAlone(t, size, "file://"+file)
		})
	}
}

// A history the page read only the newest records of says how many older
// changes it does not show, in place of the default, shows unknown up to
// each entry's first set it read and the exact values from there, and its
// step line skips what it does not know; a change that comes while it is
// open reads only the newer records; an entry the view counts no change of
// has a whole history; and the page keeps only the newest records as the
// run goes on, as testdata/checks/live-state-history.ts checks, in
// jsdom, on a run of state.toml with more state records than the page
// reads.
func TestLiveStateViewTruncatedHistory(t *testing.T) {
	liveComponent(t, liveFile(t, "state.toml", "live-state-history.ts"), "")
}

// A looprail that declares no state, and runs none that does, has no State
// link, and an address that names the State view opens the Line, as
// testdata/checks/live-state-view.ts checks, in jsdom.
func TestLiveStateViewOfALooprailWithNone(t *testing.T) {
	liveComponent(t, servedFile(t, "ship.toml", "live-state-view.ts"), "")
}

// The page carries the State view's script and styles, and its selector
// has no State entry before the run's design says the run keeps state,
// when the server draws the selector with one.
func TestLivePageCarriesTheStateView(t *testing.T) {
	for name, want := range map[string]string{"live-state-view.js": builtScript(t, "live-state-view.js"), ".stview": ".stview"} {
		if !strings.Contains(pageAssets().LiveJS+pageAssets().LiveCSS, want) {
			t.Errorf("the live assets have no %s", name)
		}
	}
	if page := livePage(t); strings.Contains(body(page), `data-to="state"`) {
		t.Error("the live page draws a State link before the design came")
	}
	views, err := ViewSelector(Selector{Simple: "simple", Expert: "expert", View: overviewID, Label: runViews, State: true, Changes: 2, Here: "simple"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(views), `<a href="expert#overview~state" data-to="state"`) {
		t.Errorf("the selector of a run that keeps state has no State entry: %s", views)
	}
}
