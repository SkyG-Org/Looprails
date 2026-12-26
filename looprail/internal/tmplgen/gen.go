package main

import (
	"bytes"
	"errors"
	"fmt"
	"go/format"
	"go/token"
	"go/types"
	htmltemplate "html/template"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"text/template"
	"text/template/parse"
)

const (
	module       = "github.com/SkyG-Org/Looprail/looprail"
	htmlsafePath = module + "/internal/htmlsafe"
	// output is the file the renderers of a target are written to, in its
	// package, which Git ignores.
	output = "tmpl_gen.go"
)

// target is a package whose templates become renderers.
type target struct {
	// Dir is the package's folder from the module's root.
	Dir string
	// HTML says the templates are html/template's, escaped by their
	// context, and not text/template's.
	HTML bool
	// Files are the template files, from Dir, parsed as one set and each
	// named by its base name, as template.ParseFiles names them.
	Files []string
	// Pages, in place of Files, is a folder of Dir whose every .tmpl file
	// is a set of its own, named by its path under the folder.
	Pages string
	// Delims are the action delimiters, when not {{ and }}.
	Delims [2]string
	// Funcs is the type, of the package, whose methods are the templates'
	// functions, by the same names, which every renderer takes as f.
	Funcs string
	// Writer is the type of the renderers' w, *bytes.Buffer or
	// *strings.Builder.
	Writer string
	// Entries are the renderers the package calls.
	Entries []entry
	// Table, with Pages, is the map of every page's renderer by its name,
	// each with a dot of type Dot.
	Table string
	Dot   string
	// Parts, with Files, are templates the package renders each on its own
	// with a dot of type Dot, and reaches by name. tmplgen writes PartNames,
	// a []string of their names, and PartTable, their renderers in the same
	// order: the target is the one place a part is named, so a part has a
	// renderer exactly when the package lists it.
	Parts     []string
	PartNames string
	PartTable string
	// texts, in a test, are the templates' texts by their path from Dir,
	// read in place of the files.
	texts map[string]string
}

// entry is a renderer the package calls: Func renders the template named
// Template with a dot of the type Dot names.
type entry struct {
	Template, Func, Dot string
}

// inst is the renderer of one template of a set for one type of dot.
type inst struct {
	set, name string
	dot       types.Type
	// addr says the dot is addressable, as reflect says of it: a value
	// Execute was given is not.
	addr bool
	tree *parse.Tree
	fn   string
}

type gen struct {
	t       *target
	root    string
	l       *loaded
	pkg     *types.Package
	funcs   types.Type
	writer  string
	trees   map[string]map[string]*parse.Tree
	files   map[string]string
	insts   map[string]*inst
	queue   []*inst
	imports map[string]string
	body    bytes.Buffer
}

// where turns the place text/template gives a node, name:line:col, into
// the file's path from the module's root.
func (g *gen) where(loc string) string {
	name, rest, _ := strings.Cut(loc, ":")
	if p, ok := g.files[name]; ok {
		return p + ":" + rest
	}
	return loc
}

// sources are the template files of the target, by set and name, from the
// package's folder.
func (t *target) sources(root string) (map[string]map[string]string, error) {
	out := map[string]map[string]string{}
	if t.Pages == "" {
		set := map[string]string{}
		for _, f := range t.Files {
			set[path.Base(f)] = path.Join(t.Dir, f)
		}
		out[""] = set
		return out, nil
	}
	dir := filepath.Join(root, t.Dir, t.Pages)
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".tmpl") {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		out[rel] = map[string]string{rel: path.Join(t.Dir, t.Pages, rel)}
		return nil
	})
	return out, err
}

func (g *gen) lookupType(expr string) (types.Type, error) {
	tv, err := types.Eval(g.l.fset, g.pkg, token.NoPos, expr)
	if err != nil {
		return nil, fmt.Errorf("%s: the type %s: %w", g.t.Dir, expr, err)
	}
	if !tv.IsType() {
		return nil, fmt.Errorf("%s: %s is not a type", g.t.Dir, expr)
	}
	return tv.Type, nil
}

// stubs are the target's functions as text/template parses them: a
// template that calls a function the type has no method for fails to
// parse, naming it.
func (g *gen) stubs() map[string]any {
	stubs := map[string]any{}
	if g.funcs == nil {
		return stubs
	}
	ms := types.NewMethodSet(g.funcs)
	for i := range ms.Len() {
		stubs[ms.At(i).Obj().Name()] = func(...any) (any, error) { return nil, nil }
	}
	if _, ok := g.funcs.(*types.Pointer); !ok {
		ms := types.NewMethodSet(types.NewPointer(g.funcs))
		for i := range ms.Len() {
			stubs[ms.At(i).Obj().Name()] = func(...any) (any, error) { return nil, nil }
		}
	}
	return stubs
}

// roots are the templates of a set the package renders on its own: its
// entries, its parts and, with Pages, the page itself.
func (g *gen) roots(set string) []string {
	var out []string
	if g.t.Pages != "" {
		out = append(out, set)
	}
	for _, e := range g.t.Entries {
		out = append(out, e.Template)
	}
	return append(out, g.t.Parts...)
}

// parse parses the target's templates, and escapes the HTML ones from each
// root as html/template does before it first runs one, keeping the trees
// it rewrites. A template the package renders on its own is escaped as
// one, in the text context, whether or not another template calls it, as
// html/template escapes it when ExecuteTemplate first runs it.
func (g *gen) parse() error {
	srcs, err := g.t.sources(g.root)
	if err != nil {
		return err
	}
	g.trees = map[string]map[string]*parse.Tree{}
	g.files = map[string]string{}
	left, right := g.t.Delims[0], g.t.Delims[1]
	for _, set := range slices.Sorted(maps.Keys(srcs)) {
		files := srcs[set]
		names := slices.Sorted(maps.Keys(files))
		if g.t.Pages == "" {
			names = nil
			for _, f := range g.t.Files {
				names = append(names, path.Base(f))
			}
		}
		texts := map[string]string{}
		for _, name := range names {
			text, err := g.read(files[name])
			if err != nil {
				return err
			}
			texts[name] = text
			g.files[name] = files[name]
		}
		trees := map[string]*parse.Tree{}
		if g.t.HTML {
			var t *htmltemplate.Template
			for _, name := range names {
				if t == nil {
					t = htmltemplate.New(name).Delims(left, right).Funcs(g.stubs())
				} else {
					t = t.New(name)
				}
				if _, err := t.Parse(texts[name]); err != nil {
					return g.parseError(err)
				}
			}
			for _, root := range g.roots(set) {
				if t.Lookup(root) == nil {
					continue
				}
				err := t.ExecuteTemplate(io.Discard, root, nil)
				var escErr *htmltemplate.Error
				if errors.As(err, &escErr) {
					return g.parseError(err)
				}
			}
			for _, tt := range t.Templates() {
				if tt.Tree != nil {
					trees[tt.Name()] = tt.Tree
				}
			}
		} else {
			var t *template.Template
			for _, name := range names {
				if t == nil {
					t = template.New(name).Delims(left, right).Funcs(g.stubs())
				} else {
					t = t.New(name)
				}
				if _, err := t.Parse(texts[name]); err != nil {
					return g.parseError(err)
				}
			}
			for _, tt := range t.Templates() {
				if tt.Tree != nil {
					trees[tt.Name()] = tt.Tree
				}
			}
		}
		g.trees[set] = trees
	}
	return nil
}

// read is the text of the template file at p, from the module's root.
func (g *gen) read(p string) (string, error) {
	if g.t.texts != nil {
		rel := strings.TrimPrefix(p, g.t.Dir+"/")
		if text, ok := g.t.texts[rel]; ok {
			return text, nil
		}
	}
	b, err := os.ReadFile(filepath.Join(g.root, p))
	return string(b), err
}

// parseError names the file of a parse or escaping error by its path.
func (g *gen) parseError(err error) error {
	msg := err.Error()
	for _, name := range slices.Sorted(maps.Keys(g.files)) {
		for _, before := range []string{" ", ":"} {
			msg = strings.ReplaceAll(msg, before+name+":", before+g.files[name]+":")
		}
	}
	return errors.New(msg)
}

// generate writes the target's renderers as one Go file.
func generate(root string, l *loaded, t *target) ([]byte, error) {
	g := &gen{t: t, root: root, l: l, insts: map[string]*inst{}, imports: map[string]string{}}
	g.pkg = l.pkgs[module+"/"+t.Dir]
	if g.pkg == nil {
		return nil, fmt.Errorf("%s is not loaded", t.Dir)
	}
	if t.Funcs != "" {
		ft, err := g.lookupType(t.Funcs)
		if err != nil {
			return nil, err
		}
		g.funcs = ft
	}
	switch t.Writer {
	case "*bytes.Buffer":
		g.use("bytes")
	case "*strings.Builder":
		g.use("strings")
	default:
		return nil, fmt.Errorf("%s: the writer %q is not *bytes.Buffer or *strings.Builder", t.Dir, t.Writer)
	}
	g.writer = t.Writer
	if err := g.parse(); err != nil {
		return nil, err
	}
	var heads bytes.Buffer
	if t.Pages != "" {
		dot, err := g.lookupType(t.Dot)
		if err != nil {
			return nil, err
		}
		fmt.Fprintf(&heads, "\n// %s is the renderer of every template of %s/, by its path under it.\n", t.Table, t.Pages)
		fmt.Fprintf(&heads, "var %s = map[string]func(%s) error{\n", t.Table, g.params(g.typeName(dot)))
		for _, set := range slices.Sorted(maps.Keys(g.trees)) {
			in, err := g.instance(set, set, dot, false)
			if err != nil {
				return nil, err
			}
			fmt.Fprintf(&heads, "\t%s: %s,\n", strconv.Quote(set), in.fn)
		}
		heads.WriteString("}\n")
	}
	if err := g.parts(&heads); err != nil {
		return nil, err
	}
	for _, e := range t.Entries {
		dot, err := g.lookupType(e.Dot)
		if err != nil {
			return nil, err
		}
		in, err := g.instance("", e.Template, dot, false)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", t.Dir, err)
		}
		fmt.Fprintf(&heads, "\n// %s renders the template %s.\n", e.Func, strconv.Quote(e.Template))
		fmt.Fprintf(&heads, "func %s(%s) error {\n", e.Func, g.params(g.typeName(dot)))
		fmt.Fprintf(&heads, "\treturn %s(%s)\n}\n", in.fn, g.args("dot"))
	}
	for len(g.queue) > 0 {
		in := g.queue[0]
		g.queue = g.queue[1:]
		if err := g.write(in); err != nil {
			return nil, err
		}
	}
	var out bytes.Buffer
	var srcs []string
	for _, name := range slices.Sorted(maps.Keys(g.files)) {
		srcs = append(srcs, g.files[name])
	}
	from := strings.Join(srcs, ", ")
	if t.Pages != "" {
		from = path.Join(t.Dir, t.Pages) + "/"
	}
	fmt.Fprintf(&out, "// Code generated by tmplgen from %s; DO NOT EDIT.\n\n", from)
	fmt.Fprintf(&out, "package %s\n\n", g.pkg.Name())
	out.WriteString("import (\n")
	for _, p := range slices.Sorted(maps.Keys(g.imports)) {
		name := g.imports[p]
		if name == p[strings.LastIndex(p, "/")+1:] {
			fmt.Fprintf(&out, "\t%q\n", p)
		} else {
			fmt.Fprintf(&out, "\t%s %q\n", name, p)
		}
	}
	out.WriteString(")\n")
	out.Write(heads.Bytes())
	out.Write(g.body.Bytes())
	src, err := format.Source(out.Bytes())
	if err != nil {
		return nil, fmt.Errorf("%s: the generated renderers do not parse: %w", t.Dir, err)
	}
	return src, nil
}

// parts writes the target's PartNames and PartTable, when it has parts.
func (g *gen) parts(heads *bytes.Buffer) error {
	t := g.t
	if len(t.Parts) == 0 {
		return nil
	}
	if t.PartNames == "" || t.PartTable == "" || t.Dot == "" {
		return fmt.Errorf("%s: parts need PartNames, PartTable and Dot", t.Dir)
	}
	dot, err := g.lookupType(t.Dot)
	if err != nil {
		return err
	}
	var names, fns []string
	for _, p := range t.Parts {
		if slices.Contains(names, strconv.Quote(p)) {
			return fmt.Errorf("%s: the part %q is listed twice", t.Dir, p)
		}
		in, err := g.instance("", p, dot, false)
		if err != nil {
			return fmt.Errorf("%s: the part %q: %w", t.Dir, p, err)
		}
		names = append(names, strconv.Quote(p))
		fns = append(fns, in.fn)
	}
	fmt.Fprintf(heads, "\n// %s are the templates the package renders each on its own, by name,\n// as tmplgen lists them.\nvar %s = []string{%s}\n", t.PartNames, t.PartNames, strings.Join(names, ", "))
	fmt.Fprintf(heads, "\n// %s are the renderers of %s, in the same order.\nvar %s = [...]func(%s) error{%s}\n", t.PartTable, t.PartNames, t.PartTable, g.params(g.typeName(dot)), strings.Join(fns, ", "))
	return nil
}
