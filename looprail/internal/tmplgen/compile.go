package main

import (
	"fmt"
	"go/token"
	"go/types"
	"slices"
	"strconv"
	"strings"
	"text/template/parse"

	"github.com/SkyG-Org/Looprail/looprail/internal/htmlsafe"
)

// value is a Go expression the renderer evaluates and its static type. An
// untyped constant has an untyped basic type. addr says text/template could
// take its address, as reflect can, to call a method of its pointer on it.
// pure says evaluating it twice calls nothing, so a nil check may read it
// again.
type value struct {
	code string
	typ  types.Type
	addr bool
	pure bool
}

func (v value) untyped() bool {
	b, ok := v.typ.(*types.Basic)
	return ok && b.Info()&types.IsUntyped != 0
}

// fn is one renderer function being written: one template, for one type of
// dot.
type fn struct {
	g      *gen
	in     *inst
	b      strings.Builder
	depth  int
	n      int
	scopes []map[string]value
	dot    value
	// checked are the pointers the renderer has found not nil, each with
	// the depth of the block it checked it in, which holds while that
	// block does.
	checked map[string]int
}

func (f *fn) line(format string, args ...any) {
	f.b.WriteString(strings.Repeat("\t", f.depth))
	fmt.Fprintf(&f.b, format, args...)
	f.b.WriteByte('\n')
}

func (f *fn) open(format string, args ...any) {
	f.line(format, args...)
	f.depth++
}

func (f *fn) close(format string, args ...any) {
	f.dedent()
	f.line(format, args...)
}

// dedent leaves a block, and what was checked in it.
func (f *fn) dedent() {
	f.depth--
	for code, d := range f.checked {
		if d > f.depth {
			delete(f.checked, code)
		}
	}
}

// notNil returns the error of evaluating name on the pointer p when it is
// nil, once per block.
func (f *fn) notNil(n parse.Node, p value, name string) {
	if _, ok := f.checked[p.code]; ok {
		return
	}
	f.open("if %s == nil {", p.code)
	f.g.use("errors")
	f.line("return errors.New(%s)", strconv.Quote(f.prefix(n)+fmt.Sprintf("nil pointer evaluating %s.%s", f.g.reflectName(p.typ), name)))
	f.close("}")
	f.checked[p.code] = f.depth
}

func (f *fn) temp(prefix string) string {
	f.n++
	return prefix + strconv.Itoa(f.n)
}

// fail is a generation error at the node, with its file and place.
func (f *fn) fail(n parse.Node, format string, args ...any) error {
	loc, ctx := f.in.tree.ErrorContext(n)
	return fmt.Errorf("%s: at <%s>: %s", f.g.where(loc), ctx, fmt.Sprintf(format, args...))
}

// prefix is what text/template writes before an error it meets executing
// the node, which the renderer writes before the same error.
func (f *fn) prefix(n parse.Node) string {
	loc, ctx := f.in.tree.ErrorContext(n)
	return fmt.Sprintf("template: %s: executing %q at <%s>: ", loc, f.in.name, ctx)
}

func (f *fn) push() { f.scopes = append(f.scopes, map[string]value{}) }
func (f *fn) pop()  { f.scopes = f.scopes[:len(f.scopes)-1] }

func (f *fn) lookup(name string) (value, bool) {
	for i := len(f.scopes) - 1; i >= 0; i-- {
		if v, ok := f.scopes[i][name]; ok {
			return v, true
		}
	}
	return value{}, false
}

func (f *fn) declare(name string, v value) {
	if v.untyped() {
		v.typ = types.Default(v.typ)
	}
	g := f.temp("v")
	f.line("%s := %s", g, v.code)
	f.line("_ = %s", g)
	f.scopes[len(f.scopes)-1][name] = value{code: g, typ: v.typ, addr: v.addr, pure: true}
}

func (f *fn) assign(n parse.Node, name string, v value) error {
	old, ok := f.lookup(name)
	if !ok {
		return f.fail(n, "undefined variable: %s", name)
	}
	if !f.assignable(v, old.typ) {
		return f.fail(n, "cannot assign %s to %s of type %s", f.g.describe(v.typ), name, f.g.describe(old.typ))
	}
	f.line("%s = %s", old.code, v.code)
	for code := range f.checked {
		if code == old.code || strings.HasPrefix(code, old.code+".") {
			delete(f.checked, code)
		}
	}
	return nil
}

// hoist evaluates v once, into a variable.
func (f *fn) hoist(v value) value {
	if v.pure {
		return v
	}
	if v.untyped() {
		v.typ = types.Default(v.typ)
	}
	t := f.temp("t")
	f.line("%s := %s", t, v.code)
	return value{code: t, typ: v.typ, addr: v.addr, pure: true}
}

func (f *fn) list(l *parse.ListNode) error {
	if l == nil {
		return nil
	}
	for _, n := range l.Nodes {
		if err := f.node(n); err != nil {
			return err
		}
	}
	return nil
}

func (f *fn) node(n parse.Node) error {
	switch n := n.(type) {
	case *parse.TextNode:
		if len(n.Text) > 0 {
			f.line("w.WriteString(%s)", strconv.Quote(string(n.Text)))
		}
	case *parse.CommentNode:
	case *parse.ActionNode:
		if f.g.t.HTML && len(n.Pipe.Decl) == 0 && !escaped(n.Pipe) {
			return f.fail(n, "the action is not escaped: render its template only from a root the target lists")
		}
		v, err := f.pipe(n.Pipe)
		if err != nil {
			return err
		}
		if len(n.Pipe.Decl) == 0 {
			return f.print(n, v)
		}
	case *parse.IfNode:
		return f.ifOrWith(n.Pipe, n.List, n.ElseList, false)
	case *parse.WithNode:
		return f.ifOrWith(n.Pipe, n.List, n.ElseList, true)
	case *parse.RangeNode:
		return f.rangeNode(n)
	case *parse.TemplateNode:
		return f.call(n)
	case *parse.BreakNode:
		f.line("break")
	case *parse.ContinueNode:
		f.line("continue")
	default:
		return f.fail(n, "unsupported construct %T", n)
	}
	return nil
}

// escaped says html/template escaped the action: it appends its escapers
// to the pipe of every action that prints, so the last command of one it
// escaped is one of them.
func escaped(p *parse.PipeNode) bool {
	if len(p.Cmds) == 0 {
		return false
	}
	last := p.Cmds[len(p.Cmds)-1]
	if len(last.Args) == 0 {
		return false
	}
	id, ok := last.Args[0].(*parse.IdentifierNode)
	return ok && strings.HasPrefix(id.Ident, "_html_template_")
}

// print writes v as text/template prints the value of an action.
func (f *fn) print(n parse.Node, v value) error {
	t := types.Unalias(v.typ)
	if v.untyped() {
		f.line("w.WriteString(%s)", strconv.Quote(constText(v)))
		return nil
	}
	if !f.g.stringer(t) {
		if b, ok := t.Underlying().(*types.Basic); ok {
			switch {
			case b.Info()&types.IsString != 0:
				if types.Identical(t, types.Typ[types.String]) {
					f.line("w.WriteString(%s)", v.code)
				} else {
					f.line("w.WriteString(string(%s))", v.code)
				}
				return nil
			case b.Info()&types.IsInteger != 0 && b.Info()&types.IsUnsigned == 0:
				f.g.use("strconv")
				f.line("w.WriteString(strconv.FormatInt(int64(%s), 10))", v.code)
				return nil
			}
		}
		if _, ok := t.Underlying().(*types.Pointer); ok {
			return f.fail(n, "printing a pointer of type %s, which has no String method, is not supported", f.g.describe(t))
		}
	}
	f.g.use("fmt")
	f.line("fmt.Fprint(w, %s)", v.code)
	return nil
}

func constText(v value) string {
	if s, err := strconv.Unquote(v.code); err == nil {
		return s
	}
	return v.code
}

func (f *fn) ifOrWith(p *parse.PipeNode, list, elseList *parse.ListNode, with bool) error {
	f.push()
	defer f.pop()
	var v value
	if with || !logical(p) {
		var err error
		if v, err = f.pipe(p); err != nil {
			return err
		}
	}
	if !with {
		cond := f.truth(v)
		if logical(p) {
			var err error
			if cond, err = f.condition(p); err != nil {
				return err
			}
		}
		f.open("if %s {", cond)
		if err := f.list(list); err != nil {
			return err
		}
	} else {
		v = f.hoist(v)
		d := f.temp("d")
		f.open("if %s {", f.truth(v))
		f.line("%s := %s", d, v.code)
		f.line("_ = %s", d)
		outer := f.dot
		f.dot = value{code: d, typ: v.typ, addr: v.addr, pure: true}
		if err := f.list(list); err != nil {
			return err
		}
		f.dot = outer
	}
	if elseList != nil {
		f.dedent()
		f.open("} else {")
		if err := f.list(elseList); err != nil {
			return err
		}
	}
	f.close("}")
	return nil
}

// logical says p is one call of and, or or not, and declares nothing: an
// if needs only its truth, so its arguments need not share a type.
func logical(p *parse.PipeNode) bool {
	if len(p.Decl) > 0 || len(p.Cmds) != 1 {
		return false
	}
	id, ok := p.Cmds[0].Args[0].(*parse.IdentifierNode)
	return ok && (id.Ident == "and" || id.Ident == "or" || id.Ident == "not")
}

// condition is the Go condition of the truth of p, which an if tests.
func (f *fn) condition(p *parse.PipeNode) (string, error) {
	if !logical(p) {
		v, err := f.pipe(p)
		if err != nil {
			return "", err
		}
		return f.truth(v), nil
	}
	cmd := p.Cmds[0]
	id := cmd.Args[0].(*parse.IdentifierNode)
	args := cmd.Args[1:]
	if id.Ident == "not" {
		if len(args) != 1 {
			return "", f.fail(id, "wrong number of args for not: want 1 got %d", len(args))
		}
		c, err := f.argCondition(args[0])
		if err != nil {
			return "", err
		}
		return "!(" + c + ")", nil
	}
	if len(args) == 0 {
		return "", f.fail(id, "wrong number of args for %s: want at least 1 got 0", id.Ident)
	}
	first, err := f.argCondition(args[0])
	if err != nil {
		return "", err
	}
	if len(args) == 1 {
		return first, nil
	}
	c := f.temp("c")
	f.line("%s := %s", c, first)
	depth := f.depth
	for _, a := range args[1:] {
		if id.Ident == "and" {
			f.open("if %s {", c)
		} else {
			f.open("if !%s {", c)
		}
		next, err := f.argCondition(a)
		if err != nil {
			return "", err
		}
		f.line("%s = %s", c, next)
	}
	for f.depth > depth {
		f.close("}")
	}
	return c, nil
}

// argCondition is the Go condition of the truth of an argument.
func (f *fn) argCondition(n parse.Node) (string, error) {
	if p, ok := n.(*parse.PipeNode); ok && logical(p) {
		return f.condition(p)
	}
	v, err := f.arg(n)
	if err != nil {
		return "", err
	}
	return f.truth(v), nil
}

func (f *fn) rangeNode(r *parse.RangeNode) error {
	f.push()
	defer f.pop()
	p := r.Pipe
	if p.IsAssign {
		return f.fail(r, "range assigning to declared variables is not supported")
	}
	decl := p.Decl
	p.Decl = nil
	v, err := f.pipe(p)
	p.Decl = decl
	if err != nil {
		return err
	}
	v = f.hoist(v)
	t := types.Unalias(v.typ)
	var key, elem types.Type
	var loop string
	elemAddr := false
	k, d := f.temp("k"), f.temp("d")
	switch u := t.Underlying().(type) {
	case *types.Slice:
		key, elem, elemAddr = types.Typ[types.Int], u.Elem(), true
		loop = fmt.Sprintf("for %s, %s := range %s {", k, d, v.code)
	case *types.Array:
		key, elem, elemAddr = types.Typ[types.Int], u.Elem(), v.addr
		loop = fmt.Sprintf("for %s, %s := range %s {", k, d, v.code)
	case *types.Map:
		if !ordered(u.Key()) {
			return f.fail(r, "range over a map whose keys are not ordered is not supported")
		}
		f.g.use("maps")
		f.g.use("slices")
		key, elem = u.Key(), u.Elem()
		loop = fmt.Sprintf("for _, %s := range slices.Sorted(maps.Keys(%s)) {", k, v.code)
	case *types.Basic:
		if u.Info()&types.IsInteger == 0 {
			return f.fail(r, "range can't iterate over a value of type %s", f.g.describe(t))
		}
		if len(decl) > 1 {
			return f.fail(r, "can't use %s to iterate over more than one variable", f.g.describe(t))
		}
		key, elem = t, t
		loop = fmt.Sprintf("for %s := range %s {", d, v.code)
	default:
		return f.fail(r, "range can't iterate over a value of type %s", f.g.describe(t))
	}
	if r.ElseList != nil {
		f.open("if len(%s) == 0 {", v.code)
		if err := f.list(r.ElseList); err != nil {
			return err
		}
		f.dedent()
		f.open("} else {")
	}
	f.open("%s", loop)
	if _, ok := t.Underlying().(*types.Map); ok {
		f.line("%s := %s[%s]", d, v.code, k)
	}
	if _, ok := t.Underlying().(*types.Basic); !ok {
		f.line("_ = %s", k)
	}
	f.line("_ = %s", d)
	kv := value{code: k, typ: key, pure: true}
	dv := value{code: d, typ: elem, addr: elemAddr, pure: true}
	switch len(decl) {
	case 1:
		f.scopes[len(f.scopes)-1][decl[0].Ident[0]] = dv
	case 2:
		f.scopes[len(f.scopes)-1][decl[0].Ident[0]] = kv
		f.scopes[len(f.scopes)-1][decl[1].Ident[0]] = dv
	}
	outer := f.dot
	f.dot = dv
	if err := f.list(r.List); err != nil {
		return err
	}
	f.dot = outer
	f.close("}")
	if r.ElseList != nil {
		f.close("}")
	}
	return nil
}

func ordered(t types.Type) bool {
	b, ok := t.Underlying().(*types.Basic)
	return ok && b.Info()&types.IsOrdered != 0
}

func (f *fn) call(n *parse.TemplateNode) error {
	if n.Pipe == nil {
		return f.fail(n, "{{template %q}} with no data is not supported: pass it a value", n.Name)
	}
	f.push()
	v, err := f.pipe(n.Pipe)
	f.pop()
	if err != nil {
		return err
	}
	if v.untyped() {
		v.typ = types.Default(v.typ)
	}
	if v.typ == nil {
		return f.fail(n, "{{template %q}} with nil data is not supported", n.Name)
	}
	in, err := f.g.instance(f.in.set, n.Name, v.typ, v.addr)
	if err != nil {
		return f.fail(n, "%v", err)
	}
	f.open("if err := %s(%s); err != nil {", in.fn, f.g.args(v.code))
	f.line("return err")
	f.close("}")
	return nil
}

// pipe evaluates a pipeline, declaring or assigning its variables.
func (f *fn) pipe(p *parse.PipeNode) (value, error) {
	var v value
	for i, c := range p.Cmds {
		var final *value
		if i > 0 {
			prev := v
			final = &prev
		}
		var err error
		if v, err = f.command(c, final); err != nil {
			return value{}, err
		}
	}
	for _, d := range p.Decl {
		if p.IsAssign {
			if err := f.assign(d, d.Ident[0], v); err != nil {
				return value{}, err
			}
		} else {
			f.declare(d.Ident[0], v)
		}
	}
	if len(p.Decl) > 0 && !p.IsAssign {
		v, _ = f.lookup(p.Decl[len(p.Decl)-1].Ident[0])
	}
	return v, nil
}

func (f *fn) command(c *parse.CommandNode, final *value) (value, error) {
	first := c.Args[0]
	switch n := first.(type) {
	case *parse.FieldNode:
		return f.fieldChain(n, f.dot, n.Ident, c.Args, final)
	case *parse.ChainNode:
		recv, err := f.arg(n.Node)
		if err != nil {
			return value{}, err
		}
		return f.fieldChain(n, recv, n.Field, c.Args, final)
	case *parse.IdentifierNode:
		return f.function(n, c, c.Args, final)
	case *parse.PipeNode:
		if len(c.Args) > 1 || final != nil {
			return value{}, f.fail(n, "can't give argument to non-function %s", n)
		}
		f.push()
		defer f.pop()
		return f.pipe(n)
	case *parse.VariableNode:
		return f.variable(n, c.Args, final)
	}
	if len(c.Args) > 1 || final != nil {
		return value{}, f.fail(first, "can't give argument to non-function %s", first)
	}
	return f.arg(first)
}

// arg evaluates a node that is an argument or a value on its own.
func (f *fn) arg(n parse.Node) (value, error) {
	switch n := n.(type) {
	case *parse.DotNode:
		return f.dot, nil
	case *parse.NilNode:
		return value{code: "nil", pure: true}, nil
	case *parse.BoolNode:
		return value{code: strconv.FormatBool(n.True), typ: types.Typ[types.UntypedBool], pure: true}, nil
	case *parse.StringNode:
		return value{code: strconv.Quote(n.Text), typ: types.Typ[types.UntypedString], pure: true}, nil
	case *parse.NumberNode:
		switch {
		case n.IsInt:
			return value{code: n.Text, typ: types.Typ[types.UntypedInt], pure: true}, nil
		case n.IsFloat:
			return value{code: n.Text, typ: types.Typ[types.UntypedFloat], pure: true}, nil
		}
		return value{}, f.fail(n, "the number %s is not supported", n.Text)
	case *parse.FieldNode:
		return f.fieldChain(n, f.dot, n.Ident, []parse.Node{n}, nil)
	case *parse.VariableNode:
		return f.variable(n, []parse.Node{n}, nil)
	case *parse.PipeNode:
		f.push()
		defer f.pop()
		return f.pipe(n)
	case *parse.IdentifierNode:
		return f.function(n, n, []parse.Node{n}, nil)
	case *parse.ChainNode:
		recv, err := f.arg(n.Node)
		if err != nil {
			return value{}, err
		}
		return f.fieldChain(n, recv, n.Field, []parse.Node{n}, nil)
	}
	return value{}, f.fail(n, "can't handle %s as an argument", n)
}

func (f *fn) variable(n *parse.VariableNode, args []parse.Node, final *value) (value, error) {
	v, ok := f.lookup(n.Ident[0])
	if n.Ident[0] == "$" {
		v, ok = value{code: "dot", typ: f.in.dot, addr: f.in.addr, pure: true}, true
	}
	if !ok {
		return value{}, f.fail(n, "undefined variable: %s", n.Ident[0])
	}
	if len(n.Ident) == 1 {
		if len(args) > 1 || final != nil {
			return value{}, f.fail(n, "can't give argument to non-function %s", n.Ident[0])
		}
		return v, nil
	}
	return f.fieldChain(n, v, n.Ident[1:], args, final)
}

// fieldChain evaluates .A.B.C on recv: every name but the last with no
// arguments, the last with args and final.
func (f *fn) fieldChain(n parse.Node, recv value, idents []string, args []parse.Node, final *value) (value, error) {
	var err error
	for i, name := range idents {
		if i < len(idents)-1 {
			recv, err = f.field(n, recv, name, nil, nil)
		} else {
			recv, err = f.field(n, recv, name, args, final)
		}
		if err != nil {
			return value{}, err
		}
	}
	return recv, nil
}

func (f *fn) field(n parse.Node, recv value, name string, args []parse.Node, final *value) (value, error) {
	if recv.typ == nil || recv.untyped() {
		return value{}, f.fail(n, "can't evaluate field %s of %s", name, recv.code)
	}
	if !token.IsExported(name) {
		return value{}, f.fail(n, "%s is an unexported field or method of %s", name, f.g.describe(recv.typ))
	}
	t := types.Unalias(recv.typ)
	if it, ok := t.Underlying().(*types.Interface); ok && it.NumMethods() == 0 {
		return value{}, f.fail(n, "can't evaluate field %s of a value of type %s: give the value a type", name, f.g.describe(t))
	}
	if _, ok := t.Underlying().(*types.Map); ok {
		return value{}, f.fail(n, "the map key .%s is not supported: use a struct", name)
	}
	obj, index, _ := types.LookupFieldOrMethod(t, true, f.g.pkg, name)
	hasArgs := len(args) > 1 || final != nil
	switch obj := obj.(type) {
	case *types.Func:
		sig := obj.Type().(*types.Signature)
		_, ptrRecv := sig.Recv().Type().(*types.Pointer)
		_, isPtr := t.Underlying().(*types.Pointer)
		if ptrRecv && !isPtr && !recv.addr {
			return value{}, f.fail(n, "can't evaluate field %s in type %s: %s is a method of its pointer, and text/template can't take the address of the value here", name, f.g.reflectName(t), name)
		}
		return f.invoke(n, recv.code+"."+name, name, sig, args, final)
	case *types.Var:
		if hasArgs {
			return value{}, f.fail(n, "%s has arguments but cannot be invoked as function", name)
		}
		cur := recv
		for _, i := range index {
			ct := types.Unalias(cur.typ)
			addr := cur.addr
			if p, ok := ct.Underlying().(*types.Pointer); ok {
				cur = f.hoist(cur)
				f.notNil(n, value{code: cur.code, typ: ct}, name)
				ct = p.Elem()
				addr = true
			}
			st, ok := ct.Underlying().(*types.Struct)
			if !ok {
				return value{}, f.fail(n, "can't evaluate field %s in type %s", name, f.g.describe(recv.typ))
			}
			fld := st.Field(i)
			cur = value{code: cur.code + "." + fld.Name(), typ: fld.Type(), addr: addr, pure: cur.pure}
		}
		return cur, nil
	}
	return value{}, f.fail(n, "can't evaluate field %s in type %s", name, f.g.describe(recv.typ))
}

// invoke calls a method or helper with the arguments of the command and
// the value piped into it.
func (f *fn) invoke(n parse.Node, code, name string, sig *types.Signature, args []parse.Node, final *value) (value, error) {
	if len(args) > 0 {
		args = args[1:]
	}
	params := sig.Params()
	num := len(args)
	if final != nil {
		num++
	}
	if sig.Variadic() {
		if num < params.Len()-1 {
			return value{}, f.fail(n, "wrong number of args for %s: want at least %d got %d", name, params.Len()-1, num)
		}
	} else if num != params.Len() {
		return value{}, f.fail(n, "wrong number of args for %s: want %d got %d", name, params.Len(), num)
	}
	res := sig.Results()
	switch {
	case res.Len() == 1:
	case res.Len() == 2 && types.Identical(res.At(1).Type(), types.Universe.Lookup("error").Type()):
	default:
		return value{}, f.fail(n, "can't call %s with %d results", name, res.Len())
	}
	param := func(i int) types.Type {
		if sig.Variadic() && i >= params.Len()-1 {
			return params.At(params.Len() - 1).Type().(*types.Slice).Elem()
		}
		return params.At(i).Type()
	}
	var codes []string
	for i, a := range args {
		v, err := f.arg(a)
		if err != nil {
			return value{}, err
		}
		if !f.assignable(v, param(i)) {
			return value{}, f.fail(a, "wrong type for value; expected %s; got %s", f.g.describe(param(i)), f.g.describe(v.typ))
		}
		codes = append(codes, v.code)
	}
	if final != nil {
		t := param(num - 1)
		if !f.assignable(*final, t) {
			return value{}, f.fail(n, "wrong type for value; expected %s; got %s", f.g.describe(t), f.g.describe(final.typ))
		}
		codes = append(codes, final.code)
	}
	call := code + "(" + strings.Join(codes, ", ") + ")"
	out := res.At(0).Type()
	if res.Len() == 1 {
		call += ", nil"
	}
	f.g.use(htmlsafePath)
	t := f.temp("t")
	f.line("%s, err := htmlsafe.Call(func() (%s, error) { return %s })", t, f.g.typeName(out), call)
	f.open("if err != nil {")
	f.g.use("fmt")
	f.line("return fmt.Errorf(\"%%s%%w\", %s, err)", strconv.Quote(f.prefix(n)+"error calling "+name+": "))
	f.close("}")
	return value{code: t, typ: out, pure: true}, nil
}

func (f *fn) assignable(v value, t types.Type) bool {
	if v.typ == nil {
		switch t.Underlying().(type) {
		case *types.Pointer, *types.Interface, *types.Slice, *types.Map, *types.Signature, *types.Chan:
			return true
		}
		return false
	}
	if v.untyped() {
		if _, ok := t.Underlying().(*types.Interface); ok {
			return true
		}
		b, ok := t.Underlying().(*types.Basic)
		if !ok {
			return false
		}
		k := v.typ.(*types.Basic).Info()
		switch {
		case k&types.IsString != 0:
			return b.Info()&types.IsString != 0
		case k&types.IsBoolean != 0:
			return b.Info()&types.IsBoolean != 0
		case k&types.IsInteger != 0:
			return b.Info()&types.IsNumeric != 0
		case k&types.IsFloat != 0:
			return b.Info()&(types.IsFloat|types.IsComplex) != 0
		}
		return false
	}
	return types.AssignableTo(v.typ, t)
}

// truth is the Go condition text/template's truth of v is.
func (f *fn) truth(v value) string {
	if v.typ == nil {
		return "false"
	}
	if v.untyped() {
		k := v.typ.(*types.Basic).Info()
		switch {
		case k&types.IsBoolean != 0:
			return v.code
		case k&types.IsString != 0:
			return strconv.FormatBool(constText(v) != "")
		default:
			return "(" + v.code + " != 0)"
		}
	}
	switch u := types.Unalias(v.typ).Underlying().(type) {
	case *types.Basic:
		switch {
		case u.Info()&types.IsBoolean != 0:
			return v.code
		case u.Info()&types.IsString != 0:
			return v.code + ` != ""`
		case u.Info()&types.IsNumeric != 0:
			return v.code + " != 0"
		case u.Kind() == types.UnsafePointer:
			return v.code + " != nil"
		}
	case *types.Slice, *types.Map, *types.Array:
		return "len(" + v.code + ") > 0"
	case *types.Pointer, *types.Signature, *types.Chan:
		return v.code + " != nil"
	case *types.Interface:
		// text/template tests the value an interface holds, so an error
		// or a Stringer that holds an empty string is false, as nil is.
		f.g.use(htmlsafePath)
		return "htmlsafe.Truth(" + v.code + ")"
	case *types.Struct:
		return "true"
	}
	return "false"
}

// function calls a builtin, an escaper or one of the templates' helpers.
// cmd is the node text/template reports a call's error at: the command,
// or the identifier when it is an argument.
func (f *fn) function(n *parse.IdentifierNode, cmd parse.Node, args []parse.Node, final *value) (value, error) {
	name := n.Ident
	switch name {
	case "and", "or":
		return f.andOr(cmd, name == "and", args[1:], final)
	case "not":
		vs, err := f.args(cmd, args[1:], final, 1)
		if err != nil {
			return value{}, err
		}
		return value{code: "!(" + f.truth(vs[0]) + ")", typ: types.Typ[types.Bool]}, nil
	case "eq", "ne", "lt", "le", "gt", "ge":
		return f.compare(cmd, name, args[1:], final)
	case "len":
		vs, err := f.args(n, args[1:], final, 1)
		if err != nil {
			return value{}, err
		}
		switch u := types.Unalias(vs[0].typ).Underlying().(type) {
		case *types.Slice, *types.Map, *types.Array, *types.Chan:
		case *types.Basic:
			if u.Info()&types.IsString == 0 {
				return value{}, f.fail(n, "len of type %s", f.g.describe(vs[0].typ))
			}
		default:
			return value{}, f.fail(n, "len of type %s", f.g.describe(vs[0].typ))
		}
		return value{code: "len(" + vs[0].code + ")", typ: types.Typ[types.Int], pure: vs[0].pure}, nil
	case "index":
		return f.index(cmd, args[1:], final)
	case "print", "printf", "println":
		vs, err := f.args(n, args[1:], final, -1)
		if err != nil {
			return value{}, err
		}
		f.g.use("fmt")
		fn := map[string]string{"print": "Sprint", "printf": "Sprintf", "println": "Sprintln"}[name]
		return value{code: "fmt." + fn + "(" + codes(vs) + ")", typ: types.Typ[types.String]}, nil
	}
	if esc, ok := htmlsafe.Escapers[name]; ok && (f.g.t.HTML || name != "html") {
		vs, err := f.args(n, args[1:], final, -1)
		if err != nil {
			return value{}, err
		}
		f.g.use(htmlsafePath)
		return value{code: "htmlsafe." + esc + "(" + codes(vs) + ")", typ: types.Typ[types.String]}, nil
	}
	if f.g.funcs != nil {
		if obj, _, _ := types.LookupFieldOrMethod(f.g.funcs, true, f.g.pkg, name); obj != nil {
			if m, ok := obj.(*types.Func); ok {
				return f.invoke(cmd, "f."+name, name, m.Type().(*types.Signature), args, final)
			}
		}
	}
	return value{}, f.fail(n, "the function %q is not supported: add it as a method of the target's funcs type", name)
}

// args evaluates the arguments of a builtin, want of them, or any number
// with -1.
func (f *fn) args(n parse.Node, args []parse.Node, final *value, want int) ([]value, error) {
	var vs []value
	for _, a := range args {
		v, err := f.arg(a)
		if err != nil {
			return nil, err
		}
		vs = append(vs, v)
	}
	if final != nil {
		vs = append(vs, *final)
	}
	if want >= 0 && len(vs) != want {
		return nil, f.fail(n, "wrong number of args: want %d got %d", want, len(vs))
	}
	return vs, nil
}

func codes(vs []value) string {
	var s []string
	for _, v := range vs {
		s = append(s, v.code)
	}
	return strings.Join(s, ", ")
}

// andOr evaluates and or or as text/template does: the first false, or
// true, argument, or the last, evaluating no argument after it.
func (f *fn) andOr(n parse.Node, and bool, args []parse.Node, final *value) (value, error) {
	if len(args) == 0 && final == nil {
		return value{}, f.fail(n, "wrong number of args: want at least 1 got 0")
	}
	var first value
	var err error
	rest := args
	if len(args) > 0 {
		if first, err = f.arg(args[0]); err != nil {
			return value{}, err
		}
		rest = args[1:]
	} else {
		first = *final
		final = nil
	}
	if len(rest) == 0 && final == nil {
		return first, nil
	}
	if first.untyped() {
		first.typ = types.Default(first.typ)
	}
	r := f.temp("r")
	typ := first.typ
	f.line("var %s %s = %s", r, f.g.typeName(typ), first.code)
	depth := f.depth
	cur := value{code: r, typ: typ, pure: true}
	next := func(v value) error {
		if !f.assignable(v, typ) {
			return f.fail(n, "and and or of values of different types, %s and %s, are not supported", f.g.describe(typ), f.g.describe(v.typ))
		}
		f.line("%s = %s", r, v.code)
		return nil
	}
	cond := func() {
		if and {
			f.open("if %s {", f.truth(cur))
		} else {
			f.open("if !(%s) {", f.truth(cur))
		}
	}
	for _, a := range rest {
		cond()
		v, err := f.arg(a)
		if err != nil {
			return value{}, err
		}
		if err := next(v); err != nil {
			return value{}, err
		}
	}
	if final != nil {
		cond()
		if err := next(*final); err != nil {
			return value{}, err
		}
	}
	for f.depth > depth {
		f.close("}")
	}
	return cur, nil
}

func (f *fn) compare(n parse.Node, name string, args []parse.Node, final *value) (value, error) {
	vs, err := f.args(n, args, final, -1)
	if err != nil {
		return value{}, err
	}
	if len(vs) < 2 || (name != "eq" && len(vs) != 2) {
		return value{}, f.fail(n, "wrong number of args for %s", name)
	}
	op := map[string]string{"eq": "==", "ne": "!=", "lt": "<", "le": "<=", "gt": ">", "ge": ">="}[name]
	a := f.hoist(vs[0])
	var parts []string
	for _, b := range vs[1:] {
		c, err := f.compareTwo(n, a, b, op)
		if err != nil {
			return value{}, err
		}
		parts = append(parts, c)
	}
	return value{code: "(" + strings.Join(parts, " || ") + ")", typ: types.Typ[types.Bool]}, nil
}

func (f *fn) compareTwo(n parse.Node, a, b value, op string) (string, error) {
	if a.untyped() && b.untyped() {
		return a.code + " " + op + " " + b.code, nil
	}
	ordering := op != "==" && op != "!="
	basic := func(v value) *types.Basic {
		if v.typ == nil {
			return nil
		}
		b, _ := types.Unalias(v.typ).Underlying().(*types.Basic)
		return b
	}
	ba, bb := basic(a), basic(b)
	if ba != nil && bb != nil {
		if (a.untyped() && !f.assignable(a, b.typ)) || (b.untyped() && !f.assignable(b, a.typ)) {
			return "", f.fail(n, "incompatible types for comparison: %s and %s", f.g.describe(a.typ), f.g.describe(b.typ))
		}
		if a.untyped() || b.untyped() || types.Identical(a.typ, b.typ) {
			if ordering && (ba.Info()&types.IsOrdered == 0 || bb.Info()&types.IsOrdered == 0) {
				return "", f.fail(n, "invalid type for comparison")
			}
			return a.code + " " + op + " " + b.code, nil
		}
		ka, kb := ba.Info(), bb.Info()
		switch {
		case ka&types.IsString != 0 && kb&types.IsString != 0:
			return "string(" + a.code + ") " + op + " string(" + b.code + ")", nil
		case ka&types.IsInteger != 0 && kb&types.IsInteger != 0 && ka&types.IsUnsigned == kb&types.IsUnsigned:
			conv := "int64"
			if ka&types.IsUnsigned != 0 {
				conv = "uint64"
			}
			return conv + "(" + a.code + ") " + op + " " + conv + "(" + b.code + ")", nil
		case ka&types.IsFloat != 0 && kb&types.IsFloat != 0:
			return "float64(" + a.code + ") " + op + " float64(" + b.code + ")", nil
		case ka&types.IsBoolean != 0 && kb&types.IsBoolean != 0 && !ordering:
			return "bool(" + a.code + ") " + op + " bool(" + b.code + ")", nil
		}
		return "", f.fail(n, "incompatible types for comparison: %s and %s", f.g.describe(a.typ), f.g.describe(b.typ))
	}
	if !ordering && a.typ != nil && b.typ != nil && types.Identical(a.typ, b.typ) && types.Comparable(a.typ) {
		return a.code + " " + op + " " + b.code, nil
	}
	return "", f.fail(n, "incompatible types for comparison")
}

func (f *fn) index(n parse.Node, args []parse.Node, final *value) (value, error) {
	vs, err := f.args(n, args, final, -1)
	if err != nil {
		return value{}, err
	}
	if len(vs) == 0 {
		return value{}, f.fail(n, "wrong number of args for index: want at least 1 got 0")
	}
	cur := vs[0]
	for _, i := range vs[1:] {
		switch u := types.Unalias(cur.typ).Underlying().(type) {
		case *types.Map:
			if !f.assignable(i, u.Key()) {
				return value{}, f.fail(n, "value has type %s; should be %s", f.g.describe(i.typ), f.g.describe(u.Key()))
			}
			cur = value{code: cur.code + "[" + i.code + "]", typ: u.Elem(), pure: cur.pure && i.pure}
		case *types.Slice, *types.Array:
			elem := u.(interface{ Elem() types.Type }).Elem()
			if !f.assignable(i, types.Typ[types.Int]) {
				return value{}, f.fail(n, "cannot index slice/array with type %s", f.g.describe(i.typ))
			}
			arr, isArr := u.(*types.Array)
			addr := !isArr || cur.addr
			if k, err := strconv.ParseInt(i.code, 0, 64); err == nil && i.untyped() {
				if isArr && k >= 0 && k < arr.Len() {
					cur = value{code: cur.code + "[" + i.code + "]", typ: elem, addr: addr, pure: cur.pure}
					continue
				}
			}
			cur = f.hoist(cur)
			i = f.hoist(i)
			f.g.use("fmt")
			f.g.use("errors")
			prefix := f.prefix(n) + "error calling index: "
			k, err := strconv.ParseInt(i.code, 0, 64)
			switch {
			case i.untyped() && err == nil && k == 0:
			case i.untyped() && err == nil && k > 0:
				f.open("if %s > cap(%s) {", i.code, cur.code)
			default:
				f.open("if %s < 0 || %s > cap(%s) {", i.code, i.code, cur.code)
			}
			if !(i.untyped() && err == nil && k == 0) {
				f.line("return fmt.Errorf(\"%%sindex out of range: %%d\", %s, %s)", strconv.Quote(prefix), i.code)
				f.close("}")
			}
			kind := "slice"
			if isArr {
				kind = "array"
			}
			f.open("if %s >= len(%s) {", i.code, cur.code)
			f.line("return errors.New(%s)", strconv.Quote(prefix+"reflect: "+kind+" index out of range"))
			f.close("}")
			cur = value{code: cur.code + "[" + i.code + "]", typ: elem, addr: addr, pure: true}
		default:
			return value{}, f.fail(n, "can't index item of type %s", f.g.describe(cur.typ))
		}
	}
	return cur, nil
}

// stringer says a value of t prints through its String or Error method.
func (g *gen) stringer(t types.Type) bool {
	for _, name := range []string{"String", "Error"} {
		ms := types.NewMethodSet(t)
		if sel := ms.Lookup(g.pkg, name); sel != nil {
			return true
		}
		if _, ok := t.(*types.Pointer); !ok {
			if sel := types.NewMethodSet(types.NewPointer(t)).Lookup(g.pkg, name); sel != nil {
				return true
			}
		}
	}
	return false
}

// instance is the renderer of the template name of set for a dot of type
// dot, queued to be written when it is new.
func (g *gen) instance(set, name string, dot types.Type, addr bool) (*inst, error) {
	key := set + "\x00" + name + "\x00" + types.TypeString(dot, nil) + "\x00" + strconv.FormatBool(addr)
	if in, ok := g.insts[key]; ok {
		return in, nil
	}
	tree := g.trees[set][name]
	if tree == nil {
		return nil, fmt.Errorf("no template %q, or a template called inside an attribute, script or style, which is not supported", name)
	}
	in := &inst{set: set, name: name, dot: dot, addr: addr, tree: tree, fn: "tmpl" + strconv.Itoa(len(g.insts))}
	g.insts[key] = in
	g.queue = append(g.queue, in)
	return in, nil
}

// write writes the renderer of in.
func (g *gen) write(in *inst) error {
	f := &fn{g: g, in: in, dot: value{code: "dot", typ: in.dot, addr: in.addr, pure: true}, checked: map[string]int{}}
	f.push()
	f.depth = 1
	if err := f.list(in.tree.Root); err != nil {
		return err
	}
	fmt.Fprintf(&g.body, "\n// %s renders %s with a dot of type %s.\n", in.fn, strconv.Quote(in.name), g.typeName(in.dot))
	fmt.Fprintf(&g.body, "func %s(%s) error {\n", in.fn, g.params(g.typeName(in.dot)))
	g.body.WriteString(f.b.String())
	g.body.WriteString("\treturn nil\n}\n")
	return nil
}

func (g *gen) params(dot string) string {
	p := []string{"w " + g.writer}
	if g.funcs != nil {
		p = append(p, "f "+g.typeName(g.funcs))
	}
	return strings.Join(append(p, "dot "+dot), ", ")
}

func (g *gen) args(dot string) string {
	p := []string{"w"}
	if g.funcs != nil {
		p = append(p, "f")
	}
	return strings.Join(append(p, dot), ", ")
}

func (g *gen) typeName(t types.Type) string {
	if t == nil {
		return "nil"
	}
	return types.TypeString(t, g.qualifier)
}

// describe is t as an error of the generator names it: as reflect does,
// but any for the empty interface.
func (g *gen) describe(t types.Type) string {
	if t == nil {
		return "nil"
	}
	if it, ok := types.Unalias(t).(*types.Interface); ok && it.Empty() {
		return "any"
	}
	if b, ok := t.(*types.Basic); ok && b.Info()&types.IsUntyped != 0 {
		return b.String()
	}
	return g.reflectName(t)
}

// reflectName is t as reflect writes it, which text/template's errors
// name it by.
func (g *gen) reflectName(t types.Type) string {
	return types.TypeString(types.Unalias(t), func(p *types.Package) string { return p.Name() })
}

func (g *gen) qualifier(p *types.Package) string {
	if p == g.pkg {
		return ""
	}
	return g.use(p.Path())
}

// use imports the package at path and gives the name the file calls it by.
func (g *gen) use(path string) string {
	if name, ok := g.imports[path]; ok {
		return name
	}
	name := path[strings.LastIndex(path, "/")+1:]
	if p := g.l.pkgs[path]; p != nil {
		name = p.Name()
	}
	base := name
	for i := 2; slices.Contains(g.names(), name); i++ {
		name = base + strconv.Itoa(i)
	}
	g.imports[path] = name
	return name
}

func (g *gen) names() []string {
	var out []string
	for _, n := range g.imports {
		out = append(out, n)
	}
	return out
}
