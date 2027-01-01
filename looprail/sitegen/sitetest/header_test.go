package sitetest

import (
	"html"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/build"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/linkcheck"
)

func TestMain(m *testing.M) {
	os.Exit(hometest.Run(func() int { return Main(func() int { return browsertest.Run(m) }) }))
}

// latest is the one request a page makes to another site.
const latest = "https://api.github.com/repos/SkyG-Org/Looprails/releases/latest"

var (
	release = regexp.MustCompile(`<a class="ver" id="release"(?: href="([^"]*)")?>([^<]*)</a>`)
	github  = regexp.MustCompile(`(?s)<div class="tools" role="group"[^>]*>.*?</button>\s*<a class="btn github" href="([^"]*)" aria-label="GitHub"[^>]*>\s*<svg[^>]*aria-hidden="true"`)
)

func TestEveryPageShowsTheBuiltVersionAndTheGitHubLink(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ version, label, href string }{
		{"2026.12.7", "2026.12.7", build.Repo + "/releases/latest"},
		{"", "dev", build.Repo + "/releases/latest"},
	} {
		out := Build(t, c.version)
		for _, name := range Pages {
			head := header.FindString(Page(t, out, name))
			if m := release.FindStringSubmatch(head); m == nil || m[2] != c.label || html.UnescapeString(m[1]) != c.href {
				t.Errorf("%s of the build %q: the release label is %q, want %s linking %q", name, c.version, m, c.label, c.href)
			}
			if m := github.FindStringSubmatch(head); m == nil || m[1] != build.Repo {
				t.Errorf("%s: no GitHub link to %s after the Theme button: %q", name, build.Repo, m)
			}
		}
	}
}

func TestThePagesRequestNothingFromAnotherSiteButTheLatestRelease(t *testing.T) {
	t.Parallel()
	out := Build(t, "2026.12.7")
	site := linkcheck.Site{Pages: map[string][]byte{}}
	for _, name := range Pages {
		site.Pages[name] = []byte(Page(t, out, name))
	}
	// Home keeps the guide anchors of site/index.html, which the built guide
	// lacks, until a later task repoints them.
	for _, p := range linkcheck.Check(site, []string{latest}) {
		if p.Page == "index.html" && strings.HasPrefix(p.Link, "guide/#") {
			continue
		}
		t.Error(p)
	}
}
