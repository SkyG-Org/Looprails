package render

import "testing"

// The shell of the live page's modals, looprail.modal, at a phone's
// size and a desktop's: the page behind inert and still, focus in and back,
// Tab kept in, Esc and the scrim closing, one modal at a time, busy, the
// toast, the queue once a modal or another dialog closes, the free
// callback, make with no data-el refused, and the trail's keys, Esc on a
// trace and a new failure standing down while a modal is open, as
// testdata/checks/live-modal.ts checks, in Chromium, since real focus,
// inert and sizes need a page laid out.
func TestLiveModal(t *testing.T) {
	browserTest(t)
	liveScenarioWith(t, "state.toml", "live-state-run.ts", "live-modal.ts")
}
