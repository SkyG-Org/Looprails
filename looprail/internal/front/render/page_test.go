package render

import (
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

// body is the page after its styles and scripts.
func body(page string) string { return page[strings.Index(page, "<body"):] }

// The page draws no graph: no picture of the steps, no Graph view and
// no switch between views, only the Line, which its scripts draw from the
// run's design.
func TestPageDrawsNoGraph(t *testing.T) {
	page := body(livePage(t))
	for _, gone := range []string{
		`<svg class="flow"`, `<g class="node`, `<main class="stage"`, `class="graph`, `data-graph=`, `class="legend"`,
		`class="side"`, `data-pane="graph"`, `data-pane="right"`, `class="workspace-nav`, `data-mode=`, `id="arrow`,
	} {
		if strings.Contains(page, gone) {
			t.Errorf("the live page still has %s", gone)
		}
	}
	if !strings.Contains(page, `<section class="railhost"`) {
		t.Error("the live page has no line")
	}
	for _, gone := range []string{"door.js", "live-graph.js", "live-graph.css"} {
		if _, err := assetFiles.Open(path.Join("assets", path.Ext(gone)[1:], gone)); err == nil {
			t.Errorf("assets/ still has %s", gone)
		}
	}
	for _, script := range []string{pageAssets().JS, pageAssets().LiveJS} {
		if strings.Contains(script, "looprailGraph") {
			t.Error("a page script still drives the graph")
		}
	}
}

// Every style and script in assets/ is on the live page, in a known
// place: a style in pageStyles or liveStyles, a vendored script in
// vendorScripts, and any other script in pageScripts or among the live
// scripts.
func TestPageCarriesEveryAsset(t *testing.T) {
	live := livePage(t)
	err := fs.WalkDir(assetFiles, "assets", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || p == "assets/page.html.tmpl" {
			return err
		}
		name := path.Base(p)
		if isLive(name) {
			b, err := assetFiles.ReadFile(p)
			if err != nil {
				return err
			}
			if !strings.Contains(live, string(b)) {
				t.Errorf("the live asset %s is not on the live page", p)
			}
			return nil
		}
		switch path.Ext(p) {
		case ".css":
			inPage := slices.Contains(pageStyles, name)
			inLive := slices.Contains(liveStyles, name)
			if !inPage && !inLive {
				t.Errorf("pageStyles and liveStyles leave out %s", p)
			}
			if inLive && !inPage {
				b, err := assetFiles.ReadFile(p)
				if err != nil {
					return err
				}
				if !strings.Contains(live, string(b)) {
					t.Errorf("the live stylesheet %s is not on the live page", p)
				}
			}
		case ".js":
			if path.Dir(p) == "assets/vendor" {
				if !slices.Contains(vendorScripts, name) {
					t.Errorf("vendorScripts leaves out %s", p)
				}
				return nil
			}
			if !slices.Contains(pageScripts, name) && name != "theme-head.js" {
				t.Errorf("pageScripts leaves out %s", p)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(live, pageAssets().CSS) || !strings.Contains(live, pageAssets().JS) || !strings.Contains(live, pageAssets().ThemeJS) {
		t.Error("the page does not carry its styles and scripts as they are")
	}
}

// TestPageScriptsTypeCheck type-checks the Node unit tests, the component
// tests, dom.ts and load.ts via ../ts/tsconfig.test.json against fresh page
// declarations and LOOPRAIL_NODE_TYPES, with the TypeScript compiler nix
// develop provides. TestRepoTracksNoRawJavaScript keeps every script
// TypeScript.
func TestPageScriptsTypeCheck(t *testing.T) {
	tsc := lookTSC(t)
	t.Run("tsconfig.test.json", func(t *testing.T) {
		t.Parallel()
		checkDeclarationFreshness(t)
		unitTestFiles(t)
		typesDir := nodeTypes(t)
		out, err := exec.Command(tsc, "-p", filepath.Join("..", "ts", "tsconfig.test.json"), "--noEmit", "--typeRoots", typesDir).CombinedOutput()
		if err != nil {
			t.Errorf("tsc on tsconfig.test.json: %v\n%s", err, out)
		}
	})
}

// declarations are the files that declare what a test script may call:
// what the Expert page's TypeScript, in ../ts/expert/ and ../ts/common/,
// declares. They are the declarations go generate's tsc wrote beside the
// page's scripts, in builtDir, held to their sources and to the tsc that
// wrote them (checkDeclarationFreshness), and the hand-written ones under
// ../ts/, which tsc reads but never emits: the page is compiled once, by
// go generate, and its declarations read from there.
func declarations(t *testing.T) []string {
	t.Helper()
	checkDeclarationFreshness(t)
	var files []string
	for _, root := range []string{filepath.Join(builtDir, "common"), filepath.Join(builtDir, "expert"), filepath.Join("..", "ts", "common"), filepath.Join("..", "ts", "expert")} {
		err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() && strings.HasSuffix(p, ".d.ts") {
				files = append(files, p)
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(files) == 0 {
		t.Fatal("tsc declared nothing")
	}
	return files
}

// The type check fails a script that calls what the root does not have,
// which a check for syntax alone passes: a namespace it does not hold, and
// what looprail.kit, looprail.live and the views live returns do not.
func TestPageScriptsTypeCheckCatchesAnUnknownCall(t *testing.T) {
	tsc := lookTSC(t)
	decls := declarations(t)
	for _, call := range []string{"looprail.nope();", "looprail.kit.nope();", "looprail.live.nope();", "looprail.live.run().nope;"} {
		bad := filepath.Join(t.TempDir(), "bad.ts")
		if err := os.WriteFile(bad, []byte(call+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		out, err := typeCheck(tsc, append(slices.Clone(decls), bad))
		if err == nil {
			t.Errorf("tsc passed a script that calls %s", call)
			continue
		}
		if !strings.Contains(string(out), "nope") {
			t.Errorf("tsc failed on %s for another reason:\n%s", call, out)
		}
	}
}

func lookTSC(t *testing.T) string {
	t.Helper()
	tsc, err := exec.LookPath("tsc")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("tsc not found; nix develop provides it")
		}
		t.Skip("tsc not found; run the test in nix develop")
	}
	return tsc
}

var builtFromDecl = regexp.MustCompile(`(?m)^const builtFrom = "([^"]+)"$`)

// checkDeclarationFreshness fails unless each page's generated declarations
// under assets/gen/ exist and match the current TypeScript sources, so
// tsconfig.test.json never checks against stale or missing .d.ts files.
func checkDeclarationFreshness(t *testing.T) {
	t.Helper()
	if err := tsbuild.Fresh(builtSources, builtFrom); err != nil {
		t.Fatal(err)
	}
	for _, page := range []struct {
		sources string
		tsGen   string
		declDir string
	}{
		{filepath.Join("..", "ts", "expert"), "", filepath.Join("assets", "gen", "common")},
		{filepath.Join("..", "ts", "expert"), "", filepath.Join("assets", "gen", "expert")},
		{filepath.Join("..", "ts", "linemap"), filepath.Join("..", "linemap", "ts_gen.go"), filepath.Join("..", "linemap", "assets", "gen", "linemap")},
		{filepath.Join("..", "ts", "simple"), filepath.Join("..", "web", "simple", "ts_gen.go"), filepath.Join("..", "web", "simple", "assets", "gen", "simple")},
		{filepath.Join("..", "ts", "mcpapp"), filepath.Join("..", "mcpserver", "ts_gen.go"), filepath.Join("..", "mcpserver", "assets", "gen", "mcpapp")},
	} {
		if page.tsGen != "" {
			b, err := os.ReadFile(page.tsGen)
			if err != nil {
				t.Fatalf("%s: %v", tsbuild.NotBuilt, err)
			}
			m := builtFromDecl.FindSubmatch(b)
			if m == nil {
				t.Fatalf("%s has no builtFrom", page.tsGen)
			}
			if err := tsbuild.Stale(page.sources, string(m[1])); err != nil {
				t.Fatal(err)
			}
			if err := tsbuild.Passed(page.sources, string(m[1])); err != nil {
				t.Fatal(err)
			}
		}
		found := false
		err := filepath.WalkDir(page.declDir, func(p string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() && strings.HasSuffix(p, ".d.ts") {
				found = true
			}
			return err
		})
		if err != nil {
			t.Fatalf("%s: %v", tsbuild.NotBuilt, err)
		}
		if !found {
			t.Fatalf("%s: no .d.ts files in %s", tsbuild.NotBuilt, page.declDir)
		}
	}
}

// nodeTypes is the @types directory holding @types/node, exposed by nix develop
// via LOOPRAIL_NODE_TYPES (from nix/dev/page-tests). An unset path skips
// locally and fails in CI; a set path without node declarations fails in either
// case.
func nodeTypes(t *testing.T) string {
	t.Helper()
	dir := os.Getenv("LOOPRAIL_NODE_TYPES")
	if dir == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("LOOPRAIL_NODE_TYPES not set; nix develop provides it")
		}
		t.Skip("LOOPRAIL_NODE_TYPES not set; run the test in nix develop")
	}
	if _, err := os.Stat(filepath.Join(dir, "node", "index.d.ts")); err != nil {
		t.Fatalf("LOOPRAIL_NODE_TYPES=%s has no node declarations: %v", dir, err)
	}
	return dir
}

// typeCheck runs tsc on files as one strict program of browser scripts, as
// the checks of testdata/checks compile.
func typeCheck(tsc string, files []string) ([]byte, error) {
	args := append([]string{"--strict", "--noEmit", "--noResolve", "--skipLibCheck",
		"--target", "es2020", "--lib", "es2020,dom,dom.iterable", "--types", ""}, files...)
	return exec.Command(tsc, args...).CombinedOutput()
}

func browse(t *testing.T, size, url string, opts ...browsertest.Option) {
	t.Helper()
	browseWithin(t, 20*time.Second, size, url, opts...)
}

func browseIn(t *testing.T, p *browsertest.Profile, size, url string) {
	t.Helper()
	p.Browse(t, 20*time.Second, size, url)
}

// browseSizes loads url at each of sizes, a sub-test each, one after
// another in one tab, which clears the storage between them: a tab per
// size would start a renderer each. It closes the tab when done, so a test
// that runs two scenarios holds one tab slot at a time.
func browseSizes(t *testing.T, url string, sizes ...string) {
	t.Helper()
	tab := browsertest.Pooled(t)
	defer tab.Close()
	for _, size := range sizes {
		t.Run(size, func(t *testing.T) {
			tab.Browse(t, 20*time.Second, size, url)
		})
	}
}

// browseWithin is browse with a virtual time budget of its own, for a page
// whose checks need longer. The deadline grows with the budget. It loads in
// a tab the test borrows from the binary's pool, which clears what the page
// before it stored.
func browseWithin(t *testing.T, budget time.Duration, size, url string, opts ...browsertest.Option) {
	t.Helper()
	browsertest.Pooled(t).Browse(t, budget, size, url, opts...)
}

// browseAlone is browse in a tab and a context of the test's own, for a
// page that goes back in its history: in a borrowed tab it could go back to
// the page of the test before.
func browseAlone(t *testing.T, size, url string) {
	t.Helper()
	browsertest.Browse(t, 20*time.Second, size, url)
}
