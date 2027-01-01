package render

import (
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// The live page links the margin notes and the trail both ways: a note
// line selects its record in the trail, fetching it, and stays marked; on a
// phone it sets the peek bar and leaves the sheet; a note's ⟩ scopes the
// trail; and hovering either side lights the other, through repaints and
// on a second view, as testdata/checks/live-link.ts checks. jsdom checks
// all of it in one boot at a phone's width, and at both widths for a
// replay of link (TestLiveComponents). Chromium checks only that
// the selected row scrolled into sight, which a wide page alone scrolls, so
// it runs at a desktop's width, and at a phone's too only for a replay of
// link, which checks the rest in Chromium.
func TestLiveLink(t *testing.T) {
	browserTest(t)
	sizes := []string{"1440,1000"}
	if browsertest.Replay("link") {
		sizes = append([]string{"390,844"}, sizes...)
	}
	liveScenario(t, "rows.toml", "live-link.ts", sizes...)
}
