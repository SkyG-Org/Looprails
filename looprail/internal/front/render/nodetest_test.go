package render

import (
	"cmp"
	"context"
	"fmt"
	"io/fs"
	"maps"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// unitTestFiles stats the Node unit-test inputs under ../ts/ so Go's test cache
// tracks every file the node and tsc child processes read, fails if load.js or
// any *.test.js still exists, and returns all *.test.ts files.
func unitTestFiles(t *testing.T) []string {
	t.Helper()
	for _, p := range []string{"../ts/load.ts", "../ts/batch.ts", "../ts/package.json", "../ts/tsconfig.test.json", "../confirm/testdata/limits.json"} {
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
//
// They run in two Node processes with no isolation, side by side: the
// pure tests, those that open no window, in one (pureBatch), each load of
// load.ts with a root and globals of its own, and those that open a jsdom
// window in the other, each case in a window of its own. Either fails on
// a failing test, on a test it found and did not run, on a file that ran
// no test and on a global left behind, as UnitBatch.Problems says.
func TestPageModulesInNode(t *testing.T) {
	node := lookNode(t)
	checkDeclarationFreshness(t)
	pure, drawn := splitWindowTests(t, unitTestFiles(t))
	t.Run("pure", func(t *testing.T) {
		t.Parallel()
		b := pureBatch(t, node, pure)
		t.Logf("%d files, %d tests, in one Node process", len(pure), len(b.Ran()))
		if problems := b.Problems(); len(problems) > 0 {
			t.Fatalf("the pure tests:\n%s\n%s", strings.Join(problems, "\n"), b.Output)
		}
	})
	t.Run("window", func(t *testing.T) {
		t.Parallel()
		if len(drawn) == 0 {
			return
		}
		// The tests of a module that draws run in jsdom, which load.ts
		// takes from LOOPRAIL_PAGE_MODULES, as the component tests do.
		if os.Getenv("LOOPRAIL_PAGE_MODULES") == "" {
			if os.Getenv("CI") != "" {
				t.Fatalf("LOOPRAIL_PAGE_MODULES not set, which nix develop sets: %s need jsdom", strings.Join(drawn, ", "))
			}
			t.Skipf("LOOPRAIL_PAGE_MODULES not set, so these run in nix develop only: %s", strings.Join(drawn, ", "))
		}
		ctx, cancel := context.WithTimeout(t.Context(), browsertest.UnitTimeout)
		defer cancel()
		b, err := browsertest.RunWindows(ctx, node, "../ts", drawn)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%d files, %d tests, in one Node process", len(drawn), len(b.Ran()))
		if problems := b.Problems(); len(problems) > 0 {
			t.Fatalf("the tests in jsdom:\n%s\n%s", strings.Join(problems, "\n"), b.Output)
		}
	})
}

// The pure batch finds and runs the same tests, with the same outcomes,
// whatever the order of its files: TestPageModulesInNode's, shuffled by a
// fixed seed, and the files' own order reversed. A test that leans on
// what a file before it left fails here.
func TestThePureTestsHoldInAnyOrder(t *testing.T) {
	node := lookNode(t)
	checkDeclarationFreshness(t)
	pure, _ := splitWindowTests(t, unitTestFiles(t))
	want := pureBatch(t, node, pure).Ran()
	reversed := slices.Clone(pure)
	slices.Reverse(reversed)
	ctx, cancel := context.WithTimeout(t.Context(), browsertest.UnitTimeout)
	defer cancel()
	b, err := browsertest.RunPure(ctx, node, "../ts", reversed)
	if err != nil {
		t.Fatal(err)
	}
	if problems := b.Problems(); len(problems) > 0 {
		t.Fatalf("in the reversed order:\n%s\n%s", strings.Join(problems, "\n"), b.Output)
	}
	if got := b.Ran(); !maps.Equal(got, want) {
		t.Errorf("reversed, the batch ran %d tests, and shuffled %d:\n%s", len(got), len(want), diffRan(want, got))
	}
}

// pureBatch is the batch of the pure tests, files shuffled by a fixed
// seed, run once per test binary, which TestPageModulesInNode and
// TestThePureTestsHoldInAnyOrder share.
func pureBatch(t *testing.T, node string, files []string) *browsertest.UnitBatch {
	t.Helper()
	pureOnce.Do(func() {
		pureFiles = slices.Clone(files)
		shuffled := slices.Clone(files)
		rand.New(rand.NewPCG(1992, 1981)).Shuffle(len(shuffled), func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
		// It outlives the test that starts it, which another shares, so
		// it has a deadline of its own rather than that test's context.
		ctx, cancel := context.WithTimeout(context.Background(), browsertest.UnitTimeout)
		defer cancel()
		pureRun, pureErr = browsertest.RunPure(ctx, node, "../ts", shuffled)
	})
	if pureErr != nil {
		t.Fatal(pureErr)
	}
	if !slices.Equal(pureFiles, files) {
		t.Fatalf("the pure batch ran %v, not %v", pureFiles, files)
	}
	return pureRun
}

var (
	pureOnce  sync.Once
	pureFiles []string
	pureRun   *browsertest.UnitBatch
	pureErr   error
)

// diffRan is each test one of two runs ran and the other did not, or
// ended otherwise.
func diffRan(want, got map[string]string) string {
	var lines []string
	for k, v := range want {
		if got[k] != v {
			lines = append(lines, fmt.Sprintf("%s: %s, then %q", k, v, got[k]))
		}
	}
	for k, v := range got {
		if _, ok := want[k]; !ok {
			lines = append(lines, fmt.Sprintf("%s: not run, then %s", k, v))
		}
	}
	slices.Sort(lines)
	return strings.Join(lines, "\n")
}

// A unit batch fails on each thing that would let a test pass that should
// not, as testdata/pure's files do, in one pure batch: a global a test
// leaves on the process, a script its load names and no page builds, a
// window on the pure path, a file with no test and a failing last case;
// and, in one of its own, a test that never ends, which fails the batch
// once its deadline passes, a short one, so it holds a test's slot for
// little time. Two files that each change their own load and
// find it as built pass in both orders.
func TestTheUnitBatchRejectsWhatItMust(t *testing.T) {
	node := lookNode(t)
	checkDeclarationFreshness(t)
	dir, err := filepath.Abs(filepath.Join("testdata", "pure"))
	if err != nil {
		t.Fatal(err)
	}
	file := func(name string) string {
		p := filepath.Join(dir, name+".test.ts")
		// Go's test cache sees no file the Node child opens.
		if _, err := os.Stat(p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	for _, c := range []struct {
		name  string
		files []string
		want  []string // a substring of a problem each; none for a pass
		says  []string // in the output
		limit time.Duration
	}{
		{"fresh state, poison first", []string{file("poison"), file("fresh")}, nil, nil, 0},
		{"fresh state, poison last", []string{file("fresh"), file("poison")}, nil, nil, 0},
		{
			"each fault",
			[]string{file("leak"), file("missing"), file("window"), file("empty"), file("fresh"), file("last")},
			[]string{"failed: " + file("missing"), "ran no test: " + file("missing"), "failed: " + file("window"), "ran no test: " + file("empty"), "the last case fails"},
			[]string{"added looprailLeft", "common/no-such-script", "a pure test opens no window", "✔ a load sees nothing another load changed"},
			0,
		},
		{"a test that never ends", []string{file("fresh"), file("hang")}, []string{"the batch did not end: context deadline exceeded"}, nil, 500 * time.Millisecond},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			ctx, cancel := context.WithTimeout(t.Context(), cmp.Or(c.limit, browsertest.UnitTimeout))
			defer cancel()
			b, err := browsertest.RunPure(ctx, node, "../ts", c.files)
			if err != nil {
				t.Fatal(err)
			}
			problems := strings.Join(b.Problems(), "\n")
			if len(c.want) == 0 && problems != "" {
				t.Fatalf("want a pass, got:\n%s\n%s", problems, b.Output)
			}
			for _, w := range c.want {
				if !strings.Contains(problems, w) {
					t.Errorf("want a problem with %q, got:\n%s\n%s", w, problems, b.Output)
				}
			}
			for _, w := range c.says {
				if !strings.Contains(string(b.Output), w) {
					t.Errorf("want %q in the output:\n%s", w, b.Output)
				}
			}
		})
	}
}

// lookNode is node on PATH, or the test skipped, failed under CI.
func lookNode(t *testing.T) string {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	return node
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
	// Each area of the page's component tests runs in a Node process of
	// its own, beside the others, as every case boots its own window.
	areas, err := filepath.Glob(filepath.Join("..", "ts", "expert", "*", "*.component.ts"))
	if err != nil || len(areas) == 0 {
		t.Fatalf("component tests in ../ts/expert: %v, %v", areas, err)
	}
	seen := map[string]bool{}
	for _, file := range areas {
		area := filepath.Base(filepath.Dir(file))
		if seen[area] {
			continue
		}
		seen[area] = true
		t.Run(area, func(t *testing.T) {
			t.Parallel()
			browsertest.Components(t, "../ts", "expert/"+area, fixtures)
		})
	}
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
