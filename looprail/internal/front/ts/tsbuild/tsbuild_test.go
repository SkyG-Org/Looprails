package tsbuild

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

func page(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for name, src := range map[string]string{
		"page/tsconfig.json": `{"compilerOptions": {"rootDir": "..", "outDir": "../../out/gen"}, "include": ["**/*.ts", "../common/**/*.ts"], "exclude": ["**/*.test.ts", "../common/**/*.test.ts"]}`,
		"page/a.ts":          "a",
		"page/a.test.ts":     "ta",
		"page/sub/b.ts":      "b",
		"common/c.ts":        "c",
		"common/c.test.ts":   "tc",
		"other/d.ts":         "d",
	} {
		p := filepath.Join(root, "ts", filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return filepath.Join(root, "ts", "page")
}

// A test binary of any package of the module finds a page's sources from
// where it was compiled, even run in a folder outside the checkout, so it
// fails on scripts older than them.
func TestATestOfAnyPackageFailsOnStaleScripts(t *testing.T) {
	here, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	module, err := packfs.ModuleRoot(here)
	if err != nil {
		t.Fatal(err)
	}
	built, err := Stamp(filepath.Join(module, "internal", "front", "ts", "expert"))
	if err != nil {
		t.Fatal(err)
	}
	// A test binary that runs itself as the command runs in a temporary
	// folder, outside the checkout.
	t.Chdir(t.TempDir())
	if err := Fresh("internal/front/ts/expert", built); err != nil {
		t.Errorf("fresh scripts are stale: %v", err)
	}
	err = Fresh("internal/front/ts/expert", "an older hash")
	if err == nil || !strings.Contains(err.Error(), `run "go generate ./..." in looprail/`) || !strings.Contains(err.Error(), "internal/front/ts/expert") {
		t.Errorf("stale scripts: %v", err)
	}
}

// The hash covers the tsconfig and what it includes, and nothing else.
func TestTheHashFollowsTheSourcesAPageCompiles(t *testing.T) {
	dir := page(t)
	c, err := Read(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := c.Out(), filepath.Join(filepath.Dir(filepath.Dir(dir)), "out", "gen"); got != want {
		t.Errorf("Out = %s, want %s", got, want)
	}
	before, err := Stamp(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := Stale(dir, before); err != nil {
		t.Errorf("fresh scripts are stale: %v", err)
	}
	for _, name := range []string{"../other/d.ts", "a.test.ts", "../common/c.test.ts"} {
		if err := os.WriteFile(filepath.Join(dir, filepath.FromSlash(name)), []byte("changed"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := Stale(dir, before); err != nil {
			t.Errorf("a file the page does not compile (%s) made it stale: %v", name, err)
		}
	}
	for _, name := range []string{"sub/b.ts", "../common/c.ts", "tsconfig.json"} {
		p := filepath.Join(dir, filepath.FromSlash(name))
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, append(b, ' '), 0o600); err != nil {
			t.Fatal(err)
		}
		err = Stale(dir, before)
		if err == nil || !strings.Contains(err.Error(), `run "go generate ./..." in looprail/`) {
			t.Errorf("a change to %s: %v", name, err)
		}
		if err := os.WriteFile(p, b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// A source deleted, or one added, makes the scripts stale, as a change to
// one does.
func TestADeletedOrAddedSourceMakesTheScriptsStale(t *testing.T) {
	dir := page(t)
	before, err := Stamp(dir)
	if err != nil {
		t.Fatal(err)
	}
	gone := filepath.Join(dir, "sub", "b.ts")
	if err := os.Remove(gone); err != nil {
		t.Fatal(err)
	}
	if err := Stale(dir, before); err == nil || !strings.Contains(err.Error(), "changed since the last build") {
		t.Errorf("a deleted source: %v", err)
	}
	if err := os.WriteFile(gone, []byte("b"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := Stale(dir, before); err != nil {
		t.Errorf("the source back as it was: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "sub", "new.ts"), []byte("n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := Stale(dir, before); err == nil || !strings.Contains(err.Error(), "changed since the last build") {
		t.Errorf("an added source: %v", err)
	}
}

// The stamp names the tsc that compiled the scripts, by its resolved path,
// and another tsc on PATH makes them stale; with none, the sources alone
// are held.
func TestAnotherCompilerMakesTheScriptsStale(t *testing.T) {
	dir := page(t)
	bin := filepath.Join(t.TempDir(), "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	tsc := filepath.Join(bin, "tsc")
	if err := os.WriteFile(tsc, []byte("#!/bin/sh\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	built, err := Stamp(dir)
	if err != nil {
		t.Fatal(err)
	}
	real, err := filepath.EvalSymlinks(tsc)
	if err != nil {
		t.Fatal(err)
	}
	if _, by, _ := strings.Cut(built, " "); by != real {
		t.Fatalf("the stamp %q names %q, want %q", built, by, real)
	}
	if err := Stale(dir, built); err != nil {
		t.Errorf("the same tsc: %v", err)
	}
	other := filepath.Join(t.TempDir(), "bin")
	if err := os.MkdirAll(other, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(other, "tsc"), []byte("#!/bin/sh\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", other)
	if err := Stale(dir, built); err == nil || !strings.Contains(err.Error(), "tsc is now") {
		t.Errorf("another tsc: %v", err)
	}
	t.Setenv("PATH", t.TempDir())
	if err := Stale(dir, built); err != nil {
		t.Errorf("no tsc on PATH: %v", err)
	}
}
