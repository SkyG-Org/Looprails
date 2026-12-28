package sitetest

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"strings"
	"testing"
	"time"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/build"
)

// serveSite serves the build out over HTTP, as the site is, with head put
// first in the head of every page.
func serveSite(t *testing.T, out, head string) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" || strings.HasSuffix(r.URL.Path, "/") {
			name = path.Join(name, "index.html")
		}
		page, err := os.ReadFile(filepath.Join(out, filepath.FromSlash(name)))
		if err != nil || !filepath.IsLocal(filepath.FromSlash(name)) {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte(strings.Replace(string(page), "<head>", "<head>"+head, 1)))
	}))
	t.Cleanup(srv.Close)
	return srv.URL + "/"
}

// testVersion is the version the browser and node tests build the site
// with.
const testVersion = "2026.12.7"

// guarded is what serveSite puts first on every page a browser test
// serves: a policy that blocks every request to another site, the built
// version as window.testBuilt, and testdata/browser's guard.ts and look.ts,
// compiled with the shared testkit.
func guarded(t *testing.T) string {
	t.Helper()
	b, err := json.Marshal(map[string]string{"version": testVersion, "href": build.Repo + "/releases/tag/looprail-" + testVersion})
	if err != nil {
		t.Fatal(err)
	}
	js := checkts.CompileChecks(t, filepath.Join("testdata", "browser"), "guard.ts", "look.ts")
	if strings.Contains(strings.ToLower(js), "</script") {
		t.Fatal("the compiled checks hold </script")
	}
	policy := `<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob: 'unsafe-inline'">`
	return policy + "<script>window.testBuilt = " + string(b) + ";</script><script>" + js + "</script>"
}

// TestThePagesInTheBrowser opens a few pages of a release build in headless
// Chromium, served over HTTP, each at a width, a colour scheme and a motion
// that between them cover each page's layout. testdata/browser/look.ts
// checks only what needs the layout: the colours the scheme gives, the
// rails behind the page, the header's label and rows, the sticky header and
// figure, the page's width, the TOML's contrast, where the Theme dialog
// opens, and that nothing moves under reduced motion; guard.ts, that the
// page throws, rejects and logs nothing and requests nothing from another
// site but GitHub's latest release, which it answers. Everything the
// scripts decide with no layout is TestThePagesInNode's.
func TestThePagesInTheBrowser(t *testing.T) {
	browsertest.Chromium(t)
	t.Parallel()
	base := serveSite(t, Build(t, testVersion), guarded(t))
	for _, c := range []struct {
		name, page, query string
		phone             bool
		opts              []browsertest.Option
	}{
		{"home-1280-light", "index.html", "", false, nil},
		{"home-375-dark", "index.html", "?phone&dark", true, []browsertest.Option{browsertest.Dark}},
		{"home-1280-reduced-motion", "index.html", "?reduced", false, []browsertest.Option{browsertest.ReducedMotion}},
		{"docs-375-reduced-motion", "docs/index.html", "?phone&reduced", true, []browsertest.Option{browsertest.ReducedMotion}},
		{"cheatsheet-375-light", "cheatsheet/index.html", "?phone", true, nil},
		{"guide-1280-dark", "guide/index.html", "?dark", false, []browsertest.Option{browsertest.Dark}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			size, opts := "1280,900", c.opts
			if c.phone {
				size, opts = "375,800", append(opts, browsertest.ExactViewport)
			}
			browsertest.Shared(t).Browse(t, 10*time.Second, size, base+c.page+c.query, opts...)
		})
	}
}
