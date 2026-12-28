// Package build builds the website from the site folder into an output
// folder: index.html (Home), docs/index.html, cheatsheet/index.html and
// guide/index.html, with sitemap.xml, which lists each page's address on the
// site. Each page is self-contained, its CSS and JS inlined, and
// links between pages are relative, so the site works from disk, under / and
// under a sub-path. The build checks the pages with linkcheck before it
// writes any: every link and anchor lands, and no page loads anything from
// another site but Latest.
//
// The site folder holds:
//
//	templates/layout.html          the head with the canonical address, the link previews' tags, Home's structured data and render's theme-head script, which applies the saved look, the header and the footer of every page
//	templates/<page>/body.html     a page's body, run as an html/template inside the layout
//	static/site.css                the site's own look, on every page, after render's tokens and base styles
//	static/<page>/*.css            a page's own styles
//	ts/                            the pages' strict TypeScript, which go generate compiles into this package (below)
//	mds/                           Markdown the bodies render
//
// where <page> is landing, docs, cheatsheet or guide.
//
// # The look
//
// Every page carries render's look first: render.Tokens, the palettes, the
// colour visions, the kind shapes and the Theme dialog's styles the run
// pages draw with, and render.BaseStyle, their resets, status colours and
// keyframes. Then come site.css and the page's own sheets, which hold only
// what the site draws and the run pages do not.
//
// # The scripts
//
// The pages' scripts are site/ts/*.ts, on every page, and
// site/ts/<page>/*.ts, on that page only, each a namespace under
// looprail.site. tsc compiles them, with render's shared modules of
// internal/front/ts/common/, into assets/gen/, which Git does not track: run
// "go generate ./..." in looprail/ (or looprail-dev gen) once in a fresh
// clone and after a change to a .ts file. Every page carries render's own
// copy of common/escape.js, common/markup.js, common/dom.js, common/kit.js and
// common/theme.js (render.SharedScript), then the site's scripts, then its
// page's, each in name order, at the end of its body. render's theme-head
// script (render.ThemeHead) runs in the head. No .js may be under static/:
// a script is TypeScript.
//
// # Adding to a page
//
// A page's body is templates/<page>/body.html. It gets a [Data], so it can
// link to another page as {{.Root}}docs/index.html and show {{.Version}}. The
// spec page's body comes from Go: Options.Guide returns it, guide.Body of the
// checkout in sitegen, and templates/guide/body.html places it with
// {{.Guide}}.
//
// Every .css file in static/<page>/ is inlined on that page only, after
// site.css, in name order. None may hold </style.
//
// {{markdown "name.md"}} renders site/mds/name.md with lrinfo.MD, keeping
// its relative links, such as ../guide/#steps.
// {{example "tidy/tidy.toml"}} shows docs/examples/tidy/tidy.toml as a
// highlighted block, its language from its extension.
//
// Code is highlighted at build time, so no page needs a tokeniser script:
// every <pre><code class="language-x"> of a body whose content is text,
// fenced blocks of Markdown included, gets the .tk-* spans of
// highlight.HTML. A block that already holds markup is left as it is.
package build

import (
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"html/template"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/lrinfo"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/highlight"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/linkcheck"
)

// Options say where the site's sources are, where it goes and its version.
type Options struct {
	// Site is the site folder, which holds templates/, static/ and mds/.
	Site string
	// Out is the folder the pages are written to.
	Out string
	// Examples is the folder {{example}} reads, docs/examples.
	Examples string
	// Guide builds the spec page's body. sitegen passes guide.Body of the
	// checkout the site folder is in.
	Guide func() (template.HTML, error)
	// Version is a release's YYYY.M.D, or "" for a dev build.
	Version string
	// Served are the files served beside the pages that the build does not
	// write, such as install.sh, which the Nix package adds. A link to one
	// lands.
	Served []string
}

// Data is what the layout and every body get.
type Data struct {
	// Page is landing, docs, cheatsheet or guide.
	Page  string
	Title string
	// Description is the page's summary, for search results and link
	// previews.
	Description string
	// URL is the page's address on the site, at Address.
	URL string
	// Image is the link previews' picture, og.png beside the pages.
	Image string
	// Root is the relative path from the page to the site's root: "" on
	// Home, "../" on the others.
	Root string
	// Version is the release's YYYY.M.D, or "dev". The header shows it under
	// the wordmark until the page has fetched the latest release.
	Version string
	Release bool
	// ReleaseURL is the latest release's GitHub page, which the header's
	// version links until the page has fetched the latest release. The
	// built version may be a day's with no release, so it is never a tag's.
	ReleaseURL string
	// Nav is the header's and the footer's links, the current one marked.
	Nav []Link
	// Guide is the spec page's body, from Options.Guide; empty on the others.
	Guide template.HTML
	// ThemeHead is render's script that applies the saved look before the
	// page paints, which the layout runs in the head.
	ThemeHead template.JS
	CSS       template.CSS
	JS        template.JS
	// Body is the page's body, for the layout.
	Body template.HTML
}

// Link is an entry of the nav.
type Link struct {
	Label   string
	Href    string
	Current bool
}

type page struct {
	name, file, title, label, description string
}

var pages = []page{
	{"landing", "index.html", "Looprails — Like skills, but the agent can’t skip steps. This is how you do loops!", "Home",
		"Like skills, but the agent can’t skip steps. This is how you do loops! Enforces order, checks, retries, and checkpoints for Claude Code, Codex, Grok, and goose."},
	{"docs", "docs/index.html", "Looprails Docs — Install, quick start, and loop recipes", "Docs",
		"Install looprail, run your first looprail and write your own."},
	{"cheatsheet", "cheatsheet/index.html", "Looprails Cheatsheet — CLI commands and MCP tools", "Cheatsheet",
		"The commands and MCP tools that run, watch, answer and resume a looprail, on one page."},
	{"guide", "guide/index.html", "Looprails Spec — File format, load rules, CLI, and MCP reference", "Spec",
		"The looprail file format, its load rules, the command line, the MCP tools and the protocols."},
}

// Address is the site's address, where Caddy serves it. Link previews, the
// canonical tags and sitemap.xml need a page's and the picture's full
// address.
const Address = "https://looprails.io/"

// Repo is the repository's GitHub page. A release's page is under it.
const Repo = "https://github.com/SkyG-Org/Looprails"

// Latest is the one request a page makes to another site: the latest
// release, for the header's version label.
const Latest = "https://api.github.com/repos/SkyG-Org/Looprails/releases/latest"

var release = regexp.MustCompile(`^\d{4}\.(?:[1-9]|1[0-2])\.(?:[1-9]|[12]\d|3[01])$`)

// Build writes the four pages and sitemap.xml to o.Out. It writes nothing
// when a page links a page or an anchor the site does not have, or loads
// anything from another site but Latest: its error then lists each such link
// with its page.
func Build(o Options) error {
	if o.Version != "" && !release.MatchString(o.Version) {
		return fmt.Errorf("version %q is not a release's YYYY.M.D", o.Version)
	}
	if o.Guide == nil {
		return errors.New("no Guide builds the spec page's body")
	}
	funcs := template.FuncMap{
		"markdown": func(name string) (template.HTML, error) { return markdown(o.Site, name) },
		"example":  func(name string) (template.HTML, error) { return example(o.Examples, name) },
	}
	layoutFile := filepath.Join(o.Site, "templates", "layout.html")
	layout, err := template.New("layout.html").Funcs(funcs).ParseFiles(layoutFile)
	if err != nil {
		return err
	}
	shared, err := static(filepath.Join(o.Site, "static"))
	if err != nil {
		return err
	}
	site := linkcheck.Site{Pages: map[string][]byte{}, Files: map[string][]byte{}}
	for _, p := range pages {
		out, err := renderPage(o, p, layout, funcs, shared)
		if err != nil {
			return fmt.Errorf("page %s: %w", p.name, err)
		}
		site.Pages[p.file] = out
	}
	for _, f := range o.Served {
		site.Files[f] = nil
	}
	if problems := linkcheck.Check(site, []string{Latest}); len(problems) > 0 {
		lines := make([]string, len(problems))
		for i, p := range problems {
			lines[i] = p.String()
		}
		return fmt.Errorf("a page links what the site does not have, or loads from another site:\n%s", strings.Join(lines, "\n"))
	}
	for _, p := range pages {
		file := filepath.Join(o.Out, filepath.FromSlash(p.file))
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(file, site.Pages[p.file], 0o644); err != nil {
			return err
		}
	}
	return os.WriteFile(filepath.Join(o.Out, "sitemap.xml"), sitemap(pages), 0o644)
}

// sitemap lists the address of each page, in the order of pages.
func sitemap(pages []page) []byte {
	var b strings.Builder
	b.WriteString(xml.Header)
	b.WriteString(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` + "\n")
	for _, p := range pages {
		b.WriteString("  <url><loc>")
		_ = xml.EscapeText(&b, []byte(url(p)))
		b.WriteString("</loc></url>\n")
	}
	b.WriteString("</urlset>\n")
	return []byte(b.String())
}

// url is a page's address on the site, a folder's with its slash.
func url(p page) string {
	return Address + strings.TrimSuffix(p.file, "index.html")
}

func renderPage(o Options, p page, layout *template.Template, funcs template.FuncMap, shared assets) ([]byte, error) {
	own, err := static(filepath.Join(o.Site, "static", p.name))
	if err != nil {
		return nil, err
	}
	js, err := pageScripts(p.name)
	if err != nil {
		return nil, err
	}
	if strings.Contains(strings.ToLower(js), "</script") {
		return nil, errors.New("a compiled script holds </script")
	}
	d := Data{
		Page:        p.name,
		Title:       p.title,
		Description: p.description,
		URL:         url(p),
		Image:       Address + "og.png",
		Version:     o.Version,
		Release:     o.Version != "",
		ReleaseURL:  Repo + "/releases/latest",
		ThemeHead:   template.JS(render.ThemeHead()),
		CSS:         template.CSS(look() + shared.css + own.css),
		JS:          template.JS(js),
	}
	if !d.Release {
		d.Version = "dev"
	}
	d.Root = strings.Repeat("../", strings.Count(p.file, "/"))
	for _, q := range pages {
		d.Nav = append(d.Nav, Link{Label: q.label, Href: d.Root + q.file, Current: q.name == p.name})
	}
	if p.name == "guide" {
		if d.Guide, err = o.Guide(); err != nil {
			return nil, err
		}
	}
	bodyFile := filepath.Join(o.Site, "templates", p.name, "body.html")
	body, err := template.New("body.html").Funcs(funcs).ParseFiles(bodyFile)
	if err != nil {
		return nil, err
	}
	var b bytes.Buffer
	if err := body.Execute(&b, d); err != nil {
		return nil, err
	}
	d.Body = template.HTML(Highlight(b.String()))
	b.Reset()
	if err := layout.Execute(&b, d); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

// look is render's look, which every page carries before its own: the
// palettes, colour visions, kind shapes and Theme dialog of render.Tokens,
// then the resets, status colours and keyframes of render.BaseStyle.
func look() string {
	return string(render.Tokens()) + "\n" + render.BaseStyle() + "\n"
}

// assets are a folder's CSS, each file's joined in name order.
type assets struct{ css string }

func static(dir string) (assets, error) {
	var a assets
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return a, nil
	}
	if err != nil {
		return a, err
	}
	for _, e := range entries {
		ext := filepath.Ext(e.Name())
		if !e.IsDir() && ext == ".js" {
			return a, fmt.Errorf("%s is a script under static/: a page's script is TypeScript, under site/ts/", filepath.Join(dir, e.Name()))
		}
		if e.IsDir() || ext != ".css" {
			continue
		}
		src, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return a, err
		}
		text := strings.TrimRight(string(src), "\n") + "\n"
		lower := strings.ToLower(text)
		if strings.Contains(lower, "</style") {
			return a, fmt.Errorf("%s holds </style", e.Name())
		}
		a.css += text
	}
	return a, nil
}

func read(dir, name string) (string, error) {
	if !filepath.IsLocal(filepath.FromSlash(name)) {
		return "", fmt.Errorf("%q is not a path inside %s", name, dir)
	}
	src, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(name)))
	return string(src), err
}

func markdown(site, name string) (template.HTML, error) {
	src, err := read(filepath.Join(site, "mds"), name)
	if err != nil {
		return "", err
	}
	out, _ := lrinfo.MD{Relative: true}.HTML(src)
	return template.HTML(out), nil
}

func example(examples, name string) (template.HTML, error) {
	src, err := read(examples, name)
	if err != nil {
		return "", err
	}
	lang := highlight.Lang(name)
	code := highlight.HTML(lang, strings.TrimSuffix(src, "\n"))
	return template.HTML(lrinfo.CodeOpen(lang) + code + lrinfo.CodeClose(lang)), nil
}

var codeBlock = regexp.MustCompile(`(<pre\b[^>]*>\s*<code\b[^>]*?\bclass="language-([A-Za-z0-9_+-]+)"[^>]*>)([^<]*)(</code>)`)

// Highlight gives every <pre><code class="language-x"> of page whose content
// is text the .tk-* spans of its language.
func Highlight(page string) string {
	return codeBlock.ReplaceAllStringFunc(page, func(block string) string {
		m := codeBlock.FindStringSubmatch(block)
		return m[1] + highlight.HTML(m[2], html.UnescapeString(m[3])) + m[4]
	})
}
