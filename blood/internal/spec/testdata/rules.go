// Command rules gives the Blood test of internal/spec the rules Go's
// rules.go declares, in its order: one JSON line per rules.New call, with
// the variable it is assigned to, the id of its group, and its id,
// description and format as Go evaluates them. A string is a literal, a + of strings, or a
// constant of the spec package or of spec/schema.
//
//	go run rules.go -- <looprail/internal/spec>
package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type rule struct {
	Name   string `json:"name"`
	Group  string `json:"group"`
	ID     string `json:"id"`
	Desc   string `json:"desc"`
	Format string `json:"format"`
}

// consts reads the string constants of the package in dir.
func consts(fset *token.FileSet, dir string) map[string]ast.Expr {
	out := map[string]ast.Expr{}
	paths, err := filepath.Glob(filepath.Join(dir, "*.go"))
	if err != nil {
		panic(err)
	}
	for _, p := range paths {
		if strings.HasSuffix(p, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, p, nil, 0)
		if err != nil {
			panic(err)
		}
		for _, d := range f.Decls {
			g, ok := d.(*ast.GenDecl)
			if !ok || g.Tok != token.CONST {
				continue
			}
			for _, s := range g.Specs {
				vs := s.(*ast.ValueSpec)
				for i, n := range vs.Names {
					if i < len(vs.Values) {
						out[n.Name] = vs.Values[i]
					}
				}
			}
		}
	}
	return out
}

// groupIDs reads the id of each Group the rules package declares, by its
// name.
func groupIDs(fset *token.FileSet, path string) map[string]string {
	f, err := parser.ParseFile(fset, path, nil, 0)
	if err != nil {
		panic(err)
	}
	out := map[string]string{}
	for _, d := range f.Decls {
		g, ok := d.(*ast.GenDecl)
		if !ok || g.Tok != token.VAR {
			continue
		}
		for _, s := range g.Specs {
			vs := s.(*ast.ValueSpec)
			for i, v := range vs.Values {
				lit, ok := v.(*ast.CompositeLit)
				if !ok || len(lit.Elts) != 2 {
					continue
				}
				if id, ok := lit.Elts[0].(*ast.BasicLit); ok {
					out[vs.Names[i].Name], _ = strconv.Unquote(id.Value)
				}
			}
		}
	}
	return out
}

func main() {
	dir := os.Args[len(os.Args)-1]
	fset := token.NewFileSet()
	own := consts(fset, dir)
	schema := consts(fset, filepath.Join(dir, "schema"))
	groups := groupIDs(fset, filepath.Join(dir, "rules", "rules.go"))
	var eval func(e ast.Expr, pkg map[string]ast.Expr) string
	eval = func(e ast.Expr, pkg map[string]ast.Expr) string {
		switch x := e.(type) {
		case *ast.BasicLit:
			s, err := strconv.Unquote(x.Value)
			if err != nil {
				panic(err)
			}
			return s
		case *ast.BinaryExpr:
			if x.Op != token.ADD {
				panic(fmt.Sprintf("operator %s", x.Op))
			}
			return eval(x.X, pkg) + eval(x.Y, pkg)
		case *ast.Ident:
			v, ok := pkg[x.Name]
			if !ok {
				panic("no constant " + x.Name)
			}
			return eval(v, pkg)
		case *ast.SelectorExpr:
			if id, ok := x.X.(*ast.Ident); ok && id.Name == "schema" {
				return eval(schema[x.Sel.Name], schema)
			}
		}
		panic(fmt.Sprintf("cannot evaluate %T", e))
	}
	f, err := parser.ParseFile(fset, filepath.Join(dir, "rules.go"), nil, 0)
	if err != nil {
		panic(err)
	}
	out := json.NewEncoder(os.Stdout)
	for _, d := range f.Decls {
		g, ok := d.(*ast.GenDecl)
		if !ok || g.Tok != token.VAR {
			continue
		}
		for _, s := range g.Specs {
			vs := s.(*ast.ValueSpec)
			for i, v := range vs.Values {
				call, ok := v.(*ast.CallExpr)
				if !ok {
					continue
				}
				fun, ok := call.Fun.(*ast.SelectorExpr)
				if !ok || fun.Sel.Name != "New" || len(call.Args) != 4 {
					continue
				}
				r := rule{
					Name:   vs.Names[i].Name,
					Group:  groups[call.Args[0].(*ast.SelectorExpr).Sel.Name],
					ID:     eval(call.Args[1], own),
					Desc:   eval(call.Args[2], own),
					Format: eval(call.Args[3], own),
				}
				if err := out.Encode(r); err != nil {
					panic(err)
				}
			}
		}
	}
}
