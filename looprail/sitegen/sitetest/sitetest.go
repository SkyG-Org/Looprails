// Package sitetest builds the site from the checkout's site/ for tests, and
// holds the tests of the built site. A page's tests call Build and read the
// page with Page; the package's TestMain runs them under Main, which shares
// each version's build among them.
package sitetest

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html/template"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/build"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/guide"
)

// Pages are the pages a build writes, relative to its output folder.
var Pages = []string{"index.html", "docs/index.html", "cheatsheet/index.html", "guide/index.html"}

// Root is the checkout's top folder.
func Root(t testing.TB) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot find the checkout")
	}
	return filepath.Join(filepath.Dir(file), "..", "..", "..")
}

// Build gives a test the checkout's site built with version, "" for a dev
// build, and returns its folder, which the test only reads. Under Main, a
// test binary builds each version once, into the HOME hometest.Run made
// for it, and every test reads that one build. Its files are read-only,
// so no test, run in parallel or not, can write over a page another
// reads, and its folders stay writable, so whatever removes the HOME
// removes it, even after a binary that was killed. Once the tests end,
// Main checks that each build holds what it was built with, files added
// or removed too, and removes it. A build is the same bytes every time
// (TestTwoBuildsGiveTheSameBytes, which calls BuildFresh for two builds
// of its own). With no Main or no such HOME, as in a test binary of
// another package, it builds afresh into a temp folder of the test.
func Build(t testing.TB, version string) string {
	t.Helper()
	home := os.Getenv(hometest.Env)
	if !owned.Load() || home == "" {
		return BuildFresh(t, version)
	}
	mu.Lock()
	b := builds[version]
	if b == nil {
		b = &built{}
		builds[version] = b
	}
	mu.Unlock()
	b.once.Do(func() {
		dir, err := os.MkdirTemp(home, "site-")
		if err == nil {
			b.dir = dir
			err = build1(t, dir, version)
		}
		if err == nil {
			b.sum, err = freeze(dir)
		}
		b.err = err
	})
	if b.err != nil {
		t.Fatalf("building the site: %v", b.err)
	}
	return b.dir
}

// built is one version's build, made once per test binary, with the
// digest of what it holds.
type built struct {
	once sync.Once
	dir  string
	sum  string
	err  error
}

var (
	mu     sync.Mutex
	builds = map[string]*built{}
	owned  atomic.Bool
)

// Main runs run, the tests of a test binary as TestMain runs them, with
// Build sharing one build of each version, and returns its exit code.
// Once the tests end, it checks that each build still holds what it was
// built with, and removes it: a build changed makes the binary fail.
func Main(run func() int) int {
	owned.Store(true)
	code := run()
	mu.Lock()
	defer mu.Unlock()
	for version, b := range builds {
		if b.dir == "" {
			continue
		}
		if b.err == nil {
			if sum, err := digest(b.dir); err != nil || sum != b.sum {
				fmt.Fprintf(os.Stderr, "sitetest: the shared build %q changed while the tests ran (%v)\n", version, err)
				code = 1
			}
		}
		if err := remove(b.dir); err != nil {
			fmt.Fprintf(os.Stderr, "sitetest: removing the shared build %q: %v\n", version, err)
			code = 1
		}
	}
	clear(builds)
	return code
}

// freeze makes every file of the build in dir read-only, and gives its
// digest. Its folders keep their modes, so removing the build needs no
// change of mode.
func freeze(dir string) (string, error) {
	sum, err := digest(dir)
	if err != nil {
		return "", err
	}
	return sum, filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		return os.Chmod(path, 0o444)
	})
}

// remove removes the build in dir.
func remove(dir string) error {
	return os.RemoveAll(dir)
}

// digest is the SHA-256 of every file under dir, its path, its length
// and its bytes, in the order WalkDir walks them.
func digest(dir string) (string, error) {
	h := sha256.New()
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		fmt.Fprintf(h, "%s\x00%d\x00", filepath.ToSlash(rel), len(b))
		h.Write(b)
		return nil
	})
	return hex.EncodeToString(h.Sum(nil)), err
}

// BuildFresh builds the checkout's site with version into a temp folder of
// the test, and returns that folder.
func BuildFresh(t testing.TB, version string) string {
	t.Helper()
	out := t.TempDir()
	if err := build1(t, out, version); err != nil {
		t.Fatalf("building the site: %v", err)
	}
	return out
}

// build1 builds the checkout's site with version into out.
func build1(t testing.TB, out, version string) error {
	t.Helper()
	root := Root(t)
	return build.Build(build.Options{
		Site:     filepath.Join(root, "site"),
		Out:      out,
		Examples: filepath.Join(root, "docs", "examples"),
		Guide:    func() (template.HTML, error) { return guide.Body(root) },
		Version:  version,
	})
}

// Page is the text of the page at name, as Pages names it, in the build out.
func Page(t testing.TB, out, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(out, filepath.FromSlash(name)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
