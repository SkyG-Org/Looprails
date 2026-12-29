package sitetest

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
)

var (
	iconSymbol = regexp.MustCompile(`(?s)<symbol id="(icon-[^"]+)"[^>]*>.*?</symbol>`)
	iconLink   = regexp.MustCompile(`<link\s+rel="icon"\s+href="data:image/svg\+xml;base64,([^"]+)"`)
	headPart   = regexp.MustCompile(`(?s)<head>(.*?)</head>`)

	whitespace = regexp.MustCompile(`\s+`)
	tagGap     = regexp.MustCompile(`>\s+<`)
	selfClose  = regexp.MustCompile(`\s*/>`)
)

// markup is a piece of SVG as written in any of the ways the site's and
// render's formatters write it: the spaces between tags and before a /> left
// out.
func markup(s string) string {
	s = whitespace.ReplaceAllString(strings.TrimSpace(s), " ")
	return selfClose.ReplaceAllString(tagGap.ReplaceAllString(s, "><"), "/>")
}

// renderAsset is the text of render's assets/name, the compiled scripts of
// assets/gen/ included, which go generate writes.
func renderAsset(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(Root(t), "looprail", "internal", "front", "render", "assets", filepath.FromSlash(name)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Every page draws with render's look and scripts, so the site cannot drift
// from the line map looprail render writes: its style starts with render.Tokens
// and render.BaseStyle, its head runs render.ThemeHead before the style,
// its body carries render's escape, markup, dom, kit and theme modules, each
// icon it draws is render's, and its favicon is render's.
func TestEveryPageCarriesRendersLook(t *testing.T) {
	t.Parallel()
	icons := map[string]string{}
	for _, m := range iconSymbol.FindAllStringSubmatch(renderAsset(t, "sprite.svg"), -1) {
		icons[m[1]] = markup(m[0])
	}
	favicon := renderAsset(t, "favicon.svg")
	out := Build(t, "")
	for _, name := range Pages {
		page := Page(t, out, name)
		t.Run(name, func(t *testing.T) {
			head := headPart.FindStringSubmatch(page)
			if head == nil {
				t.Fatal("the page has no head")
			}
			look := strings.Index(head[1], "<style>\n"+string(render.Tokens())+"\n"+render.BaseStyle())
			if look < 0 {
				t.Error("the page's style does not start with render.Tokens and render.BaseStyle")
			}
			if at := strings.Index(head[1], "<script>\n"+string(render.ThemeHead())); at < 0 || at > look {
				t.Error("the page's head does not run render's theme-head script before its style")
			}
			body := page[strings.Index(page, "<body"):]
			for _, s := range []string{"common/escape.js", "common/markup.js", "common/dom.js", "common/kit.js", "common/theme.js"} {
				if !strings.Contains(body, render.SharedScript(s)) {
					t.Errorf("the page does not carry render's %s", s)
				}
			}
			for _, m := range iconSymbol.FindAllStringSubmatch(page, -1) {
				if want, ok := icons[m[1]]; !ok || markup(m[0]) != want {
					t.Errorf("the page's %s is not render's: %s", m[1], markup(m[0]))
				}
			}
			m := iconLink.FindStringSubmatch(page)
			if m == nil {
				t.Fatal("the page has no data: favicon")
			}
			icon, err := base64.StdEncoding.DecodeString(m[1])
			if err != nil {
				t.Fatal(err)
			}
			if string(icon) != favicon {
				t.Error("the page's favicon is not render's assets/favicon.svg")
			}
		})
	}
}

// The mock on Home tags its Trail's records as the run page's Trail does.
func TestHomesTrailTagsAreTheRunPages(t *testing.T) {
	t.Parallel()
	table := regexp.MustCompile(`\bTAGS = \{([^}]*)\}`).FindStringSubmatch(renderAsset(t, "gen/expert/trail/live-trail-model.js"))
	if table == nil {
		t.Fatal("render's compiled live-trail-model.js has no TAGS")
	}
	tags := map[string]bool{"$": true, "tool": true}
	for _, m := range regexp.MustCompile(`\w+: '([^']+)'`).FindAllStringSubmatch(table[1], -1) {
		tags[m[1]] = true
	}
	used := regexp.MustCompile(`rec\('[\w-]+', '([^']+)'`).FindAllStringSubmatch(Page(t, Build(t, ""), "index.html"), -1)
	if len(used) == 0 {
		t.Fatal("Home's mock records nothing")
	}
	for _, m := range used {
		if !tags[m[1]] {
			t.Errorf("Home's mock tags a record %q, which the run page never shows", m[1])
		}
	}
}
