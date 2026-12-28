package render

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// fixedSleep is a timer with a literal delay, as setTimeout(r, 40).
var fixedSleep = regexp.MustCompile(`setTimeout\([^,]+,\s*[0-9]+\s*\)`)

// The live page's scenarios, and its checks in strict TypeScript, wait on
// what a step causes, with until, never with a fixed sleep, which fails on
// a loaded machine and hides a wait that waits for nothing. Only
// testdata/live-prelude.js holds timers with a literal delay: until's poll
// and the requestAnimationFrame stub, which checks/page.ts,
// checks/page-layout.ts and checks/setup.ts hold too, for the static pages,
// which carry no prelude.
func TestLiveScenariosUseNoFixedSleep(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("testdata", "live-*.js"))
	if err != nil {
		t.Fatal(err)
	}
	checks, err := filepath.Glob(filepath.Join(checksDir, "*.ts"))
	if err != nil {
		t.Fatal(err)
	}
	files = append(files, checks...)
	if len(files) < 2 {
		t.Fatalf("found %d live scenarios in testdata", len(files))
	}
	for _, f := range files {
		switch filepath.Base(f) {
		case "live-prelude.js", "page.ts", "page-layout.ts", "setup.ts":
			continue
		}
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, at := range fixedSleep.FindAllIndex(src, -1) {
			line := 1 + strings.Count(string(src[:at[0]]), "\n")
			t.Errorf("%s:%d: %s is a fixed sleep; wait with until on what the step causes", f, line, src[at[0]:at[1]])
		}
	}
}
