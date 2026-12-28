package render

import (
	"testing"
)

// The live page hands the run's log records on once each and folds them
// into rows, each node's newest, joins, summaries and search pages, with
// nothing drawn, as testdata/checks/live-records.ts checks, in jsdom.
func TestLiveRecords(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-records.ts"), "")
}
