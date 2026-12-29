package render

import (
	"github.com/SkyG-Org/Looprail/looprail/internal/htmlsafe"
)

// overviewID is the view of the live page's one looprail, which its
// addresses name, as #overview~line.
const overviewID = "overview"

type doc struct {
	Version string
	// UpdateURL is the newer release the live page links "update
	// available" to.
	UpdateURL string
	// SimpleURL is the Simple page the header's switch links to, when run
	// --web serves the live page beside it, which then draws the Ask
	// Operator control, the inputs and the status bar from the Simple
	// page's changes. The page Live draws has none, and no switch.
	SimpleURL string
	CSS       htmlsafe.CSS
	JS        htmlsafe.JS
	Title     string
	// LiveCSS and LiveJS follow the run and answer what it asks.
	LiveCSS htmlsafe.CSS
	LiveJS  htmlsafe.JS
	// ThemeJS applies a page's saved theme before it paints.
	ThemeJS htmlsafe.JS
}

func pageDoc(title string) *doc {
	return &doc{CSS: htmlsafe.CSS(pageAssets().CSS), JS: htmlsafe.JS(pageAssets().JS), ThemeJS: htmlsafe.JS(pageAssets().ThemeJS), Title: title}
}

// liveTitle is the live page's title until the run's design names its
// looprail.
const liveTitle = "run"

func newLiveDoc() *doc {
	out := pageDoc(liveTitle)
	out.LiveCSS, out.LiveJS = htmlsafe.CSS(pageAssets().LiveCSS), htmlsafe.JS(pageAssets().LiveJS)
	return out
}
