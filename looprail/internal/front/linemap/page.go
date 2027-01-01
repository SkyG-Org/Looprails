package linemap

import (
	"bytes"
	"encoding/json"
	"path"
	"strings"
	"sync"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
	"github.com/SkyG-Org/Looprail/looprail/internal/htmlsafe"
	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

// The page's scripts are not built in a fresh clone: run "go generate ./..."
// in looprail/ (or looprail-dev gen). The page's TypeScript, in
// ../ts/linemap/, compiles against the declarations of ../ts/common/'s one
// build, which render's outDir holds, to the outDir of
// ../ts/linemap/tsconfig.json, which Git does not track. The stamp runs tsc
// for both (tsbuild.Build). Until it is built
// the build fails with "undefined: run_go_generate_in_looprail_first": an
// undefined symbol carries no prose, so its name says the command.
// ts_gen.go declares it, with builtDir, where the scripts are, and
// builtFrom, the hash of their sources, which the page holds them to in a
// test binary (tsbuild.Fresh).
//
//go:generate go run ../ts/stamp ../ts/linemap assets/linemap.css
var _ = run_go_generate_in_looprail_first

// packed is the page's style and its compiled scripts, in builtDir, as one
// pack (builtPack), read on first use. Its template is Go: tmplgen writes
// renderPage, in tmpl_gen.go, from assets/page.html.tmpl. The shared modules
// it compiles into builtDir/common are not in it: the page carries
// render's copy of them (render.SharedScript), compiled from the same
// sources.
var packed = packfs.Open(builtPack)

// shared, scripts and sheets are what the page carries, in order: the
// shared modules of ../ts/common/ it uses, then its own scripts, each by
// its path under builtDir, and its own sheets, after render.Tokens and
// render.BaseStyle.
var (
	shared  = []string{"common/escape.js", "common/markup.js", "common/dom.js", "common/kit.js", "common/theme.js"}
	scripts = []string{
		"linemap/data.js", "linemap/syntax.js", "linemap/source.js", "linemap/address.js", "linemap/nav.js",
		"linemap/layout.js", "linemap/words.js", "linemap/marks.js",
		"linemap/card.js", "linemap/spotlight.js", "linemap/trail.js", "linemap/state-page.js", "linemap/setup-page.js", "linemap/map-wide.js", "linemap/map-narrow.js", "linemap/legend.js", "linemap/map.js",
		"linemap/app.js",
	}
	sheets = []string{"linemap.css"}
)

// asset is the packed file name, or a panic that says to build it.
func asset(name string) string {
	b, err := packed.ReadFile(name)
	if err != nil {
		panic("linemap: " + tsbuild.NotBuilt + " (" + err.Error() + ")")
	}
	return string(b)
}

// shell is what every page carries, joined once. In a test
// binary it first holds the compiled scripts to their sources, and the
// pack to the files it packs, so no test draws a stale page.
type shell struct {
	css htmlsafe.CSS
	js  htmlsafe.JS
}

var loadShell = sync.OnceValue(func() *shell {
	if err := tsbuild.Fresh(builtSources, builtFrom); err != nil {
		panic("linemap: " + err.Error())
	}
	if err := packfs.Fresh(builtPackage, builtPack, tsbuild.Packs, tsbuild.Written(builtDir, builtPacked)...); err != nil {
		panic("linemap: " + err.Error())
	}
	css := []string{string(render.Tokens()), render.BaseStyle()}
	for _, name := range sheets {
		css = append(css, asset("assets/"+name))
	}
	var js []string
	for _, name := range shared {
		js = append(js, render.SharedScript(name))
	}
	for _, name := range scripts {
		js = append(js, asset(path.Join(builtDir, name)))
	}
	return &shell{
		css: htmlsafe.CSS(strings.Join(css, "\n")),
		js:  htmlsafe.JS(strings.Join(js, "\n")),
	}
})

// pageData is what the template draws: the shell, and the definition
// document as JSON whose <, > and & are escaped, so nothing in it can end
// its block.
type pageData struct {
	Title     string
	Favicon   htmlsafe.URL
	ThemeHead htmlsafe.JS
	CSS       htmlsafe.CSS
	Sprite    htmlsafe.HTML
	Document  htmlsafe.JS
	JS        htmlsafe.JS
}

// draw writes the page of d, titled title until its script names the
// looprail shown.
func draw(title string, d *Definition) ([]byte, error) {
	data, err := dataOf(title, d)
	if err != nil {
		return nil, err
	}
	var b bytes.Buffer
	err = renderPage(&b, data)
	return b.Bytes(), err
}

// dataOf is what the page of d draws.
func dataOf(title string, d *Definition) (pageData, error) {
	doc, err := json.Marshal(d)
	if err != nil {
		return pageData{}, err
	}
	s := loadShell()
	return pageData{
		Title:     title,
		Favicon:   htmlsafe.URL(render.Favicon),
		ThemeHead: render.ThemeHead(),
		CSS:       s.css,
		Sprite:    render.Sprite(),
		Document:  htmlsafe.JS(doc),
		JS:        s.js,
	}, nil
}
