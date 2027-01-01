package sitetest

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"html"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/build"
	nethtml "golang.org/x/net/html"
)

func TestTheBuildWritesTheFourPagesTheSitemapAndNothingElse(t *testing.T) {
	t.Parallel()
	out := Build(t, "")
	var got []string
	err := filepath.WalkDir(out, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(out, path)
		got = append(got, filepath.ToSlash(rel))
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	want := append(slices.Clone(Pages), "sitemap.xml")
	slices.Sort(want)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("the build wrote %q, want %q", got, want)
	}
}

var (
	header = regexp.MustCompile(`(?s)<header class="top">.*?</header>`)
	footer = regexp.MustCompile(`(?s)<footer class="foot">.*?</footer>`)
	pages  = regexp.MustCompile(`(?s)<nav class="pages"[^>]*>.*?</nav>`)
	link   = regexp.MustCompile(`<a [^>]*href="([^"]*)"[^>]*>([^<]*)</a>`)
	brand  = regexp.MustCompile(`(?s)<a class="brand" href="([^"]*)".*?<span class="nm">Looprails</span></a`)
	// resource is what an element other than a link loads: its tag, then
	// its URL.
	resource = regexp.MustCompile(`<([a-z]+)\b[^>]*?\s(?:src|href)\s*=\s*"([^"]*)"`)
)

// The GitHub release Home downloads from, the page that lists every
// release and the contributing guide the docs link: with the repository
// and the latest release's page, which the header links, the only other
// site a page may link, and never load from.
const (
	contributing     = build.Repo + "/blob/main/CONTRIBUTING.md"
	releaseDownloads = build.Repo + "/releases/latest/download/"
	releasesPage     = build.Repo + "/releases"
	releaseLatest    = build.Repo + "/releases/latest"
)

// mayLink reports whether a page may link url on another site.
func mayLink(url string) bool {
	return url == build.Repo || url == releasesPage || url == contributing ||
		url == releaseLatest || strings.HasPrefix(url, releaseDownloads)
}

func TestEveryPageHasTheLayout(t *testing.T) {
	t.Parallel()
	out := Build(t, "2026.12.7")
	labels := []string{"Home", "Docs", "Cheatsheet", "Spec"}
	for i, name := range Pages {
		page := Page(t, out, name)
		root := strings.Repeat("../", strings.Count(name, "/"))
		t.Run(name, func(t *testing.T) {
			if m := brand.FindStringSubmatch(page); m == nil || m[1] != root+"index.html" {
				t.Errorf("no brand Looprails linking Home: %v", m)
			}
			for _, part := range []struct {
				name string
				re   *regexp.Regexp
			}{{"header", header}, {"footer", footer}} {
				nav := link.FindAllStringSubmatch(pages.FindString(part.re.FindString(page)), -1)
				if len(nav) != len(Pages) {
					t.Fatalf("the %s has %d links, want %d", part.name, len(nav), len(Pages))
				}
				for j, l := range nav {
					if l[2] != labels[j] || l[1] != root+Pages[j] {
						t.Errorf("the %s's link %d is %s to %s, want %s to %s", part.name, j, l[2], l[1], labels[j], root+Pages[j])
					}
					if current := strings.Contains(l[0], `aria-current="page"`); current != (i == j) {
						t.Errorf("the %s's link %s: aria-current is %v", part.name, l[2], current)
					}
				}
			}
			for _, want := range []string{
				`id="theme-open"`,
				`aria-haspopup="dialog"`,
				`:root[data-palette="letterpress"] {`,
				`:root[data-vision="tritanopia"] {`,
				"body::before",
				"--rails: light-dark(",
				".tk-s {",
			} {
				if !strings.Contains(page, want) {
					t.Errorf("the page lacks %s", want)
				}
			}
			url := build.Address + strings.TrimSuffix(name, "index.html")
			if !strings.Contains(page, `<meta property="og:url" content="`+url+`" />`) {
				t.Errorf("the page's preview does not link %s", url)
			}
			images := regexp.MustCompile(`<meta property="og:image" content="([^"]*)" />`).FindAllStringSubmatch(page, -1)
			if len(images) != 1 || images[0][1] != build.Address+"og.png" {
				t.Errorf("the preview's pictures are %v, want og.png alone", images)
			}
			if !strings.Contains(page, `<meta name="twitter:image" content="`+build.Address+`og.png" />`) {
				t.Error("X's preview is not og.png")
			}
			description := regexp.MustCompile(`<meta name="description" content="([^"]+)" />`).FindStringSubmatch(page)
			if description == nil || !strings.Contains(page, `<meta property="og:description" content="`+description[1]+`" />`) {
				t.Errorf("the page lacks a description, or its preview shows another: %v", description)
			}
			if !regexp.MustCompile(`(?s)<div class="tools" role="group"[^>]*>\s*<button\s+class="btn theme-open"\s+id="theme-open"`).MatchString(header.FindString(page)) {
				t.Error("the header does not end with the group of buttons that holds the Theme button")
			}
			// What a page loads is the src or href of any element but <a>
			// and the canonical <link>, which names the page's address.
			// A link a person follows loads nothing, so it may go to
			// another site, as linkcheck allows. mayLink limits those
			// links, but on the spec, whose guides link the agents' and
			// tools' own docs.
			for _, m := range resource.FindAllStringSubmatch(page, -1) {
				if !strings.Contains(m[2], "://") && !strings.HasPrefix(m[2], "//") {
					continue
				}
				if m[1] == "link" && m[2] == url && strings.Contains(m[0], `rel="canonical"`) {
					continue
				}
				if m[1] != "a" || (name != "guide/index.html" && !mayLink(m[2])) {
					t.Errorf("the page loads %s from another site", m[2])
				}
			}
		})
	}
}

var (
	shellOrTOML = regexp.MustCompile(`(?s)<code class="language-(toml|sh)"[^>]*>(.*?)</code>`)
	bodyPart    = regexp.MustCompile(`(?s)<body\b.*</body>`)
	tokeniser   = regexp.MustCompile(`function (?:toml|colour)\(|Demo\.colour\(`)
)

// Every page's code is highlighted when the site is built: each TOML and
// shell block holds the highlight's spans, and no script of its body holds
// a tokeniser that would colour it in the browser.
func TestEveryPagesCodeIsHighlightedAtBuildTime(t *testing.T) {
	t.Parallel()
	out := Build(t, testVersion)
	for _, name := range Pages {
		page := Page(t, out, name)
		if !strings.Contains(page, `<span class="tk-`) {
			t.Errorf("%s: no code is highlighted", name)
		}
		for _, m := range shellOrTOML.FindAllStringSubmatch(page, -1) {
			if !strings.Contains(m[2], `<span class="tk-`) {
				t.Errorf("%s: a %s block is not highlighted: %.80s", name, m[1], html.UnescapeString(m[2]))
			}
		}
		for _, m := range inlineScript.FindAllStringSubmatch(bodyPart.FindString(page), -1) {
			if tokeniser.MatchString(m[1]) {
				t.Errorf("%s: a script of its body holds a tokeniser", name)
			}
		}
	}
}

// heads are the title and description each page's head gives, for search
// results and link previews.
var heads = map[string]struct{ title, description string }{
	"index.html": {
		"Looprails — Like skills, but the agent can’t skip steps. This is how you do loops!",
		"Like skills, but the agent can’t skip steps. This is how you do loops! Enforces order, checks, retries, and checkpoints for Claude Code, Codex, Grok, and goose.",
	},
	"docs/index.html":       {"Looprails Docs — Install, quick start, and loop recipes", "Install looprail, run your first looprail and write your own."},
	"cheatsheet/index.html": {"Looprails Cheatsheet — CLI commands and MCP tools", "The commands and MCP tools that run, watch, answer and resume a looprail, on one page."},
	"guide/index.html":      {"Looprails Spec — File format, load rules, CLI, and MCP reference", "The looprail file format, its load rules, the command line, the MCP tools and the protocols."},
}

var structuredData = regexp.MustCompile(`(?s)<script type="application/ld\+json">(.*?)</script>`)

// Every page names its address on looprails.io as its canonical one, so the
// Pages copy and index.html addresses count as it, and gives its title and
// description to search results and previews. Home alone describes the
// project as structured data, its repository the header's GitHub link.
func TestEveryPageNamesItsCanonicalAddressTitleAndDescription(t *testing.T) {
	t.Parallel()
	out := Build(t, "")
	for _, name := range Pages {
		page := Page(t, out, name)
		want := heads[name]
		url := build.Address + strings.TrimSuffix(name, "index.html")
		for _, tag := range []string{
			`<link rel="canonical" href="` + url + `" />`,
			"<title>" + want.title + "</title>",
			`<meta name="description" content="` + want.description + `" />`,
			`<meta property="og:title" content="` + want.title + `" />`,
			`<meta property="og:description" content="` + want.description + `" />`,
			`<meta property="og:image:alt" content="Looprails — Like skills, but the agent can’t skip steps. This is how you do loops!" />`,
		} {
			if n := strings.Count(html.UnescapeString(page), tag); n != 1 {
				t.Errorf("%s holds %s %d times, want once", name, tag, n)
			}
		}
		blocks := structuredData.FindAllStringSubmatch(page, -1)
		if name != "index.html" {
			if len(blocks) != 0 {
				t.Errorf("%s holds structured data", name)
			}
			continue
		}
		if len(blocks) != 1 {
			t.Fatalf("Home holds %d blocks of structured data, want one", len(blocks))
		}
		var app map[string]any
		if err := json.Unmarshal([]byte(blocks[0][1]), &app); err != nil {
			t.Fatalf("Home's structured data is not JSON: %v", err)
		}
		for key, value := range map[string]any{
			"@context":            "https://schema.org",
			"@type":               "SoftwareApplication",
			"name":                "Looprails",
			"url":                 build.Address,
			"applicationCategory": "DeveloperApplication",
			"license":             "https://www.apache.org/licenses/LICENSE-2.0",
			"description":         "Like skills, but the agent can't skip steps. This is how you do loops! Enforces order, checks, retries, and checkpoints for Claude Code, Codex, Grok, and goose.",
			"sameAs":              []any{build.Repo},
		} {
			if got, _ := json.Marshal(app[key]); string(got) != mustJSON(t, value) {
				t.Errorf("Home's structured data gives %s as %s, want %s", key, got, mustJSON(t, value))
			}
		}
	}
	if build.Repo != "https://github.com/SkyG-Org/Looprails" {
		t.Errorf("the repository is %s, not SkyG-Org/Looprails", build.Repo)
	}
}

// sitemap.xml lists the address of every page, as its canonical tag names
// it, and nothing else.
func TestTheSitemapListsEveryPage(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile(filepath.Join(Build(t, ""), "sitemap.xml"))
	if err != nil {
		t.Fatal(err)
	}
	var sitemap struct {
		XMLName xml.Name
		URLs    []struct {
			Loc string `xml:"loc"`
		} `xml:"url"`
	}
	if err := xml.Unmarshal(b, &sitemap); err != nil {
		t.Fatalf("sitemap.xml is not XML: %v", err)
	}
	if sitemap.XMLName.Space != "http://www.sitemaps.org/schemas/sitemap/0.9" || sitemap.XMLName.Local != "urlset" {
		t.Errorf("sitemap.xml is a %v, not a sitemap's urlset", sitemap.XMLName)
	}
	var got, want []string
	for _, u := range sitemap.URLs {
		got = append(got, u.Loc)
	}
	for _, name := range Pages {
		want = append(want, build.Address+strings.TrimSuffix(name, "index.html"))
	}
	if !slices.Equal(got, want) {
		t.Errorf("sitemap.xml lists %q, want %q", got, want)
	}
}

func TestTwoBuildsGiveTheSameBytes(t *testing.T) {
	t.Parallel()
	a, b := BuildFresh(t, "2026.12.7"), BuildFresh(t, "2026.12.7")
	for _, name := range Pages {
		x, err := os.ReadFile(filepath.Join(a, name))
		if err != nil {
			t.Fatal(err)
		}
		y, err := os.ReadFile(filepath.Join(b, name))
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(x, y) {
			t.Errorf("%s differs between two builds", name)
		}
	}
}

// No two elements of a page share an id, as the HTML validator the site's
// workflow runs requires: a heading of a file in site/mds lands on the page
// beside the template's own ids.
func TestNoPageRepeatsAnID(t *testing.T) {
	t.Parallel()
	out := Build(t, "")
	for _, name := range Pages {
		doc, err := nethtml.Parse(strings.NewReader(Page(t, out, name)))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		seen := map[string]bool{}
		for n := range doc.Descendants() {
			if n.Type != nethtml.ElementNode {
				continue
			}
			for _, a := range n.Attr {
				if a.Namespace != "" || a.Key != "id" {
					continue
				}
				if seen[a.Val] {
					t.Errorf("%s has more than one id %q", name, a.Val)
				}
				seen[a.Val] = true
			}
		}
	}
}

// A build Build shares is read-only: no test, in parallel or not, can
// write over a page another reads. A file added or removed is caught by
// Main's digest, as TestTheDigestSeesEveryChange holds.
func TestASharedBuildCannotBeChanged(t *testing.T) {
	t.Parallel()
	if os.Geteuid() == 0 {
		t.Skip("root writes over a read-only file; Main's digest still holds the build")
	}
	out := Build(t, "")
	if err := os.WriteFile(filepath.Join(out, "index.html"), []byte("changed"), 0o644); err == nil {
		t.Error("a test wrote over index.html of the shared build")
	}
	if home := os.Getenv(hometest.Env); home == "" || !strings.HasPrefix(out, home+string(filepath.Separator)) {
		t.Errorf("the shared build %s is not under the binary's HOME %q", out, home)
	}
	if Build(t, "") != out {
		t.Error("a second Build of the version built it again")
	}
}

// The digest Main checks a shared build with changes with any file of it
// written, added or removed, even one written with the same length.
func TestTheDigestSeesEveryChange(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	write := func(name, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(filepath.Join(dir, name)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	sum := func() string {
		t.Helper()
		s, err := digest(dir)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	write("index.html", "home")
	write("docs/index.html", "docs")
	before := sum()
	for _, c := range []struct {
		why    string
		change func()
		undo   func()
	}{
		{"a file written with the same length", func() { write("index.html", "HOME") }, func() { write("index.html", "home") }},
		{"a file added", func() { write("docs/new.html", "") }, func() { os.Remove(filepath.Join(dir, "docs", "new.html")) }},
		{"a file removed", func() { os.Remove(filepath.Join(dir, "docs", "index.html")) }, func() { write("docs/index.html", "docs") }},
	} {
		c.change()
		if sum() == before {
			t.Errorf("the digest did not change with %s", c.why)
		}
		c.undo()
		if sum() != before {
			t.Fatalf("the digest did not come back after %s was undone", c.why)
		}
	}
}
