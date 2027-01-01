package build

import (
	"io/fs"
	"path"
	"strings"
	"sync"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

// The pages' scripts are not built in a fresh clone: run "go generate ./..."
// in looprail/ (or looprail-dev gen). The site's TypeScript, in site/ts/,
// compiles against the declarations of render's shared modules, their one
// build, to the outDir of site/ts/tsconfig.json, assets/gen/, which Git
// does not track. The stamp runs tsc for both (tsbuild.Build). Until it is
// built the build fails with "undefined: run_go_generate_in_looprail_first".
// ts_gen.go declares it, with builtDir, where the scripts are, and
// builtFrom, the hash of their sources, which the package holds them to in
// a test binary (tsbuild.Fresh).
//
//go:generate go run ../../internal/front/ts/stamp ../../../site/ts
var _ = run_go_generate_in_looprail_first

// packed is the site's compiled scripts, as one pack. The shared modules
// are not in it: the site reads their declarations and compiles none, and
// the pages carry render's build of them (render.SharedScript).
var packed = packfs.Open(builtPack)

// sharedScripts are the shared modules of render every page carries first,
// in order: dom builds elements, kit draws the step kinds and starts the
// scripts waiting on ready, and theme wires the Theme button to its dialog.
var sharedScripts = []string{"common/escape.js", "common/markup.js", "common/dom.js", "common/kit.js", "common/theme.js"}

// siteDir is the folder of builtDir that holds the site's own scripts,
// with the paths they have under site/ts/.
const siteDir = "site/ts"

// scripts are the compiled scripts of the site, by the folder of site/ts/
// they come from, "" for those every page carries, each folder's in name
// order.
type scripts map[string][]string

var loadScripts = sync.OnceValues(func() (scripts, error) {
	if err := tsbuild.Fresh(builtSources, builtFrom); err != nil {
		return nil, err
	}
	out := scripts{}
	root := path.Join(builtDir, siteDir)
	err := fs.WalkDir(packed, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || path.Ext(p) != ".js" {
			return err
		}
		rel := strings.TrimPrefix(p, root+"/")
		b, err := packed.ReadFile(p)
		if err != nil {
			return err
		}
		dir := path.Dir(rel)
		if dir == "." {
			dir = ""
		}
		out[dir] = append(out[dir], string(b))
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
})

// pageScripts is what the page name carries, joined: render's shared
// modules, the site's scripts and the page's own.
func pageScripts(name string) (string, error) {
	s, err := loadScripts()
	if err != nil {
		return "", err
	}
	var js []string
	for _, n := range sharedScripts {
		js = append(js, render.SharedScript(n))
	}
	js = append(js, s[""]...)
	js = append(js, s[name]...)
	return strings.Join(js, "\n"), nil
}
