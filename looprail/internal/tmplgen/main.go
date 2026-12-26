// Command tmplgen turns the binary's templates into Go: go generate runs it,
// from the go:generate line below, once the pages' scripts are built.
//
//	go run ./internal/tmplgen
//
// For each target, it parses the package's templates as text/template or
// html/template parses them, escapes the HTML ones by their context as
// html/template does before it first runs one, and writes the renderers of
// the trees it gets, tmpl_gen.go, which Git ignores, in the package. A
// renderer calls each field, method, function and escaper of the template
// directly, typed by the package's types, which tmplgen type-checks from
// source: so the binary links neither template package nor any template's
// source. The escapers are html/template's own, in internal/htmlsafe.
//
// A template that does not parse, escape or type-check fails generation,
// naming its file, line and column, and so does a construct the renderers
// do not support. A new page or fragment is a template a target lists, and
// a new target is an entry of targets.
//
// tmplgen imports text/template and html/template, which nothing the binary
// links may: TestTheBinaryLinksNoTemplate holds that.
package main

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/SkyG-Org/Looprail/looprail/internal/fsx"
	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

//go:generate go run .

// targets are the packages whose templates become renderers.
var targets = []*target{
	{
		Dir:    "internal/docgen/specdoc",
		Pages:  "pages",
		Delims: [2]string{"{%", "%}"},
		Funcs:  "pageFuncs",
		Writer: "*strings.Builder",
		Table:  "pageBodies",
		Dot:    "*pageData",
	},
	{
		Dir:    "internal/front/linemap",
		HTML:   true,
		Files:  []string{"assets/page.html.tmpl"},
		Writer: "*bytes.Buffer",
		Entries: []entry{
			{Template: "page.html.tmpl", Func: "renderPage", Dot: "pageData"},
		},
	},
	{
		Dir:    "internal/front/render",
		HTML:   true,
		Files:  []string{"assets/page.html.tmpl", "assets/selector.html.tmpl"},
		Writer: "*bytes.Buffer",
		Entries: []entry{
			{Template: "page.html.tmpl", Func: "renderPage", Dot: "*doc"},
			{Template: "selector", Func: "renderSelector", Dot: "Selector"},
		},
	},
	{
		Dir:    "internal/front/web/simple",
		HTML:   true,
		Files:  []string{"assets/page.html.tmpl"},
		Funcs:  "funcs",
		Writer: "*bytes.Buffer",
		Entries: append([]entry{{Template: "page.html.tmpl", Func: "renderPage", Dot: "doc"}},
			partEntries("head", "ident", "state", "slots", "runclock", "inputs", "now", "op", "views", "time", "gen", "genlive", "genrest", "stack", "detail", "details", "end")...),
	},
	fixture,
}

// fixture is the page the generator's tests run, which nothing links.
var fixture = &target{
	Dir:    "internal/tmplgen/fixture",
	HTML:   true,
	Files:  []string{"assets/page.html.tmpl"},
	Funcs:  "funcs",
	Writer: "*bytes.Buffer",
	Entries: []entry{
		{Template: "page.html.tmpl", Func: "renderPage", Dot: "Page"},
		{Template: "row", Func: "renderRow", Dot: "*Item"},
	},
}

// partEntries are the renderers of the parts of the Simple page, which
// simple.Parts lists and its update renders each on its own.
func partEntries(parts ...string) []entry {
	var out []entry
	for _, p := range parts {
		out = append(out, entry{Template: p, Func: "renderPart_" + p, Dot: "doc"})
	}
	return out
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "tmplgen:", err)
		os.Exit(1)
	}
}

func run() error {
	root, err := packfs.ModuleRoot(".")
	if err != nil {
		return err
	}
	files, err := Generate(root)
	if err != nil {
		return err
	}
	for _, t := range targets {
		if err := fsx.ReplaceChanged(filepath.Join(root, t.Dir, output), files[t.Dir], 0o644); err != nil {
			return err
		}
	}
	return nil
}

// Generate writes every target's renderers, by the target's folder.
func Generate(root string) (map[string][]byte, error) {
	var patterns []string
	for _, t := range targets {
		patterns = append(patterns, "./"+t.Dir)
	}
	pkgs, err := list(root, patterns...)
	if err != nil {
		return nil, err
	}
	l, err := load(pkgs)
	if err != nil {
		return nil, err
	}
	out := map[string][]byte{}
	for _, t := range targets {
		src, err := generate(root, l, t)
		if err != nil {
			return nil, err
		}
		out[t.Dir] = src
	}
	return out, nil
}
