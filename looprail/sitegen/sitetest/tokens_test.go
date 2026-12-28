package sitetest

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
)

var (
	keyframesName = regexp.MustCompile(`@keyframes ([\w-]+)`)
	// copied are what only render's sheets set: a style's or a colour
	// vision's block, the Theme dialog's styles and the tokens of the kinds
	// and the states.
	copied = regexp.MustCompile(`\[data-(?:palette|vision)=|dialog\.thm|\.thm-|--(?:st|k|f)-[\w-]+\s*:`)
	// classRule is a rule of a state's or a kind's class.
	classRule = regexp.MustCompile(`(?m)^\s*(\.(?:st|k)-[\w-]+)\s*[,{]`)
)

// The site's sheets copy nothing of render's look, which every page carries
// before them: no style or colour-vision block, no Theme dialog style, no
// state's or kind's class or token, and none of render's keyframes.
func TestTheSiteCopiesNoneOfRendersLook(t *testing.T) {
	t.Parallel()
	var frames []string
	for _, m := range keyframesName.FindAllStringSubmatch(render.BaseStyle()+string(render.Tokens()), -1) {
		if !slices.Contains(frames, m[1]) {
			frames = append(frames, m[1])
		}
	}
	classes := map[string]bool{}
	for _, m := range classRule.FindAllStringSubmatch(strings.ReplaceAll(render.BaseStyle(), "} ", "}\n"), -1) {
		classes[m[1]] = true
	}
	if len(frames) == 0 || len(classes) == 0 {
		t.Fatal("render's sheets hold no keyframes; the test no longer reads them")
	}
	sheets, err := filepath.Glob(filepath.Join(Root(t), "site", "static", "*.css"))
	if err != nil {
		t.Fatal(err)
	}
	pages, err := filepath.Glob(filepath.Join(Root(t), "site", "static", "*", "*.css"))
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range append(sheets, pages...) {
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		name, _ := filepath.Rel(Root(t), file)
		style := cssComment.ReplaceAllString(string(b), "")
		for _, m := range copied.FindAllString(style, -1) {
			t.Errorf("%s copies render's %s", name, strings.TrimSpace(m))
		}
		for _, m := range classRule.FindAllStringSubmatch(style, -1) {
			if classes[m[1]] {
				t.Errorf("%s copies render's %s", name, m[1])
			}
		}
		for _, f := range frames {
			if strings.Contains(style, "@keyframes "+f+" ") {
				t.Errorf("%s copies render's @keyframes %s", name, f)
			}
		}
	}
}

var cssComment = regexp.MustCompile(`(?s)/\*.*?\*/`)

// No script under site/ or looprail/sitegen/ is JavaScript a person wrote:
// the pages' scripts are site/ts/, and the tests' are TypeScript too. Only
// the compiled output go generate writes, which Git ignores, is .js.
func TestTheSiteHoldsNoJavaScript(t *testing.T) {
	t.Parallel()
	built := filepath.Join(Root(t), "looprail", "sitegen", "build", "assets", "gen")
	for _, dir := range []string{filepath.Join(Root(t), "site"), filepath.Join(Root(t), "looprail", "sitegen")} {
		err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() && (p == built || d.Name() == "out") {
				return filepath.SkipDir
			}
			if !d.IsDir() && (strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".mjs")) {
				t.Errorf("%s is JavaScript; write it in TypeScript", p)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
