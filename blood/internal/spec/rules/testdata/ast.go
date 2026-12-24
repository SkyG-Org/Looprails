// Command ast gives the Blood test the syntax trees of Go function bodies.
// Each node points to its direct children in ast.Inspect order.
package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
)

type node struct {
	Kind     string `json:"kind"`
	Text     string `json:"text"`
	Line     int    `json:"line"`
	Children []int  `json:"children"`
}

func main() {
	fset := token.NewFileSet()
	out := json.NewEncoder(os.Stdout)
	for _, path := range os.Args[2:] {
		file, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			panic(err)
		}
		for _, d := range file.Decls {
			fn, ok := d.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			var nodes []node
			var stack []int
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				if n == nil {
					stack = stack[:len(stack)-1]
					return false
				}
				if len(stack) > 0 {
					p := &nodes[stack[len(stack)-1]]
					p.Children = append(p.Children, len(nodes))
				}
				stack = append(stack, len(nodes))
				v := node{Kind: fmt.Sprintf("%T", n), Line: fset.Position(n.Pos()).Line, Children: []int{}}
				switch x := n.(type) {
				case *ast.Ident:
					v.Text = x.Name
				case *ast.BasicLit:
					if x.Kind == token.STRING {
						v.Text = x.Value
					}
				case *ast.CompositeLit:
					if x.Type != nil {
						v.Text = "typed"
					}
				}
				nodes = append(nodes, v)
				return true
			})
			if err := out.Encode(struct {
				File  string `json:"file"`
				Name  string `json:"name"`
				Nodes []node `json:"nodes"`
			}{path, fn.Name.Name, nodes}); err != nil {
				panic(err)
			}
		}
	}
}
