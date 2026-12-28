package render

import (
	"net/url"
	"testing"
)

// Every node of the Line view of the live page carries its node key and
// loop, finds its element back or the nearest one drawn, and opens with the
// right detail, as testdata/checks/live-nodes.ts checks, in jsdom.
func TestLiveNodes(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-nodes.ts"), "")
}

// Opening a node scrolls the Line to it: a row of an earlier run behind a
// fold, and a step three levels inside a looprail item, as
// testdata/checks/live-nodes-reveal.ts checks in Chromium, since where a
// node lies is layout.
func TestLiveNodesReveal(t *testing.T) {
	browserTest(t)
	liveScenario(t, "rows.toml", "live-nodes-reveal.ts", "1440,1000")
}

// The page opened at ?node=<loop path>, as the simple page's "See … on the
// Line" links to it, opens that node's detail once the run's steps came,
// as testdata/checks/live-node-param.ts checks, in jsdom.
func TestLiveOpensTheNodeOfItsAddress(t *testing.T) {
	liveComponent(t, liveFile(t, "rows.toml", "live-node-param.ts"), "?node="+url.QueryEscape("region@1[0]/zones"))
}
