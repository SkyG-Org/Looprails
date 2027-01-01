package build

import (
	"encoding/xml"
	"html/template"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

func write(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for name, text := range files {
		file := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// github is the header's GitHub link, which the pages' telemetry names.
const github = `<a href="` + Repo + `">GitHub</a>`

// site writes a site folder whose landing body is landing, and returns its
// options.
func site(t *testing.T, landing string, extra map[string]string) Options {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"site/templates/layout.html":           "<style>{{.CSS}}</style>{{.Body}}" + github + "<script>{{.JS}}</script>",
		"site/templates/landing/body.html":     landing,
		"site/templates/docs/body.html":        "docs",
		"site/templates/cheatsheet/body.html":  "cheatsheet",
		"site/templates/guide/body.html":       "{{.Guide}}",
		"site/static/site.css":                 "/* shared */",
		"examples/tidy/tidy.toml":              "name = \"tidy\"\n",
		"site/mds/intro.md":                    "# Intro\n\nSee [the spec](guide/#steps).\n\n```toml\nx = 1\n```\n",
		"site/static/landing/b.css":            "/* b */",
		"site/static/landing/a.css":            "/* a */",
		"site/static/docs/only-on-docs.css":    "/* docs */",
		"site/static/landing/notes.txt":        "not inlined",
		"site/static/landing/nested/inner.css": "/* nested */",
	}
	for k, v := range extra {
		files[k] = v
	}
	write(t, dir, files)
	return Options{
		Site:     filepath.Join(dir, "site"),
		Out:      filepath.Join(dir, "out"),
		Examples: filepath.Join(dir, "examples"),
		Guide:    func() (template.HTML, error) { return `<h2 id="steps">The spec</h2>`, nil },
	}
}

func landing(t *testing.T, o Options) string {
	t.Helper()
	if err := Build(o); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(o.Out, "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// landingStyle and landingScript are what the test site's Home carries:
// render's look, then site.css and Home's sheets in name order, and
// render's shared modules, then the site's scripts and Home's.
func landingStyle() string { return look() + "/* shared */\n/* a */\n/* b */\n" }

func landingScript(t *testing.T) string {
	t.Helper()
	js, err := pageScripts("landing")
	if err != nil {
		t.Fatal(err)
	}
	return js
}

func TestAPageInlinesTheSharedThenItsOwnFilesInNameOrder(t *testing.T) {
	page := landing(t, site(t, "", nil))
	want := "<style>" + landingStyle() + "</style>" + github + "<script>" + landingScript(t) + "</script>"
	if page != want {
		t.Errorf("got %.300q, want %.300q", page, want)
	}
}

// A page carries render's escape, markup, dom, kit and theme first, then the
// site's own scripts, then its page's, each folder's in name order.
func TestAPageCarriesRendersModulesThenTheSitesThenItsOwn(t *testing.T) {
	s, err := loadScripts()
	if err != nil {
		t.Fatal(err)
	}
	if len(s[""]) == 0 || len(s["landing"]) == 0 {
		t.Fatalf("the site compiled no shared or no Home script: %d, %d", len(s[""]), len(s["landing"]))
	}
	js := landingScript(t)
	at := 0
	for _, part := range []string{
		render.SharedScript("common/escape.js"), render.SharedScript("common/markup.js"),
		render.SharedScript("common/dom.js"), render.SharedScript("common/kit.js"), render.SharedScript("common/theme.js"),
		s[""][0], s["landing"][0],
	} {
		i := strings.Index(js[at:], part)
		if i < 0 {
			t.Fatalf("Home does not carry %.80q after what comes before it", part)
		}
		at += i + len(part)
	}
	if docs, _ := pageScripts("docs"); strings.Contains(docs, s["landing"][0]) {
		t.Error("Docs carries Home's script")
	}
	for dir := range s {
		if dir != "" && !slices.ContainsFunc(pages, func(p page) bool { return p.name == dir }) {
			t.Errorf("site/ts/%s holds scripts, and no page is named %s to carry them", dir, dir)
		}
	}
}

func TestTheHelpersRenderMarkdownAndExamplesHighlighted(t *testing.T) {
	page := landing(t, site(t, `{{markdown "intro.md"}}{{example "tidy/tidy.toml"}}{{.Root}}|{{.Version}}`, nil))
	for _, want := range []string{
		`<h1 id="intro">Intro</h1>`,
		`<a href="guide/#steps">the spec</a>`,
		`<code class="language-toml"><span class="tk-k">x</span> = <span class="tk-n">1</span></code>`,
		`<code class="language-toml"><span class="tk-k">name</span> = <span class="tk-s">&#34;tidy&#34;</span></code>`,
		"|dev",
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s:\n%s", want, page)
		}
	}
}

func TestABuildRefuses(t *testing.T) {
	for name, c := range map[string]struct {
		body    string
		extra   map[string]string
		version string
		noGuide bool
	}{
		"a version that is not a release's": {version: "2026.12.07"},
		"a Markdown file outside mds/":      {body: `{{markdown "../templates/layout.html"}}`},
		"an example outside docs/examples/": {body: `{{example "../site/mds/intro.md"}}`},
		"a script under static/":            {extra: map[string]string{"site/static/landing/a.js": "// a"}},
		"a sheet that closes its own style": {extra: map[string]string{"site/static/landing/c.css": "/* </style> */"}},
		"no Guide for the spec page":        {noGuide: true},
	} {
		t.Run(name, func(t *testing.T) {
			o := site(t, c.body, c.extra)
			o.Version = c.version
			if c.noGuide {
				o.Guide = nil
			}
			if err := Build(o); err == nil {
				t.Error("the build passed")
			}
		})
	}
}

func TestHighlightLeavesMarkupAndUnknownBlocksAlone(t *testing.T) {
	in := `<pre><code class="language-toml"><span>x</span></code></pre><pre><code>a = 1</code></pre>`
	if got := Highlight(in); got != in {
		t.Errorf("Highlight changed %s to %s", in, got)
	}
}

// The build checks the pages before it writes any: a dead link or anchor, or
// a load from another site, fails it with the page and the link, and a link
// to a file the package serves beside the pages lands.
func TestTheBuildFailsOnADeadLinkAndWritesNothing(t *testing.T) {
	for name, c := range map[string]struct{ body, want string }{
		"an anchor the spec page lacks": {`<a href="guide/#nowhere">x</a>`, `index.html: guide/#nowhere: guide/index.html has no id "nowhere"`},
		"a page the site lacks":         {`<a href="faq/">x</a>`, "index.html: faq/: lands on faq/index.html"},
		"a load from another site":      {`<img src="https://example.com/a.png">`, "index.html: https://example.com/a.png: the page loads it from another site"},
	} {
		t.Run(name, func(t *testing.T) {
			o := site(t, c.body, nil)
			err := Build(o)
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("the build gave %v, want an error naming %s", err, c.want)
			}
			if _, err := os.Stat(o.Out); !os.IsNotExist(err) {
				t.Errorf("the build wrote %s: %v", o.Out, err)
			}
		})
	}
	o := site(t, `<a href="install.sh">install.sh</a> <a href="guide/">Spec</a> <script>fetch("`+Latest+`")</script>`, nil)
	o.Served = []string{"install.sh"}
	if err := Build(o); err != nil {
		t.Errorf("a link to a served file, or the one allowed fetch, failed the build: %v", err)
	}
}

// sitemap.xml lists one <loc> for each page the build writes, in their
// order, so a page added or removed is added to it or removed from it.
func TestTheSitemapFollowsThePages(t *testing.T) {
	all := pages
	t.Cleanup(func() { pages = all })
	for name, c := range map[string]struct {
		pages []page
		want  []string
	}{
		"every page": {all, []string{Address, Address + "docs/", Address + "cheatsheet/", Address + "guide/"}},
		"a page removed": {
			[]page{all[0], all[1], all[3]},
			[]string{Address, Address + "docs/", Address + "guide/"},
		},
		"a page added": {
			append(slices.Clone(all), page{"faq", "faq/index.html", "FAQ", "FAQ", "Questions."}),
			[]string{Address, Address + "docs/", Address + "cheatsheet/", Address + "guide/", Address + "faq/"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			pages = c.pages
			o := site(t, "", map[string]string{"site/templates/faq/body.html": "faq"})
			if err := Build(o); err != nil {
				t.Fatal(err)
			}
			b, err := os.ReadFile(filepath.Join(o.Out, "sitemap.xml"))
			if err != nil {
				t.Fatal(err)
			}
			var got struct {
				Locs []string `xml:"url>loc"`
			}
			if err := xml.Unmarshal(b, &got); err != nil {
				t.Fatalf("sitemap.xml is not XML: %v\n%s", err, b)
			}
			if !slices.Equal(got.Locs, c.want) {
				t.Errorf("sitemap.xml lists %q, want %q", got.Locs, c.want)
			}
		})
	}
}

// The header's version links the latest release, for a release's build as
// for a dev build: a day's version may have no release of its own.
func TestTheVersionLinksTheLatestRelease(t *testing.T) {
	for _, version := range []string{"", "2026.12.7"} {
		o := site(t, "{{.ReleaseURL}}", nil)
		o.Version = version
		if got, want := landing(t, o), "<style>"+landingStyle()+"</style>"+Repo+"/releases/latest"+github+"<script>"+landingScript(t)+"</script>"; got != want {
			t.Errorf("the build %q gives %.300q, want %.300q", version, got, want)
		}
	}
}

// The site carries render's build of the shared modules, the one there
// is: its tsconfig references the common/ project, which tsbuild.Build builds once
// into render's outDir, and it compiles none of them itself, so it cannot
// carry other code than render's.
func TestTheSiteCarriesTheOneBuildOfTheSharedModules(t *testing.T) {
	if err := tsbuild.ReadsTheBuildOf(filepath.FromSlash("../../../site/ts"), filepath.FromSlash("../../internal/front/ts/common")); err != nil {
		t.Fatal(err)
	}
	for _, name := range sharedScripts {
		if render.SharedScript(name) == "" {
			t.Errorf("render carries no %s", name)
		}
	}
}
