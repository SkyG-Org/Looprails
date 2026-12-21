package render

import (
	"strings"
	"testing"
)

// The live page carries live-detail.js and live-detail.css, and the
// static pages do not.
func TestLiveDetailAssets(t *testing.T) {
	page, static := livePage(t), filePage(t)
	for name, want := range map[string]string{"live-detail.js": builtScript(t, "live-detail.js"), "live-detail.css": "What each step does in the run, from live-detail.js"} {
		if !strings.Contains(page, want) {
			t.Errorf("the live page has no %s", name)
		}
		if strings.Contains(static, want) {
			t.Errorf("the static page has %s", name)
		}
	}
}

// What each step does shows on its card, in its own view and under its
// open stop of the Line view.
func TestLiveDetail(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "live-detail.js")
}

// Each item of a for_each step shows with its own state and lines.
func TestLiveDetailItems(t *testing.T) {
	browserTest(t)
	liveScenario(t, "fanout.toml", "live-detail.js")
}
