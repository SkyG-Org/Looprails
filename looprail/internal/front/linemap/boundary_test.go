package linemap

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

const (
	renderPath = "github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	designPath = "github.com/SkyG-Org/Looprail/looprail/internal/front/design"
	eventsPath = "github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

// fromRender is all the page may use of render's package, which draws the
// live pages: its theming, its shared base sheet, and its version.
var fromRender = []string{"Tokens", "BaseStyle", "Sprite", "ThemeHead", "Favicon", "SharedScript", "Version"}

// crossings are what a Go source uses of internal/front/render beyond
// fromRender, and the run's design it imports, each as a problem.
func crossings(name, src string) ([]string, error) {
	f, err := parser.ParseFile(token.NewFileSet(), name, src, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}
	var out []string
	renderAs := ""
	for _, imp := range f.Imports {
		path, _ := strconv.Unquote(imp.Path.Value)
		switch path {
		case renderPath:
			renderAs = "render"
			if imp.Name != nil {
				renderAs = imp.Name.Name
			}
			if renderAs == "." || renderAs == "_" {
				out = append(out, name+": imports render as "+renderAs)
			}
		case designPath, eventsPath:
			out = append(out, name+": imports "+path+", the run's design")
		}
	}
	if renderAs == "" {
		return out, nil
	}
	ast.Inspect(f, func(n ast.Node) bool {
		sel, ok := n.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		if x, ok := sel.X.(*ast.Ident); ok && x.Name == renderAs && !slices.Contains(fromRender, sel.Sel.Name) {
			out = append(out, name+": uses render."+sel.Sel.Name)
		}
		return true
	})
	return out, nil
}

// The package's own code uses of render only its theming and its version,
// and never the run's design as its data.
func TestThePageUsesOnlyTheThemingOfRender(t *testing.T) {
	files, err := filepath.Glob(filepath.Join(pkgDir, "*.go"))
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range files {
		if strings.HasSuffix(path, "_test.go") {
			continue
		}
		found, err := crossings(filepath.Base(path), read(t, path))
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range found {
			t.Error(f)
		}
	}
	// The check finds a use beyond them.
	for _, src := range []string{
		"package p\nimport \"" + renderPath + "\"\nvar _, _ = render.Value, render.Tokens",
		"package p\nimport r \"" + renderPath + "\"\nvar _ = r.Live",
		"package p\nimport \"" + designPath + "\"\nvar _ = design.Of",
	} {
		if found, err := crossings("case.go", src); err != nil || len(found) != 1 {
			t.Errorf("the check finds %v, %v in %q", found, err, src)
		}
	}
}

var (
	cssComment = regexp.MustCompile(`(?s)/\*.*?\*/`)
	cssRule    = regexp.MustCompile(`([^{}]+)\{([^{}]*)\}`)
	spaces     = regexp.MustCompile(`\s+`)
	around     = regexp.MustCompile(`\s*([{}:;,>])\s*`)
)

// squeeze is css with no comment, and white space only where it counts.
func squeeze(css string) string {
	css = cssComment.ReplaceAllString(css, "")
	css = spaces.ReplaceAllString(css, " ")
	return strings.TrimSpace(around.ReplaceAllString(css, "$1"))
}

// rules are the rules of a sheet, each squeezed, as selector{body}.
func rules(css string) []string {
	var out []string
	for _, m := range cssRule.FindAllStringSubmatch(cssComment.ReplaceAllString(css, ""), -1) {
		sel := strings.TrimSpace(m[1])
		if i := strings.LastIndexAny(sel, ";"); i >= 0 {
			sel = sel[i+1:]
		}
		if r := squeeze(sel + "{" + m[2] + "}"); !strings.HasSuffix(r, "{}") {
			out = append(out, r)
		}
	}
	return out
}

// oldPrefix matches a class or id of the old prefix lm-, which render's
// live modal uses (.lm-head, .lm-foot, .lm-scrim); the page's own are
// lmap-.
var oldPrefix = regexp.MustCompile(`[.#]lm-`)

// The page carries render.BaseStyle, the resets, the focus ring and what
// stops moving under reduced motion, after the tokens and before its own
// sheet, which repeats no rule of it, holds no media query of reduced
// motion, and names its classes and ids lmap-, never lm-.
func TestTheSheetLeavesTheBaseToRender(t *testing.T) {
	own := read(t, filepath.Join(pkgDir, "assets", "linemap.css"))
	page := string(filePage(t, filepath.Join(pkgDir, "testdata", "lines", "lines.toml")))
	base, mine := strings.Index(page, render.BaseStyle()), strings.Index(page, own)
	if base < 0 || mine < 0 || base > mine || base < strings.Index(page, string(render.Tokens())) {
		t.Errorf("the page carries the tokens, the base at %d and its sheet at %d, not in that order", base, mine)
	}
	shared := map[string]bool{}
	for _, r := range rules(render.BaseStyle()) {
		shared[r] = true
	}
	for _, r := range rules(own) {
		if shared[r] {
			t.Errorf("linemap.css repeats %s of base.css", r)
		}
	}
	css := cssComment.ReplaceAllString(own, "")
	if strings.Contains(css, "prefers-reduced-motion") {
		t.Error("linemap.css holds its own reduced motion, which base.css holds")
	}
	if m := oldPrefix.FindAllString(css, -1); len(m) > 0 {
		t.Errorf("linemap.css has %d selectors of the prefix lm-", len(m))
	}
	if !oldPrefix.MatchString(".lm-head{}") || oldPrefix.MatchString(".lmap-head{}") {
		t.Error("the check of the prefix is wrong")
	}
}

// oldSheets are the Expert page's sheets of render, which the page writes
// its own styles in place of.
var oldSheets = []string{"page.css", "line.css"}

var styleBlock = regexp.MustCompile(`(?s)<style>(.*?)</style>`)

// The page carries no rule of the Expert page's sheets but those the
// shared tokens hold too, and no script of the Expert page but
// theme-head: no long line of one, other than a line of the shared
// modules.
func TestThePageCarriesNothingOfTheExpertPage(t *testing.T) {
	page := string(filePage(t, filepath.Join(pkgDir, "testdata", "nested", "root.toml")))
	carried := map[string]bool{}
	for _, m := range styleBlock.FindAllStringSubmatch(page, -1) {
		for _, r := range rules(m[1]) {
			carried[r] = true
		}
	}
	tokens := map[string]bool{}
	for _, r := range rules(string(render.Tokens())) {
		tokens[r] = true
	}
	cssDir := filepath.Join(pkgDir, "..", "render", "assets", "css")
	checked := 0
	for _, name := range oldSheets {
		for _, r := range rules(read(t, filepath.Join(cssDir, name))) {
			if tokens[r] {
				continue
			}
			checked++
			if carried[r] {
				t.Errorf("the page carries %s of %s", r, name)
			}
		}
	}
	if checked < 100 {
		t.Fatalf("only %d rules of the old sheets were looked for", checked)
	}

	gen := filepath.Join(pkgDir, "..", "render", "assets", "gen")
	common := map[string]bool{}
	expert := map[string]string{}
	err := filepath.WalkDir(gen, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".js") {
			return err
		}
		rel, _ := filepath.Rel(gen, p)
		for _, line := range strings.Split(read(t, p), "\n") {
			line = strings.TrimSpace(line)
			switch {
			case len(line) < 40:
			case strings.HasPrefix(rel, "common"+string(os.PathSeparator)), filepath.Base(p) == "theme-head.js":
				common[line] = true
			default:
				expert[line] = rel
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(expert) < 1000 {
		t.Fatalf("only %d lines of the Expert page's scripts were found: run go generate", len(expert))
	}
	for line, from := range expert {
		if !common[line] && strings.Contains(page, line) {
			t.Errorf("the page carries %q, of %s", line, from)
		}
	}
}

// The page carries render's build of the shared modules, the one there
// is: its tsconfig references the common/ project, which tsbuild.Build builds once
// into render's outDir, and it compiles none of them itself, so it cannot
// carry other code than render's.
func TestThePageCarriesTheOneBuildOfTheSharedModules(t *testing.T) {
	if err := tsbuild.ReadsTheBuildOf(filepath.FromSlash("../ts/linemap"), filepath.FromSlash("../ts/common")); err != nil {
		t.Fatal(err)
	}
	for _, name := range shared {
		if render.SharedScript(name) == "" {
			t.Errorf("render carries no %s", name)
		}
	}
}

var (
	// topLevel is a name a script declares at its top, which the browser
	// puts on window too.
	topLevel = regexp.MustCompile(`(?m)^(?:var|let|const|function|class)\s+([\w$]+)`)
	// onWindow is a name a script sets on window, globalThis or self.
	onWindow = regexp.MustCompile(`\b(?:window|globalThis|self)\s*(?:\.\s*|\[\s*['"])([\w$]+)\s*['"]?\]?\s*=[^=]`)
)

// The page's own scripts define no global but the root, looprail: each
// puts what it shares in a namespace under it.
func TestThePageDefinesNoGlobalButTheRoot(t *testing.T) {
	for _, name := range scripts {
		js := asset(builtDir + "/" + name)
		roots := topLevel.FindAllStringSubmatch(js, -1)
		if len(roots) == 0 {
			t.Errorf("%s declares no root", name)
		}
		for _, m := range roots {
			if m[1] != "looprail" {
				t.Errorf("%s declares the global %s", name, m[1])
			}
		}
		if m := onWindow.FindString(js); m != "" {
			t.Errorf("%s sets a global: %s", name, m)
		}
	}
	for _, own := range []string{"var mine = 1;", "function mine() {}", "window.mine = {};", "globalThis['mine'] = 1;"} {
		if !topLevel.MatchString(own) && !onWindow.MatchString(own) {
			t.Errorf("the check passes a script that runs %s", own)
		}
	}
}

// The syntax colours, --syn-*, are the line map page's own: tokens.css
// declares them, and no other sheet of render, no file of the
// Simple page and no script of the Expert page, the Simple page or the
// shared modules names one, so the run pages look as they did. The
// files are found by walking those folders.
func TestOnlyThePageUsesTheSyntaxColours(t *testing.T) {
	front := filepath.Dir(pkgDir)
	theme := filepath.Join(front, "render", "assets", "css", "tokens.css")
	walked := 0
	for _, w := range []struct {
		dir string
		ext []string
	}{
		{filepath.Join(front, "render", "assets", "css"), []string{".css"}},
		{filepath.Join(front, "web"), nil},
		{filepath.Join(front, "ts", "expert"), []string{".ts", ".js"}},
		{filepath.Join(front, "ts", "simple"), []string{".ts", ".js"}},
		{filepath.Join(front, "ts", "common"), []string{".ts", ".js"}},
	} {
		err := filepath.WalkDir(w.dir, func(path string, e fs.DirEntry, err error) error {
			if err != nil || e.IsDir() || path == theme || (w.ext != nil && !slices.Contains(w.ext, filepath.Ext(path))) {
				return err
			}
			walked++
			if strings.Contains(read(t, path), "--syn-") {
				t.Errorf("%s names a syntax colour, --syn-*, which only the line map page uses", path)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if walked == 0 {
		t.Fatal("the walk found no file")
	}
	if !strings.Contains(read(t, theme), "--syn-string:") {
		t.Error("tokens.css declares no --syn-string")
	}
}
