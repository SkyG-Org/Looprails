package browsertest

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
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
