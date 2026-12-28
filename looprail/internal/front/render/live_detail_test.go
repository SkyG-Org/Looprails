package render

import (
	"os"
	"slices"
	"strings"
	"testing"
)

// The live page carries live-detail.js and detail.css, and the
// static pages do not.
func TestLiveDetailAssets(t *testing.T) {
	page, static := livePage(t), filePage(t)
	for name, want := range map[string]string{"live-detail.js": builtScript(t, "live-detail.js"), "detail.css": "What each step does in the run, from live-detail.js"} {
		if !strings.Contains(page, want) {
			t.Errorf("the live page has no %s", name)
		}
		if strings.Contains(static, want) {
			t.Errorf("the static page has %s", name)
		}
	}
}

// What each step does shows on its card, in its own view and under its
// open stop of the Line view, as testdata/checks/live-detail.ts checks, in
// jsdom at a phone's width and a desktop's.
func TestLiveDetail(t *testing.T) {
	liveComponent(t, liveFile(t, "ship.toml", "live-detail.ts"), "", 390, 1440)
}

// Each item of a for_each step shows with its own state and lines.
func TestLiveDetailItems(t *testing.T) {
	liveComponent(t, liveFile(t, "fanout.toml", "live-detail.ts"), "")
}

// What only a layout shows of a step's details, the newest line of the
// feed in view, the panel staying scrolled over a repaint, the question
// in a row of its own under Answer and the contrast of every text in both
// themes, testdata/checks/live-detail.ts checks in Chromium, at a
// desktop's size, where it also runs what jsdom does.
func TestLiveDetailInTheBrowser(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-detail.ts", "1440,1000")
}

// The question of a step takes a row of its own below its tag and
// Answer, and scrolls, so a long one keeps Answer in sight: detail.css
// gives the question's box, .lv-q, which jsdom finds there.
func TestTheQuestionTakesARowOfItsOwn(t *testing.T) {
	css, err := os.ReadFile("assets/css/detail.css")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string][]string{
		".lv-ask":         {"display: flex", "flex-wrap: wrap"},
		".lv-ask > .lv-q": {"order: 1", "flex: 1 1 100%", "max-height: 16rem", "overflow-y: auto"},
	}
	for _, r := range cssRules(string(css)) {
		for _, d := range r.decls {
			want[r.selector] = slices.DeleteFunc(want[r.selector], func(w string) bool { return w == d[0]+": "+d[1] })
		}
	}
	for sel, decls := range want {
		for _, d := range decls {
			t.Errorf("detail.css has no %s { %s }", sel, d)
		}
	}
}
