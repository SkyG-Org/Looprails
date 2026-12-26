package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// listed is a package as go list prints it.
type listed struct {
	ImportPath string
	Name       string
	Dir        string
	GoFiles    []string
	ImportMap  map[string]string
	Standard   bool
	Module     *struct{ Path string }
}

// list runs go list on the patterns and their dependencies, with cgo off,
// as the release builds them, so every package is pure Go. Its packages
// come dependencies first.
func list(root string, patterns ...string) ([]*listed, error) {
	args := append([]string{"list", "-e", "-deps", "-json=ImportPath,Name,Dir,GoFiles,ImportMap,Standard,Module"}, patterns...)
	cmd := exec.Command("go", args...)
	cmd.Dir = root
	cmd.Env = append(os.Environ(), "CGO_ENABLED=0")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("go list: %w: %s", err, stderr.String())
	}
	var pkgs []*listed
	dec := json.NewDecoder(bytes.NewReader(out))
	for {
		var p listed
		if err := dec.Decode(&p); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return nil, err
		}
		pkgs = append(pkgs, &p)
	}
	return pkgs, nil
}

// generated says a Go file is one go generate writes, which the loader
// leaves out: the renderers are written from the types of the package
// without them, and a package may not compile until they are.
func generated(name string) bool { return strings.HasSuffix(name, "_gen.go") }

// loaded is the type-checked packages, by import path.
type loaded struct {
	fset *token.FileSet
	pkgs map[string]*types.Package
}

// load type-checks the packages from source, dependencies first, with no
// function bodies: the renderers need only the types and signatures. A
// package of the module that does not compile yet, as before go generate
// has written what it needs, is checked as far as it goes.
func load(pkgs []*listed) (*loaded, error) {
	l := &loaded{fset: token.NewFileSet(), pkgs: map[string]*types.Package{"unsafe": types.Unsafe}}
	sizes := types.SizesFor("gc", "amd64")
	for _, p := range pkgs {
		if p.ImportPath == "unsafe" {
			continue
		}
		var files []*ast.File
		for _, name := range p.GoFiles {
			if !p.Standard && generated(name) {
				continue
			}
			f, err := parser.ParseFile(l.fset, filepath.Join(p.Dir, name), nil, parser.SkipObjectResolution|parser.ParseComments)
			if err != nil && f == nil {
				return nil, err
			}
			files = append(files, f)
		}
		conf := types.Config{
			IgnoreFuncBodies: true,
			Sizes:            sizes,
			Importer:         importer{l, p.ImportMap},
			Error:            func(error) {},
		}
		pkg, _ := conf.Check(p.ImportPath, l.fset, files, nil)
		l.pkgs[p.ImportPath] = pkg
	}
	return l, nil
}

type importer struct {
	l    *loaded
	path map[string]string
}

func (i importer) Import(path string) (*types.Package, error) {
	if p, ok := i.path[path]; ok {
		path = p
	}
	if pkg := i.l.pkgs[path]; pkg != nil {
		return pkg, nil
	}
	return nil, fmt.Errorf("package %s is not loaded", path)
}
