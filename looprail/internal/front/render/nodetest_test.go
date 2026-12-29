package render

import (
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// unitTestFiles stats the Node unit-test inputs under ../ts/ so Go's test cache
// tracks every file the node and tsc child processes read, fails if load.js or
// any *.test.js still exists, and returns all *.test.ts files.
func unitTestFiles(t *testing.T) []string {
	t.Helper()
	for _, p := range []string{"../ts/load.ts", "../ts/package.json", "../ts/tsconfig.test.json", "../confirm/testdata/limits.json"} {
		if _, err := os.Stat(p); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat("../ts/load.js"); err == nil {
		t.Fatal("../ts/load.js must be removed; use load.ts")
	}
	var tests []string
	err := filepath.WalkDir(filepath.Join("..", "ts"), func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		if strings.HasSuffix(p, ".test.js") {
			t.Errorf("%s: unit tests under front/ts/ must be TypeScript (*.test.ts)", p)
			return nil
		}
		if strings.HasSuffix(p, ".test.ts") {
			tests = append(tests, p)
			_, err = os.Stat(p)
			return err
		}
		if strings.HasSuffix(p, ".d.ts") || strings.HasSuffix(p, ".cases.json") {
			_, err = os.Stat(p)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(tests) == 0 {
		t.Fatal("no *.test.ts found under ../ts")
	}
	return tests
}

// The page modules that decide with no page under them run under node
// --test, by their compiled scripts: the shared and pure TypeScript
// modules of ../ts/, such as format, markdown, live-notes-model and
// live-trail-names. The tests are every *.test.ts under ../ts/, beside the
// module each tests, and a browser test of the same rules would only be
// slower and flakier.
func TestPageModulesInNode(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	checkDeclarationFreshness(t)
	tests := unitTestFiles(t)
	// The tests of a module that draws run in jsdom, which load.ts takes
	// from LOOPRAIL_PAGE_MODULES, as the component tests do. Without it
	// only those are left out, and the rest still run.
	if os.Getenv("LOOPRAIL_PAGE_MODULES") == "" {
		var drawn []string
		tests, drawn = splitWindowTests(t, tests)
		if len(drawn) > 0 {
			if os.Getenv("CI") != "" {
				t.Errorf("LOOPRAIL_PAGE_MODULES not set, which nix develop sets: %s need jsdom", strings.Join(drawn, ", "))
			} else {
				t.Logf("LOOPRAIL_PAGE_MODULES not set, so these run in nix develop only: %s", strings.Join(drawn, ", "))
			}
		}
		if len(tests) == 0 {
			return
		}
	}
	args := append([]string{"--max-old-space-size=384", "--test", fmt.Sprintf("--test-concurrency=%d", max(1, runtime.GOMAXPROCS(0)))}, tests...)
	if out, err := exec.Command(node, args...).CombinedOutput(); err != nil {
		t.Fatalf("node --test: %v\n%s", err, out)
	}
}

// splitWindowTests parts tests into those that need no window and those
// that load their modules in a jsdom window, with loadWindow of load.ts.
func splitWindowTests(t *testing.T, tests []string) (plain, window []string) {
	t.Helper()
	for _, p := range tests {
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(b), "loadWindow(") {
			window = append(window, p)
		} else {
			plain = append(plain, p)
		}
	}
	return plain, window
}

func TestLiveComponents(t *testing.T) {
	fixtures := map[string]string{}
	fixtures["ship"] = liveFile(t, "ship.toml")
	fixtures["served"] = servedFile(t, "ship.toml")
	fixtures["state"] = liveFile(t, "state.toml", "live-state-run.ts")
	fixtures["waits"] = liveFile(t, "waits.toml")
	fixtures["undesigned"] = undesignedFile(t, "ship.toml")
	// notes is the live page of rows.toml, for the margin notes, and opctl
	// the Expert page run --web serves for ship.toml, for its Ask Operator
	// control.
	fixtures["notes"] = liveFile(t, "rows.toml")
	fixtures["opctl"] = servedFile(t, "ship.toml")
	for name, script := range map[string]string{"keys": "live-keys.ts", "trail": "live-trail.ts", "flat": "live-flat.ts", "link": "live-link.ts"} {
		fixtures[name] = liveFile(t, "rows.toml", script)
	}
	t.Parallel()
	// Every case boots its own window, so the areas run in batches, each
	// a Node process of its own beside the others, the largest dealt out
	// first: browsertest.Split. An area's files stay in one batch, as the
	// size of a file says little of what its cases cost: the four cases of
	// core/live.component.ts take longer than any other area's.
	files, err := filepath.Glob(filepath.Join("..", "ts", "expert", "*", "*.component.ts"))
	if err != nil || len(files) == 0 {
		t.Fatalf("component tests in ../ts/expert: %v, %v", files, err)
	}
	var areas [][]string
	for _, file := range files {
		if n := len(areas); n > 0 && filepath.Dir(areas[n-1][0]) == filepath.Dir(file) {
			areas[n-1] = append(areas[n-1], file)
		} else {
			areas = append(areas, []string{file})
		}
	}
	size := func(area []string) int {
		n := 0
		for _, file := range area {
			info, err := os.Stat(file)
			if err != nil {
				t.Fatal(err)
			}
			n += int(info.Size())
		}
		return n
	}
	browsertest.Split(t, areas, size, func(t *testing.T, batch [][]string) {
		browsertest.ComponentFiles(t, "../ts", slices.Concat(batch...), fixtures)
	})
}

// undesignedFile is liveFile for a run that sends its design only once a
// case sends it, as a run that offers to update its files does: the
// prelude holds the design as window.heldDesign, and sends none.
func undesignedFile(t *testing.T, fixture string) string {
	t.Helper()
	page, err := Live("")
	if err != nil {
		t.Fatal(err)
	}
	return writeLivePage(t, page, fixture, true, nil)
}
