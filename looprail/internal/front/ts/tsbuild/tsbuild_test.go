package tsbuild

import (
	"errors"
	"os"
	"os/exec"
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

// A page that references the shared project and holds none of its scripts
// carries its one build; one with no reference, or with a copy of a shared
// script in its outDir, does not.
func TestAPageReadsTheOneBuildOfTheSharedProject(t *testing.T) {
	dir := page(t)
	ts := filepath.Dir(dir)
	shared := filepath.Join(ts, "common")
	write := func(p, src string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(shared, "tsconfig.json"), `{"compilerOptions": {"composite": true, "rootDir": "..", "outDir": "../../shared/gen"}, "include": ["**/*.ts"], "exclude": ["**/*.test.ts"]}`)
	config := `{"compilerOptions": {"rootDir": "..", "outDir": "../../out/gen"}, "include": ["**/*.ts", "../common/**/*.ts"], "exclude": ["**/*.test.ts", "../common/**/*.test.ts"]%s}`
	write(filepath.Join(dir, "tsconfig.json"), strings.Replace(config, "%s", "", 1))
	if err := ReadsTheBuildOf(dir, shared); err == nil || !strings.Contains(err.Error(), "references no") {
		t.Errorf("no reference: %v", err)
	}
	write(filepath.Join(dir, "tsconfig.json"), strings.Replace(config, "%s", `, "references": [{"path": "../common"}]`, 1))
	if err := ReadsTheBuildOf(dir, shared); err != nil {
		t.Errorf("a reference and no copy: %v", err)
	}
	c, err := Read(dir)
	if err != nil {
		t.Fatal(err)
	}
	emits, err := c.Emits()
	if err != nil {
		t.Fatal(err)
	}
	if emits[filepath.Join(c.Out(), "common", "c")] || !emits[filepath.Join(c.Out(), "page", "a")] || !emits[filepath.Join(c.Out(), "page", "sub", "b")] {
		t.Errorf("the page emits %v: its own scripts, and none of the shared project's", emits)
	}
	write(filepath.Join(c.Out(), "common", "c.js"), "c")
	if err := ReadsTheBuildOf(dir, shared); err == nil || !strings.Contains(err.Error(), "compiles") {
		t.Errorf("a copy of a shared script: %v", err)
	}
	if _, err := Stamp(dir); err != nil {
		t.Fatal(err)
	}
	files, err := c.Sources()
	if err != nil {
		t.Fatal(err)
	}
	if last := files[len(files)-1]; last != filepath.Join(shared, "tsconfig.json") {
		t.Errorf("the sources end with %s, want the shared project's tsconfig.json, whose options make what the page reads", last)
	}
}

// Build compiles a page and the shared project it references once, and
// again only for what changed, by the sources' bytes: fresh, it compiles
// both; unchanged, neither; a shared source changed at once, in the same
// second as the build, both; a page's own source, the page alone; a
// deleted source leaves no script once pruned; a type error fails and
// writes nothing; a script gone builds it again. A stand-in compiles, so
// the test starts no tsc: it writes each script as its source, where tsc
// would, and fails on a source marked @type-error. go generate's own
// builds, which every test that loads a page holds fresh (Passed), are
// tsc's.
func TestBuildCompilesEachProjectOnceAndNeverStale(t *testing.T) {
	root := t.TempDir()
	write := func(name, src string) {
		t.Helper()
		p := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("ts/common/tsconfig.json", `{"compilerOptions": {"composite": true, "rootDir": "..", "outDir": "../../gen/shared"}, "include": ["**/*.ts"]}`)
	write("ts/common/a.ts", "a1")
	write("ts/page/tsconfig.json", `{"compilerOptions": {"rootDir": "..", "outDir": "../../gen/page"}, "include": ["**/*.ts", "../common/**/*.ts"], "references": [{"path": "../common"}]}`)
	write("ts/page/p.ts", "p1")
	var compiled []string
	compile := func(dir string) error {
		c, err := Read(dir)
		if err != nil {
			return err
		}
		compiled = append(compiled, filepath.Base(dir))
		files, err := c.own()
		if err != nil {
			return err
		}
		emits, err := c.Emits()
		if err != nil {
			return err
		}
		scripts := map[string][]byte{}
		for _, f := range files[1:] {
			b, err := os.ReadFile(f)
			if err != nil {
				return err
			}
			if strings.Contains(string(b), "@type-error") {
				return errors.New(f + ": error TS2322")
			}
			rel, err := filepath.Rel(c.Root(), f)
			if err != nil {
				return err
			}
			if stem := filepath.Join(c.Out(), strings.TrimSuffix(rel, ".ts")); emits[stem] {
				scripts[stem] = b
			}
		}
		for stem, b := range scripts {
			if err := os.MkdirAll(filepath.Dir(stem), 0o755); err != nil {
				return err
			}
			if err := os.WriteFile(stem+".js", b, 0o644); err != nil {
				return err
			}
			if err := os.WriteFile(stem+".d.ts", nil, 0o644); err != nil {
				return err
			}
		}
		return nil
	}
	page := filepath.Join(root, "ts", "page")
	built := func(what string, want ...string) {
		t.Helper()
		compiled = nil
		if err := build(compile, page, map[string]bool{}); err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if strings.Join(compiled, " ") != strings.Join(want, " ") {
			t.Errorf("%s compiled %v, want %v", what, compiled, want)
		}
	}
	read := func(name string) string {
		t.Helper()
		b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(name)))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	exists := func(name string) bool {
		_, err := os.Stat(filepath.Join(root, filepath.FromSlash(name)))
		return err == nil
	}

	built("a fresh build", "common", "page")
	if read("gen/shared/common/a.js") != "a1" || read("gen/page/page/p.js") != "p1" || exists("gen/page/common/a.js") {
		t.Error("a fresh build wrote the shared script other than once, in the shared project's outDir")
	}
	built("a build with nothing changed")

	write("ts/common/a.ts", "a2")
	built("a shared source changed at once", "common", "page")
	if read("gen/shared/common/a.js") != "a2" {
		t.Error("the changed shared source was not built")
	}
	write("ts/page/p.ts", "p2")
	built("a page's own source changed", "page")

	write("ts/common/gone.ts", "gone")
	built("an added shared source", "common", "page")
	if err := os.Remove(filepath.Join(root, "ts", "common", "gone.ts")); err != nil {
		t.Fatal(err)
	}
	built("a deleted shared source", "common", "page")
	for _, d := range []string{"page", "common"} {
		c, err := Read(filepath.Join(root, "ts", d))
		if err != nil {
			t.Fatal(err)
		}
		if err := Prune(c); err != nil {
			t.Fatal(err)
		}
	}
	if exists("gen/shared/common/gone.js") || exists("gen/shared/common/gone.d.ts") || !exists("gen/shared/common/a.js") {
		t.Error("pruned, the deleted source's scripts are there, or another's are gone")
	}

	write("ts/page/p.ts", "p3 @type-error")
	if err := build(compile, page, map[string]bool{}); err == nil {
		t.Error("a type error built")
	}
	c, err := Read(page)
	if err != nil {
		t.Fatal(err)
	}
	if err := Built(c); err == nil {
		t.Error("a type error left the page built")
	}
	// tsc writes nothing on a type error, so the page as it was before is
	// built already, by the build its record names.
	write("ts/page/p.ts", "p2")
	built("the page as it was before the type error")
	if read("gen/page/page/p.js") != "p2" {
		t.Error("the type error's build changed the page's script")
	}

	if err := os.Remove(filepath.Join(root, "gen", "page", "page", "p.js")); err != nil {
		t.Fatal(err)
	}
	built("a script gone", "page")

	// A tsc that passes and writes a script short, as tsc -p does with a
	// build info that says its source is compiled, leaves no record.
	if err := os.Remove(filepath.Join(root, "gen", "page", "page", "p.js")); err != nil {
		t.Fatal(err)
	}
	write("ts/page/p.ts", "p4")
	if err := build(func(string) error { return nil }, page, map[string]bool{}); err == nil || Built(c) == nil {
		t.Errorf("a tsc that wrote no script built: %v", err)
	}
	built("the page after the tsc that wrote no script", "page")

	// Fresh and the tests that hold a stamp ask that a build that passed
	// wrote it: a stamp of these sources with no record of the build, as
	// one written by hand or after a failed tsc, is not.
	stamp, err := Stamp(page)
	if err != nil {
		t.Fatal(err)
	}
	if err := Passed(page, stamp); err != nil {
		t.Errorf("a build that passed: %v", err)
	}
	if err := os.Remove(filepath.Join(root, "gen", "page", "page"+BuiltSuffix)); err != nil {
		t.Fatal(err)
	}
	if err := Passed(page, stamp); err == nil || !strings.Contains(err.Error(), `run "go generate ./..."`) {
		t.Errorf("no record of a build: %v", err)
	}
}

// With tsc itself, a partial clean of a composite project's scripts, the
// build info left beside them, builds them again: Build removes the build
// info, with which tsc -p writes only what changed and passes. BuildInfo is
// where tsc keeps it, set or by default.
func TestBuildWithTscRebuildsAPartialClean(t *testing.T) {
	tsc, err := exec.LookPath("tsc")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("tsc not found; nix develop provides it")
		}
		t.Skip("tsc not found; run the test in nix develop")
	}
	root := t.TempDir()
	write := func(name, src string) {
		t.Helper()
		p := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	const opts = `"strict": true, "types": [], "rootDir": "..", "declaration": true`
	write("ts/common/tsconfig.json", `{"compilerOptions": {`+opts+`, "composite": true, "outDir": "../../gen", "tsBuildInfoFile": "../../gen/common.tsbuildinfo"}, "include": ["**/*.ts"]}`)
	write("ts/common/a.ts", "export const a = 1;\n")
	write("ts/common/b.ts", "export const b = 2;\n")
	write("ts/page/tsconfig.json", `{"compilerOptions": {`+opts+`, "incremental": true, "outDir": "../../gen"}, "include": ["**/*.ts"], "references": [{"path": "../common"}]}`)
	write("ts/page/p.ts", "import { a } from \"../common/a.js\";\nexport const p = a;\n")
	page := filepath.Join(root, "ts", "page")
	if err := Build(tsc, page); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{"common", "page"} {
		c, err := Read(filepath.Join(root, "ts", d))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(c.BuildInfo()); err != nil {
			t.Errorf("%s: tsc kept no build info where BuildInfo says: %v", d, err)
		}
	}

	for _, f := range []string{"gen/common/a.js", "gen/common/b.d.ts", "gen/page/p.js"} {
		if err := os.Remove(filepath.Join(root, filepath.FromSlash(f))); err != nil {
			t.Fatal(err)
		}
	}
	if err := Build(tsc, page); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{"common", "page"} {
		c, err := Read(filepath.Join(root, "ts", d))
		if err != nil {
			t.Fatal(err)
		}
		if err := Built(c); err != nil {
			t.Errorf("%s after a partial clean: %v", d, err)
		}
	}
}
