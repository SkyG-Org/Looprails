package render

import (
	"regexp"
	"strings"
	"testing"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
)

// The live page carries the script and the styles that answer the run,
// and the shell of its modals, and the static page carries none of them.
func TestLiveRequestsAssets(t *testing.T) {
	page, static := livePage(t), filePage(t)
	for name, want := range map[string]string{"live-requests.js": builtScript(t, "live-requests.js"), ".lrq-sheet": ".lrq-sheet {", "live-modal.js": builtScript(t, "live-modal.js"), ".lm-ov": ".lm-ov {"} {
		if !strings.Contains(page, want) {
			t.Errorf("the live page has no %s", name)
		}
		if strings.Contains(static, want) {
			t.Errorf("the static page has %s", name)
		}
	}
}

// The live page's modals of a run's requests lay out as a browser shows
// them: the page behind each is inert, focus goes back to what had it, the
// foot of a tall modal stays in the window, the failure modal keeps Tab
// inside it, and the rows and the modals read in both themes, as
// testdata/checks/requests.ts checks. What each request shows, answers and
// posts is checked in jsdom, by ts/expert/requests/requests.component.ts.
func TestLiveRequests(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "requests.ts")
}

// The review of a new run lays out as a browser shows it: with every
// section open the body scrolls on a phone and the foot stays in the
// window, and Esc gives focus back, as testdata/checks/confirm.ts checks.
// What it shows, checks and posts is checked in jsdom, by
// ts/expert/confirm/confirm.component.ts.
func TestLiveConfirm(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "confirm.ts", "390,844", "1400,1000")
}

// A typed question's modal shows, and a proposal's value opens the value
// viewer above it, a native modal Esc closes alone, as
// testdata/checks/ask.ts checks. What a typed question shows, answers and
// posts is checked in jsdom, by ts/expert/requests/ask.component.ts.
func TestLiveAsk(t *testing.T) {
	browserTest(t)
	liveScenario(t, "ship.toml", "ask.ts")
}

// The checks of testdata/checks/ compile under strict mode with the shared
// testkit, even where no browser runs them.
func TestTheLiveChecksTypeCheck(t *testing.T) {
	t.Parallel()
	if js := checkts.CompileChecks(t, checksDir); js == "" {
		t.Error("testdata/checks/ compiled to nothing")
	}
}

// lrmSheet is the class of the dialog of the offer to update the files,
// in the last compound of a selector, which then styles the dialog itself.
var lrmSheet = regexp.MustCompile(`\.lrm-sheet(?:[^\w\-]|$)`)

// The dialog of the offer to update the files is drawn on the theme's
// card, whose colour differs in the light and the dark mode, so the dialog
// follows the theme: every rule of the live page's sheets that styles the
// dialog itself, in any @media, paints its background, if it paints one,
// with var(--card), so no later or more specific rule draws it in a colour
// of its own. What the offer shows and posts is checked in jsdom, by
// ts/expert/confirm/migrate.component.ts.
func TestTheOfferToUpdateFollowsTheTheme(t *testing.T) {
	painted := 0
	for _, r := range cssRules(pageAssets().LiveCSS) {
		sel := r.selector[strings.LastIndex(r.selector, " / ")+1:]
		if !stylesTheSheet(sel) {
			continue
		}
		for _, d := range r.decls {
			if d[0] != "background" && d[0] != "background-color" {
				continue
			}
			painted++
			if d[1] != "var(--card)" {
				t.Errorf("%s sets %s: %s, not the theme's card", r.selector, d[0], d[1])
			}
		}
	}
	if painted == 0 {
		t.Error("no rule of the live page paints the background of .lrm-sheet")
	}
	root := readThemeBlocks(t)[0]
	if light, dark := root.light["--card"], root.dark["--card"]; light == "" || light == dark {
		t.Errorf("--card is %q in light and %q in dark, so the dialog looks the same in both", light, dark)
	}
}

// stylesTheSheet says whether one of selectors styles the dialog of the
// offer itself: .lrm-sheet in its last compound, with no pseudo-element
// such as ::backdrop.
func stylesTheSheet(selectors string) bool {
	for _, sel := range strings.Split(selectors, ",") {
		parts := strings.Fields(strings.NewReplacer(">", " ", "+", " ", "~", " ").Replace(sel))
		if len(parts) == 0 {
			continue
		}
		last := parts[len(parts)-1]
		if lrmSheet.MatchString(last) && !strings.Contains(last, "::") {
			return true
		}
	}
	return false
}
