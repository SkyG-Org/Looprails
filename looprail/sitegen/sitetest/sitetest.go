// Package sitetest builds the site from the checkout's site/ for tests, and
// holds the tests of the built site. A page's tests call Build and read the
// page with Page.
package sitetest

import (
	"html/template"
	"os"
	"path/filepath"
	"runtime"
	"sync"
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
// build, in a temp folder of its own, and returns that folder. A test
// binary builds each version once, into the HOME hometest.Run made for it,
// which it removes once the tests end, and copies it for each test: a build
// is the same bytes every time (TestTwoBuildsGiveTheSameBytes, which calls
// BuildFresh), and a test may write into its copy. With no such HOME it
// builds afresh.
func Build(t testing.TB, version string) string {
	t.Helper()
	home := os.Getenv(hometest.Env)
	if home == "" {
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
			err = build1(t, dir, version)
		}
		b.dir, b.err = dir, err
	})
	if b.err != nil {
		t.Fatalf("building the site: %v", b.err)
	}
	out := t.TempDir()
	if err := os.CopyFS(out, os.DirFS(b.dir)); err != nil {
		t.Fatal(err)
	}
	return out
}

// built is one version's build, made once per test binary.
type built struct {
	once sync.Once
	dir  string
	err  error
}

var (
	mu     sync.Mutex
	builds = map[string]*built{}
)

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
