package browsertest

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	checks "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
)

func TestMain(m *testing.M) { os.Exit(Run(m)) }

// testPage writes a page whose script runs check once a timer of wait
// virtual time fires, and marks the body with what it found.
func testPage(t *testing.T, wait time.Duration, check string) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "page.html")
	src := `<!doctype html><html><head><script>
addEventListener("load", () => setTimeout(() => {
  const fail = (function () {` + check + `})();
  if (fail) document.body.dataset.failure = fail; else document.body.dataset.test = "passed";
}, ` + strconv.FormatInt(wait.Milliseconds(), 10) + `));
</script></head><body><p>page</p></body></html>`
	if err := os.WriteFile(file, []byte(src), 0o600); err != nil {
		t.Fatal(err)
	}
	return "file://" + file
}

// A tab has the window height it asks for, its page the width, the media
// it emulates and no other, and runs a page's timers in virtual time: in real
// time, an hour's timer would outlast the test binary's timeout.
func TestBrowseEmulates(t *testing.T) {
	Chromium(t)
	t.Parallel()
	cases := []struct {
		name, size, check string
		opts              []Option
	}{
		{"phone", "390,844", `return outerHeight === 844 && innerWidth === 390 ? "" : "window height " + outerHeight + ", page width " + innerWidth;`, nil},
		{"light", "1440,1000", `return matchMedia("(prefers-color-scheme: dark)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches ? "emulated" : "";`, nil},
		{"dark", "1200,900", `return matchMedia("(prefers-color-scheme: dark)").matches ? "" : "not dark";`, []Option{Dark}},
		{"still", "1200,900", `return matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : "moves";`, []Option{ReducedMotion}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			out := Browse(t, time.Hour+time.Minute, c.size, testPage(t, time.Hour, c.check), c.opts...)
			if !strings.Contains(out, "<p>page</p>") {
				t.Errorf("the page reads %.200s", out)
			}
		})
	}
}

// Tabs of one profile share its storage, and tabs of two profiles do not.
func TestProfilesKeepTheirStorage(t *testing.T) {
	Chromium(t)
	t.Parallel()
	set := testPage(t, 15*time.Second, `localStorage.setItem("k", "v"); return "";`)
	got := testPage(t, 15*time.Second, `return localStorage.getItem("k") === "v" ? "" : "no k";`)
	none := testPage(t, 15*time.Second, `return localStorage.getItem("k") === null ? "" : "k leaked";`)
	p := NewProfile(t)
	p.Browse(t, 20*time.Second, "800,600", set)
	p.Browse(t, 20*time.Second, "800,600", got)
	Browse(t, 20*time.Second, "800,600", none)
}

// Each load of a Tab has its own window size and media, and a load after
// the first finds none of the storage the page before it left.
func TestATabLoadsAsANewTabWould(t *testing.T) {
	Chromium(t)
	t.Parallel()
	tab := NewTab(t)
	tab.Browse(t, 20*time.Second, "1440,1000", testPage(t, 15*time.Second, `
  localStorage.setItem("k", "v");
  sessionStorage.setItem("k", "v");
  if (outerHeight !== 1000 || innerWidth !== 1440) return "window height " + outerHeight + ", page width " + innerWidth;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "" : "not dark";`), Dark)
	tab.Browse(t, 20*time.Second, "390,844", testPage(t, 15*time.Second, `
  if (outerHeight !== 844 || innerWidth !== 390) return "window height " + outerHeight + ", page width " + innerWidth;
  if (matchMedia("(prefers-color-scheme: dark)").matches) return "still dark";
  if (localStorage.getItem("k") !== null || sessionStorage.getItem("k") !== null) return "k leaked";
  return "";`))
}

// A load ends when its page passes, not when its budget is spent: the
// first page's interval stops long before the hour it had. Virtual time
// runs on for the few seconds the pause takes to reach the tab on a busy
// machine, so the bound is ten minutes, not the moment it passed.
func TestALoadEndsWithItsVerdict(t *testing.T) {
	Chromium(t)
	t.Parallel()
	p := NewProfile(t)
	p.Browse(t, time.Hour, "800,600", testPage(t, 0, `
  setInterval(() => localStorage.setItem("at", String(performance.now())), 10);
  return "";`))
	p.Browse(t, 20*time.Second, "800,600", testPage(t, 0, `
  const at = Number(localStorage.getItem("at"));
  return at < 600000 ? "" : "the first page ran on to " + at + "ms";`))
}

// The Shared profile is one profile, whose tabs share its storage.
func TestTheSharedProfileIsOne(t *testing.T) {
	Chromium(t)
	t.Parallel()
	first, second := Shared(t), Shared(t)
	if first != second {
		t.Fatal("two shared profiles")
	}
	first.Browse(t, 20*time.Second, "800,600", testPage(t, 15*time.Second, `localStorage.setItem("shared", "v"); return "";`))
	second.Browse(t, 20*time.Second, "800,600", testPage(t, 15*time.Second, `return localStorage.getItem("shared") === "v" ? "" : "no shared";`))
}

// failing is a test that has failed, whose cleanups run when it says.
type failing struct {
	*testing.T
	cleanups []func()
}

func (f *failing) Failed() bool      { return true }
func (f *failing) Cleanup(fn func()) { f.cleanups = append(f.cleanups, fn) }
func (f *failing) end() {
	for i := len(f.cleanups) - 1; i >= 0; i-- {
		f.cleanups[i]()
	}
}

// A pooled tab that a passing test gives back is the next test's, and its
// load finds none of the storage, the theme, the reduced motion or the size
// the page before it had. One whose history has grown past maxHistory is
// closed, so a later test can still push entries, and so is one a failed
// test gives back, with its context. It runs alone, so no other test
// borrows a tab between the steps.
func TestAPooledTabIsLentAgainAsANewTab(t *testing.T) {
	Chromium(t)
	borrow := func(t *testing.T, size, check string, opts ...Option) *openTab {
		t.Helper()
		tab := Pooled(t)
		tab.Browse(t, 20*time.Second, size, testPage(t, 0, check), opts...)
		return tab.o
	}
	var first, second, third *openTab
	t.Run("leaves", func(t *testing.T) {
		first = borrow(t, "1440,1000", `
  localStorage.setItem("k", "v");
  sessionStorage.setItem("k", "v");
  return matchMedia("(prefers-color-scheme: dark)").matches && matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : "not dark and still";`, Dark, ReducedMotion)
	})
	t.Run("finds nothing", func(t *testing.T) {
		second = borrow(t, "390,844", `
  if (outerHeight !== 844 || innerWidth !== 390) return "window height " + outerHeight + ", page width " + innerWidth;
  if (matchMedia("(prefers-color-scheme: dark)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return "the media leaked";
  if (localStorage.getItem("k") !== null || sessionStorage.getItem("k") !== null) return "k leaked";
  for (let i = 0; i < 60; i++) history.pushState(null, "", "#" + i);
  return "";`)
	})
	if first == nil || second != first {
		t.Fatal("the second test did not get the tab the first gave back")
	}
	t.Run("pushes", func(t *testing.T) {
		third = borrow(t, "800,600", `
  const start = history.length;
  history.pushState(null, "", "#mine");
  return history.length === start + 1 ? "" : "a push made " + (history.length - start) + " entries";`)
	})
	if third == first {
		t.Fatal("a tab with a full history was lent again")
	}
	f := &failing{T: t}
	tab := Pooled(f)
	tab.Browse(t, 20*time.Second, "800,600", testPage(t, 0, `return "";`))
	if tab.o != third {
		t.Fatal("the failing test did not get the idle tab")
	}
	id := tab.p.id
	f.end()
	b := start(t)
	b.contextsMu.Lock()
	kept := b.contexts[id]
	b.contextsMu.Unlock()
	if kept {
		t.Error("a failed test's tab went back with its context")
	}
	if next := borrow(t, "800,600", `return "";`); next == third {
		t.Error("a failed test's tab was lent again")
	}
}

// A page takes several looks in one load: each gives it the viewport, the
// colour scheme and the motion it asks for, and none ends the load, though
// the page waits for each with no timer due: virtual time waits for the
// look's request. The next load in the tab has the size and the media it
// asks for again.
func TestAPageTakesEveryLookInOneLoad(t *testing.T) {
	Chromium(t)
	t.Parallel()
	tab := NewTab(t)
	file := filepath.Join(t.TempDir(), "looks.html")
	src := `<!doctype html><html><head>` + checks.Script(checks.CompileChecks(t, "testdata/looks")) + `</head><body><p>page</p></body></html>`
	if err := os.WriteFile(file, []byte(src), 0o600); err != nil {
		t.Fatal(err)
	}
	tab.Browse(t, time.Second, "1000,800", "file://"+file)
	tab.Browse(t, 20*time.Second, "390,844", testPage(t, 0, `
  if (outerHeight !== 844 || innerWidth !== 390) return "window height " + outerHeight + ", page width " + innerWidth;
  return matchMedia("(prefers-color-scheme: dark)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches ? "a look outlived its load" : "";`))
}
