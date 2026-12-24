package spec

import (
	"bufio"
	"encoding"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"unicode"

	"github.com/BurntSushi/toml"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec/schema"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// TestSpecDump writes Go's ground truth for the Blood port of this package
// to $LOOPRAIL_SPEC_DUMP: cases.jsonl, the result of loading each case;
// toml.jsonl, what the TOML decoder makes of each text; and fields.json,
// the field table the loader derives by reflection. It reads the cases of
// internal/docgen/specdoc from inputs/, which TestSpecDumpInputs there
// writes first. go run ./internal/spec/testdata/specdump runs both, and a
// plain test run skips this. "The spec's ground truth" in
// docs/contributing/blood-porting.md says what each file holds.
func TestSpecDump(t *testing.T) {
	out := os.Getenv("LOOPRAIL_SPEC_DUMP")
	if out == "" {
		t.Skip("LOOPRAIL_SPEC_DUMP is not set")
	}
	tries := 100
	if s := os.Getenv("LOOPRAIL_SPEC_DUMP_TRIES"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 {
			t.Fatalf("LOOPRAIL_SPEC_DUMP_TRIES=%q is not a count of 1 or more", s)
		}
		tries = n
	}
	repo, err := filepath.Abs(filepath.Join("..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	var cases []dumpCase
	for _, name := range []string{"specdoc", "lrp"} {
		cases = append(cases, readDumpInputs(t, filepath.Join(out, "inputs", name+".jsonl"))...)
	}
	cases = append(cases, validationDumpCases(t)...)
	cases = append(cases, fixtureDumpCases(t)...)
	cases = append(cases, repoDumpCases(t, repo)...)
	cases = append(cases, probeDumpCases()...)
	seen := map[string]bool{}
	for _, c := range cases {
		if seen[c.ID] {
			t.Fatalf("two cases share the id %s", c.ID)
		}
		seen[c.ID] = true
	}

	results := dumpEach(t, cases, tries, repo)
	writeDumpLines(t, filepath.Join(out, "cases.jsonl"), results)
	var texts []dumpText
	for _, c := range cases {
		texts = append(texts, c.texts(repo)...)
	}
	writeDumpLines(t, filepath.Join(out, "toml.jsonl"), dumpTexts(t, texts, tries))
	writeDumpJSON(t, filepath.Join(out, "fields.json"), dumpFieldTable())
}

// dumpCase is one case: what it loads, and how. Load is parse (Parse of
// Text at Path in a folder of its own holding Files, then LoadRuns of that
// folder, as internal/docgen/specdoc loads an example), missing (Load of
// Path in such a folder, where nothing is written) or repo (Files.Load of
// the repo's file at Path, then Files.LoadRuns of Base, both relative to
// the repo's root).
type dumpCase struct {
	ID     string            `json:"id"`
	Corpus string            `json:"corpus"`
	Load   string            `json:"load"`
	Path   string            `json:"path"`
	Base   string            `json:"base,omitempty"`
	JSON   bool              `json:"json"`
	Text   string            `json:"text"`
	Files  map[string]string `json:"files"`
	Rule   string            `json:"rule,omitempty"`
	Err    string            `json:"err,omitempty"`
	// Reads, for a repo case that loads, lists the briefs, scripts and
	// looprails it read besides itself.
	Reads []string `json:"reads,omitempty"`
}

func readDumpInputs(t *testing.T, path string) []dumpCase {
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v; run go run ./internal/spec/testdata/specdump, which writes it first", err)
	}
	var out []dumpCase
	sc := bufio.NewScanner(strings.NewReader(string(data)))
	sc.Buffer(nil, 1<<26)
	for sc.Scan() {
		var c dumpCase
		if err := json.Unmarshal(sc.Bytes(), &c); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		out = append(out, c)
	}
	return out
}

// validationDumpCases are the cases of TestValidation, read from its
// source, so the dump follows the test as it changes.
func validationDumpCases(t *testing.T) []dumpCase {
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "looprail_test.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var table *ast.CompositeLit
	ast.Inspect(file, func(n ast.Node) bool {
		fn, ok := n.(*ast.FuncDecl)
		if !ok || fn.Name.Name != "TestValidation" {
			return true
		}
		ast.Inspect(fn.Body, func(n ast.Node) bool {
			if as, ok := n.(*ast.AssignStmt); ok && table == nil && len(as.Rhs) == 1 {
				table, _ = as.Rhs[0].(*ast.CompositeLit)
			}
			return table == nil
		})
		return false
	})
	if table == nil {
		t.Fatal("TestValidation has no table of cases the dump can read; fix validationDumpCases")
	}
	briefs := map[string]string{}
	writeDir(t, briefs)
	var out []dumpCase
	for _, elt := range table.Elts {
		fields := map[string]any{}
		for _, kv := range elt.(*ast.CompositeLit).Elts {
			kv := kv.(*ast.KeyValueExpr)
			fields[kv.Key.(*ast.Ident).Name] = dumpEvalExpr(t, fset, kv.Value)
		}
		name, _ := fields["name"].(string)
		extra, _ := fields["extra"].(string)
		text := base
		if r, ok := fields["replace"].([]string); ok && r[0] != "" {
			if !strings.Contains(text, r[0]) {
				t.Fatalf("TestValidation's %q: base has no %q", name, r[0])
			}
			text = strings.Replace(text, r[0], r[1], 1)
		}
		out = append(out, dumpCase{
			ID: "spec/validation/" + name, Corpus: "spec-validation", Load: "parse", Path: "test.toml",
			Text: text + "\n" + extra, Files: briefs,
		})
	}
	return out
}

// dumpEvalExpr evaluates an expression of TestValidation's table: string
// literals and the constants base and agentA joined with +, calls of step,
// and a [2]string.
func dumpEvalExpr(t *testing.T, fset *token.FileSet, e ast.Expr) any {
	str := func(e ast.Expr) string {
		s, ok := dumpEvalExpr(t, fset, e).(string)
		if !ok {
			t.Fatalf("%s: not a string; teach dumpEvalExpr this expression", fset.Position(e.Pos()))
		}
		return s
	}
	switch e := e.(type) {
	case *ast.BasicLit:
		if s, err := strconv.Unquote(e.Value); err == nil {
			return s
		}
	case *ast.Ident:
		switch e.Name {
		case "base":
			return base
		case "agentA":
			return agentA
		case "true":
			return true
		}
	case *ast.ParenExpr:
		return dumpEvalExpr(t, fset, e.X)
	case *ast.BinaryExpr:
		if e.Op == token.ADD {
			return str(e.X) + str(e.Y)
		}
	case *ast.CallExpr:
		if fn, ok := e.Fun.(*ast.Ident); ok && fn.Name == "step" && (len(e.Args) == 2 || len(e.Args) == 3) {
			if len(e.Args) == 3 {
				return step(str(e.Args[0]), str(e.Args[1]), dumpEvalExpr(t, fset, e.Args[2]).(bool))
			}
			return step(str(e.Args[0]), str(e.Args[1]))
		}
	case *ast.CompositeLit:
		var out []string
		for _, x := range e.Elts {
			out = append(out, str(x))
		}
		return out
	}
	t.Fatalf("%s: TestValidation uses an expression the dump cannot read; teach dumpEvalExpr it", fset.Position(e.Pos()))
	return nil
}

// fixtureDumpCases are the files the tests of this package declare at
// package level, in TOML and, through toJSON, in JSON.
func fixtureDumpCases(t *testing.T) []dumpCase {
	briefs := map[string]string{}
	writeDir(t, briefs)
	with := func(extra map[string]string) map[string]string {
		out := map[string]string{}
		for k, v := range briefs {
			out[k] = v
		}
		for k, v := range extra {
			out[k] = v
		}
		return out
	}
	var out []dumpCase
	add := func(name, text string, files map[string]string, asJSON bool) {
		out = append(out, dumpCase{ID: "spec/fixture/" + name + ".toml", Corpus: "spec-fixture", Load: "parse", Path: "test.toml", Text: text, Files: files})
		if asJSON {
			out = append(out, dumpCase{ID: "spec/fixture/" + name + ".json", Corpus: "spec-fixture", Load: "parse", Path: "test.json", JSON: true, Text: string(toJSON(t, text)), Files: files})
		}
	}
	add("changeTOML", changeTOML, briefs, true)
	add("batchTOML", batchTOML, briefs, false)
	add("base", base, briefs, true)
	add("stateFile", stateFile, briefs, true)
	add("updateFile", updateFile, briefs, true)
	add("requestTOML", requestTOML, briefs, true)
	add("keyWalkFile", keyWalkFile, briefs, false)
	add("childWithOutputs", childWithOutputs, briefs, true)
	add("refsLooprail", refsLooprail, with(map[string]string{
		"child.toml": refsChild,
		"review.md":  "Review {{ steps.gate.accepted }} at {{ inputs.dir }}.\n",
		"child.md":   "Work on {{ inputs.name }}.\n",
	}), false)
	add("refsChild", refsChild, with(map[string]string{"child.md": "Work on {{ inputs.name }}.\n"}), false)
	return out
}

// probeDumpCases are files no other corpus has, which show where Go's
// answer depends on its map order, or on how the TOML decoder matches a
// key to a field.
func probeDumpCases() []dumpCase {
	const top = "[metadata]\nspec_version = \"1.0.0\"\nname = \"x\"\n"
	const shell = "\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\n"
	const jsonTop = `"metadata": {"spec_version": "1.0.0", "name": "x"}`
	const jsonStep = `"kind": "shell", "description": "Runs a.", "run": ["true"]`
	toml := func(name, text string) dumpCase {
		return dumpCase{ID: "spec/probe/" + name + ".toml", Corpus: "spec-probe", Load: "parse", Path: "looprail.toml", Text: text, Files: map[string]string{}}
	}
	asJSON := func(name, text string) dumpCase {
		return dumpCase{ID: "spec/probe/" + name + ".json", Corpus: "spec-probe", Load: "parse", Path: "looprail.json", JSON: true, Text: text, Files: map[string]string{}}
	}
	return []dumpCase{
		toml("two-type-errors", top+shell+"run = \"true\"\nneeds = \"b\"\n"),
		toml("three-type-errors", top+shell+"run = \"true\"\nneeds = \"b\"\nchoices = 1\n"),
		toml("type-errors-in-two-tables", top+"description = 1\n"+shell+"run = \"true\"\n"),
		toml("key-in-other-case", top+"\n[[step.a]]\nKind = \"shell\"\nDESCRIPTION = \"Runs a.\"\nrun = [\"true\"]\n"),
		toml("key-twice-in-other-cases", top+shell+"run = [\"true\"]\nDescription = \"Runs it.\"\n"),
		asJSON("two-nulls", `{`+jsonTop+`, "step": {"a": {`+jsonStep+`, "when": null, "cwd": null}}}`),
		asJSON("nulls-in-two-tables", `{"metadata": {"spec_version": "1.0.0", "name": "x", "description": null}, "step": {"a": {`+jsonStep+`, "when": null}}}`),
		asJSON("two-bad-steps", `{`+jsonTop+`, "step": {"a": 1, "b": "two"}}`),
		asJSON("two-huge-numbers", `{`+jsonTop+`, "step": {"a": {`+jsonStep+`, "max_loops": 1e400, "max_retries": 1e400}}}`),
		asJSON("null-and-bad-step", `{`+jsonTop+`, "step": {"a": {`+jsonStep+`, "when": null}, "b": 1}}`),
	}
}

// dumpCorpora are the folders of looprail files in the repo the dump loads
// in place, each relative to the repo's root.
var dumpCorpora = []struct {
	corpus, dir string
	deep        bool
	// only names the one file of dir the corpus takes, when it takes one.
	only string
}{
	{"agents", ".agents/looprails", false, ""},
	{"docs-examples", "docs/examples", true, ""},
	{"render", "looprail/internal/front/render/testdata/looprails", false, ""},
	{"cli-demo", "looprail/internal/cli/testdata/demo", false, ""},
	{"migrate", "looprail/internal/spec/migrate/testdata", true, ""},
	{"bench", "nix/dev/bench/fixtures", false, "medium.toml"},
}

func repoDumpCases(t *testing.T, repo string) []dumpCase {
	var out []dumpCase
	for _, c := range dumpCorpora {
		root := filepath.Join(repo, c.dir)
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() {
				if path != root && !c.deep {
					return filepath.SkipDir
				}
				return nil
			}
			ext := filepath.Ext(path)
			if ext != ".toml" && ext != ".json" || c.only != "" && d.Name() != c.only {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			rel, _ := filepath.Rel(repo, path)
			out = append(out, dumpCase{
				ID: "repo/" + filepath.ToSlash(rel), Corpus: c.corpus, Load: "repo", Path: filepath.ToSlash(rel),
				Base: filepath.ToSlash(dumpBase(rel)), JSON: ext == ".json", Text: string(data), Files: map[string]string{},
			})
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	return out
}

// dumpBase is the folder a repo file's looprail steps name their looprails
// from: the root of the repo, or of the copy of it the migrations' corpus
// holds, for a file under .agents or docs, as looprail-dev runs them, and
// the file's own folder for the rest.
func dumpBase(rel string) string {
	const corpus = "looprail/internal/spec/migrate/testdata/1.0.0/corpus/"
	root, in := "", filepath.ToSlash(rel)
	if after, ok := strings.CutPrefix(in, corpus); ok {
		root, in = strings.TrimSuffix(corpus, "/"), after
	}
	if strings.HasPrefix(in, ".agents/") || strings.HasPrefix(in, "docs/") {
		return dumpOr(root, ".")
	}
	return filepath.Dir(filepath.ToSlash(rel))
}

func dumpOr(s, or string) string {
	if s == "" {
		return or
	}
	return s
}

// dumpResult is the result of one case or text: the line it writes, once
// each try gave the same one, or every line its tries gave.
type dumpResult struct {
	head     map[string]any
	variants []string
}

func (r dumpResult) line() (string, error) {
	head := r.head
	if len(r.variants) == 1 {
		var body map[string]json.RawMessage
		if err := json.Unmarshal([]byte(r.variants[0]), &body); err != nil {
			return "", err
		}
		for k, v := range body {
			head[k] = v
		}
	} else {
		var vs []json.RawMessage
		for _, v := range r.variants {
			vs = append(vs, json.RawMessage(v))
		}
		head["unstable"] = true
		head["variants"] = vs
	}
	return dumpEncode(head)
}

// dumpTries runs try tries times, and when that gives more than one
// answer, ten times as often again, to find each answer it gives, sorted.
func dumpTries(tries int, try func() string) []string {
	seen := map[string]bool{}
	for i := 0; i < tries || (len(seen) > 1 && i < 11*tries); i++ {
		seen[try()] = true
	}
	out := make([]string, 0, len(seen))
	for v := range seen {
		out = append(out, v)
	}
	slices.Sort(out)
	return out
}

// dumpParallel runs do for each index below n, side by side.
func dumpParallel(n int, do func(i int)) {
	var wg sync.WaitGroup
	next := make(chan int)
	for range runtime.GOMAXPROCS(0) {
		wg.Go(func() {
			for i := range next {
				do(i)
			}
		})
	}
	for i := range n {
		next <- i
	}
	close(next)
	wg.Wait()
}

func dumpEach(t *testing.T, cases []dumpCase, tries int, repo string) []dumpResult {
	root := t.TempDir()
	results := make([]dumpResult, len(cases))
	failures := make([]error, len(cases))
	dumpParallel(len(cases), func(i int) {
		c := &cases[i]
		dir, err := os.MkdirTemp(root, "case-")
		if err == nil {
			err = c.write(dir)
		}
		if err != nil {
			failures[i] = err
			return
		}
		marks := dumpMarks(dir, repo)
		var reads []string
		variants := dumpTries(tries, func() string {
			dumpForgetDecodings()
			f, err := c.load(dir, repo)
			k := &dumpCanon{marks: marks}
			body := map[string]any{}
			if err != nil {
				body["errors"] = k.errors(err)
			} else {
				body["model"] = k.value(reflect.ValueOf(f))
				if reads == nil {
					reads = k.reads(f)
				}
			}
			s, err := dumpEncode(body)
			if err != nil {
				panic(err)
			}
			return s
		})
		if c.Load == "repo" {
			c.Reads = reads
		}
		results[i] = dumpResult{head: map[string]any{"id": c.ID, "corpus": c.Corpus, "input": c}, variants: variants}
		if len(variants) > 1 {
			results[i].head["cause"] = dumpCause(variants)
		}
	})
	if err := errors.Join(failures...); err != nil {
		t.Fatal(err)
	}
	return results
}

// dumpFlushes counts the calls of dumpForgetDecodings.
var dumpFlushes atomic.Uint64

// dumpForgetDecodings empties decodings, which forgets every value once a
// new key would go over its bound, by putting that many keys no file has:
// each try then decodes its files again, and a decoder's answer that
// changes with Go's map order shows.
func dumpForgetDecodings() {
	for range decodedKept {
		var sum [32]byte
		copy(sum[:], "specdump")
		binary.BigEndian.PutUint64(sum[24:], dumpFlushes.Add(1))
		decodings.Put(decodeKey{sum: sum}, nil)
	}
}

func (c dumpCase) write(dir string) error {
	for name, text := range c.Files {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			return err
		}
	}
	return nil
}

func (c dumpCase) load(dir, repo string) (*File, error) {
	switch c.Load {
	case "parse":
		path := filepath.Join(dir, c.Path)
		f, err := Parse([]byte(c.Text), Source{Path: path, Dir: filepath.Dir(path), JSON: c.JSON})
		if err == nil {
			err = f.LoadRuns(dir)
		}
		return f, err
	case "missing":
		return Load(filepath.Join(dir, c.Path))
	case "repo":
		files := NewFiles()
		f, err := files.Load(filepath.Join(repo, c.Path))
		if err == nil {
			err = files.LoadRuns(f, filepath.Join(repo, c.Base))
		}
		return f, err
	}
	return nil, fmt.Errorf("case %s: no load %q", c.ID, c.Load)
}

// dumpCause names why a case's tries differ, from the rules of its
// answers.
func dumpCause(variants []string) string {
	rules := map[string]bool{}
	models := 0
	for _, v := range variants {
		var body struct {
			Model  json.RawMessage `json:"model"`
			Errors []struct {
				Rule string `json:"rule"`
			} `json:"errors"`
			Error *struct {
				Kind string `json:"kind"`
			} `json:"error"`
			FromJSONError []struct {
				Rule string `json:"rule"`
			} `json:"from_json_error"`
		}
		if json.Unmarshal([]byte(v), &body) != nil {
			continue
		}
		if body.Model != nil {
			models++
		}
		for _, e := range append(body.Errors, body.FromJSONError...) {
			rules[e.Rule] = true
		}
		if body.Error != nil {
			rules["toml-"+body.Error.Kind] = true
		}
	}
	switch {
	case models == len(variants):
		return "the model changes with Go's map order, as when two keys that differ only in case set one field"
	case rules["toml-type"] || rules["toml-error"]:
		return "the TOML decoder stops at the first type error it meets in Go's map order, in any table"
	case rules["json-null"] || rules["json-number"] || rules["json-step-entry"]:
		return "fromJSON reports the first bad value it meets in Go's map order"
	}
	return "the answer changes between tries; read the variants"
}

type dumpMark struct{ from, to string }

// dumpMarks replaces the case's folder with <case> and the repo's root
// with <repo>, each as given and with its links resolved.
func dumpMarks(dir, repo string) []dumpMark {
	var out []dumpMark
	for _, m := range []dumpMark{{dir, "<case>"}, {repo, "<repo>"}} {
		out = append(out, m)
		if real, err := filepath.EvalSymlinks(m.from); err == nil && real != m.from {
			out = append(out, dumpMark{real, m.to})
		}
	}
	return out
}

// dumpPlatformText is the text of the operating system and of
// encoding/json that internal/docgen/specdoc replaces in the spec's
// examples, with what it puts in its place.
var dumpPlatformText = []struct {
	re   *regexp.Regexp
	with string
}{
	{regexp.MustCompile(strings.Join([]string{
		regexp.QuoteMeta(syscall.ENOENT.Error()), regexp.QuoteMeta(syscall.ENOTDIR.Error()),
		regexp.QuoteMeta(syscall.EISDIR.Error()), regexp.QuoteMeta(syscall.EACCES.Error()),
	}, "|")), "<the system's error>"},
	{regexp.MustCompile(`(json: cannot unmarshal|invalid character|unexpected end of JSON input)[^\n]*`), "<the JSON decoder's error>"},
}

// dumpCanon turns what a load gives into the values the dump writes:
// objects keyed by each exported field's name in snake case, lists in
// order, and every path under the case's folder or the repo marked.
type dumpCanon struct {
	marks []dumpMark
	stack []uintptr
}

// dumpOmit is a value the dump leaves out, such as a func.
type dumpOmit struct{}

var (
	dumpSchemaType = reflect.TypeFor[schema.Schema]()
	dumpRefType    = reflect.TypeFor[tmpl.Ref]()
	dumpFileType   = reflect.TypeFor[File]()
	dumpStepType   = reflect.TypeFor[Step]()
	dumpTextType   = reflect.TypeFor[encoding.TextMarshaler]()
)

func (k *dumpCanon) str(s string) string {
	for _, m := range k.marks {
		s = strings.ReplaceAll(s, m.from, m.to)
	}
	return s
}

func (k *dumpCanon) msg(s string) string {
	s = k.str(s)
	for _, p := range dumpPlatformText {
		s = p.re.ReplaceAllLiteralString(s, p.with)
	}
	return s
}

func (k *dumpCanon) errors(err error) []any {
	var errs Errors
	if !errors.As(err, &errs) {
		errs = Errors{{Msg: err.Error()}}
	}
	return k.errorList(errs)
}

func (k *dumpCanon) errorList(errs Errors) []any {
	out := []any{}
	for _, fe := range errs {
		out = append(out, map[string]any{
			"field": k.str(fe.Field), "rule": fe.Rule, "msg": k.msg(fe.Msg),
			"looprail": k.str(fe.Looprail), "nested": k.errorList(fe.Nested),
		})
	}
	return out
}

// reads lists what f read besides itself: its briefs and script files and
// the looprails it runs, marked.
func (k *dumpCanon) reads(f *File) []string {
	out := []string{}
	for _, m := range []map[string]string{f.Briefs(), f.Scripts()} {
		for p := range m {
			out = append(out, k.str(p))
		}
	}
	for p := range f.Files() {
		out = append(out, p)
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func (k *dumpCanon) value(v reflect.Value) any {
	if !v.IsValid() {
		return nil
	}
	t := v.Type()
	switch {
	case t == primitiveType || t.Kind() == reflect.Func || t.Kind() == reflect.Chan:
		return dumpOmit{}
	case t == dumpRefType:
		return k.str(v.Interface().(tmpl.Ref).String())
	}
	switch t.Kind() {
	case reflect.Pointer:
		if v.IsNil() {
			return nil
		}
		if t.Elem() == dumpSchemaType {
			s := v.Interface().(*schema.Schema)
			if b, ok := s.IsBool(); ok {
				return b
			}
			return k.value(reflect.ValueOf(s.Table()))
		}
		p := v.Pointer()
		if slices.Contains(k.stack, p) {
			return "$cycle"
		}
		k.stack = append(k.stack, p)
		defer func() { k.stack = k.stack[:len(k.stack)-1] }()
		return k.value(v.Elem())
	case reflect.Interface:
		if v.IsNil() {
			return nil
		}
		out := k.value(v.Elem())
		if m, ok := out.(map[string]any); ok && v.Elem().Kind() == reflect.Struct {
			m["$type"] = v.Elem().Type().String()
		}
		return out
	}
	if t.Implements(dumpTextType) {
		b, err := v.Interface().(encoding.TextMarshaler).MarshalText()
		if err != nil {
			return "$error: " + err.Error()
		}
		return k.str(string(b))
	}
	switch t.Kind() {
	case reflect.Struct:
		m := map[string]any{}
		k.fields(v, m)
		if v.CanAddr() {
			switch t {
			case dumpFileType:
				k.fileExtras(v.Addr().Interface().(*File), m)
			case dumpStepType:
				refs := []any{}
				for _, r := range v.Addr().Interface().(*Step).Refs() {
					refs = append(refs, k.str(r.String()))
				}
				m["refs"] = refs
			}
		}
		return m
	case reflect.Slice, reflect.Array:
		out := []any{}
		for i := range v.Len() {
			if e := k.value(v.Index(i)); e != (dumpOmit{}) {
				out = append(out, e)
			}
		}
		return out
	case reflect.Map:
		m := map[string]any{}
		for it := v.MapRange(); it.Next(); {
			if e := k.value(it.Value()); e != (dumpOmit{}) {
				m[k.str(fmt.Sprint(it.Key().Interface()))] = e
			}
		}
		return m
	case reflect.String:
		return k.str(v.String())
	case reflect.Bool:
		return v.Bool()
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return v.Int()
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return v.Uint()
	case reflect.Float32, reflect.Float64:
		f := v.Float()
		if math.IsNaN(f) || math.IsInf(f, 0) {
			return strconv.FormatFloat(f, 'g', -1, 64)
		}
		return f
	}
	return "$unknown: " + t.String()
}

func (k *dumpCanon) fields(v reflect.Value, m map[string]any) {
	t := v.Type()
	for i := range t.NumField() {
		sf := t.Field(i)
		if !sf.IsExported() {
			continue
		}
		if sf.Anonymous && sf.Type.Kind() == reflect.Struct {
			k.fields(v.Field(i), m)
			continue
		}
		if e := k.value(v.Field(i)); e != (dumpOmit{}) {
			m[dumpSnake(sf.Name)] = e
		}
	}
}

// fileExtras adds what a File holds that only its methods and unexported
// fields show: the briefs, script files and looprails it read, the
// deprecated fields it sets, and every field it sets, with its place.
func (k *dumpCanon) fileExtras(f *File, m map[string]any) {
	for _, key := range []string{"briefs", "scripts", "files", "deprecations", "fields"} {
		if _, ok := m[key]; ok {
			panic("File has a field " + key + ", which the dump writes for a method")
		}
	}
	m["briefs"] = k.value(reflect.ValueOf(f.Briefs()))
	m["scripts"] = k.value(reflect.ValueOf(f.Scripts()))
	m["files"] = k.value(reflect.ValueOf(f.Files()))
	deps := []any{}
	for _, d := range f.Deprecations() {
		deps = append(deps, d.String())
	}
	m["deprecations"] = deps
	uses := []any{}
	for _, u := range f.fields {
		uses = append(uses, []any{k.str(u.field), u.place})
	}
	m["fields"] = uses
}

// dumpSnake is a Go field's name in snake case: SpecVersion is
// spec_version and MCPServer mcp_server.
func dumpSnake(name string) string {
	r := []rune(name)
	var b strings.Builder
	for i, c := range r {
		if i > 0 && unicode.IsUpper(c) && (unicode.IsLower(r[i-1]) || unicode.IsDigit(r[i-1]) || i+1 < len(r) && unicode.IsLower(r[i+1])) {
			b.WriteByte('_')
		}
		b.WriteRune(unicode.ToLower(c))
	}
	return b.String()
}

// dumpText is one text the TOML layer decodes: a case's own, or a looprail
// among its files.
type dumpText struct {
	id   string
	text string
	json bool
}

func (c dumpCase) texts(repo string) []dumpText {
	var out []dumpText
	if c.Load != "missing" {
		out = append(out, dumpText{id: c.ID, text: c.Text, json: c.JSON})
	}
	for _, name := range sortedKeys(c.Files) {
		if ext := filepath.Ext(name); ext == ".toml" || ext == ".json" {
			out = append(out, dumpText{id: c.ID + "#" + name, text: c.Files[name], json: ext == ".json"})
		}
	}
	return out
}

func dumpTexts(t *testing.T, texts []dumpText, tries int) []dumpResult {
	results := make([]dumpResult, len(texts))
	dumpParallel(len(texts), func(i int) {
		x := texts[i]
		variants := dumpTries(tries, func() string {
			s, err := dumpEncode(dumpTOMLLayer(x.text, x.json))
			if err != nil {
				panic(err)
			}
			return s
		})
		results[i] = dumpResult{head: map[string]any{"id": x.id, "json": x.json, "text": x.text}, variants: variants}
		if len(variants) > 1 {
			results[i].head["cause"] = dumpCause(variants)
		}
	})
	return results
}

// dumpTOMLLayer is what the decoder makes of a file's text, as decode
// reads it: for a JSON file, the TOML text fromJSON writes, then the keys
// toml.Decode finds into the raw file, in order, with their TOML types,
// and the keys neither it nor decodeInputs decoded, or the error either
// fails with.
func dumpTOMLLayer(text string, asJSON bool) map[string]any {
	k := &dumpCanon{}
	out := map[string]any{}
	if asJSON {
		converted, _, err := fromJSON([]byte(text))
		if err != nil {
			out["from_json_error"] = k.errors(err)
			return out
		}
		out["from_json"] = converted
		text = converted
	}
	var raw rawFile
	md, err := toml.Decode(text, &raw)
	var pe toml.ParseError
	if err == nil || !errors.As(err, &pe) {
		keys := []any{}
		for _, key := range md.Keys() {
			keys = append(keys, map[string]any{"key": []string(key), "type": md.Type(key...)})
		}
		out["keys"] = keys
	}
	if err != nil {
		out["error"] = dumpTOMLError(err)
		var only struct {
			Metadata rawMetadata `toml:"metadata"`
		}
		mmd, merr := toml.Decode(text, &only)
		if merr != nil {
			out["metadata_only_error"] = dumpTOMLError(merr)
		} else {
			out["metadata_only"] = map[string]any{"defined": mmd.IsDefined("metadata"), "spec_version": only.Metadata.SpecVersion}
		}
		return out
	}
	if err := decodeInputs(md, &raw); err != nil {
		out["inputs_error"] = dumpTOMLError(err)
		return out
	}
	undecoded := []any{}
	for _, key := range md.Undecoded() {
		undecoded = append(undecoded, []string(key))
	}
	out["undecoded"] = undecoded
	out["metadata"] = md.IsDefined("metadata")
	return out
}

func dumpTOMLError(err error) map[string]any {
	out := map[string]any{"kind": "type", "text": err.Error()}
	var pe toml.ParseError
	if errors.As(err, &pe) {
		out["kind"] = "parse"
		out["message"] = pe.Message
		out["usage"] = pe.Usage
		out["last_key"] = pe.LastKey
		out["line"] = pe.Position.Line
		out["col"] = pe.Position.Col
		out["start"] = pe.Position.Start
		out["len"] = pe.Position.Len
	}
	return out
}

// dumpFieldTable is the field table the loader derives from the raw
// file's struct tags: each table, keyed as placeTables keys it, with its
// TOML keys in field order, and the tables beside it that since.go,
// deprecated.go and validate.go keep.
func dumpFieldTable() map[string]any {
	tables := map[string]any{}
	var walk func(t reflect.Type, table string)
	walk = func(t reflect.Type, table string) {
		t = structOf(t)
		name := dumpOr(table, "file")
		if _, ok := tables[name]; ok {
			return
		}
		entry := map[string]any{"go_type": t.String()}
		tables[name] = entry
		fields := []any{}
		var subs []func()
		for i := range t.NumField() {
			sf := t.Field(i)
			key, _, _ := strings.Cut(sf.Tag.Get("toml"), ",")
			if !sf.IsExported() || key == "" || key == "-" {
				continue
			}
			place := placeIn(table, key)
			ft := FieldType(sf)
			field := map[string]any{
				"key": key, "go_field": sf.Name, "go_type": sf.Type.String(), "shape": dumpShape(ft),
				"place": place, "removed": sf.Tag.Get("removed") != "", "since": nil,
				"unmarshaler": reflect.PointerTo(dumpDeref(ft)).Implements(reflect.TypeFor[toml.Unmarshaler]()),
			}
			if s, ok := SinceTable[place]; ok {
				field["since"] = map[string]any{"version": s.Version, "lrp": s.LRP}
			}
			elem := dumpDeref(ft)
			if elem.Kind() == reflect.Map {
				elem = dumpDeref(elem.Elem())
			}
			if sub := subTable(table, place); sf.Tag.Get("removed") == "" && sub != "" && structOf(elem).Kind() == reflect.Struct {
				field["table"] = sub
				subs = append(subs, func() { walk(elem, sub) })
			}
			fields = append(fields, field)
		}
		entry["fields"] = fields
		for _, s := range subs {
			s()
		}
	}
	walk(Schema(), "")
	k := &dumpCanon{}
	return map[string]any{
		"tables":        tables,
		"places":        Places(),
		"place_tables":  placeTables,
		"since":         k.value(reflect.ValueOf(SinceTable)),
		"deprecated":    k.value(reflect.ValueOf(DeprecatedTable)),
		"kinds":         Kinds,
		"kind_fields":   KindFields,
		"metadata_keys": metadataKeys,
		"config_keys":   configKeys,
		"tmpdir_keys":   tmpdirKeys,
	}
}

func dumpDeref(t reflect.Type) reflect.Type {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	return t
}

// dumpShape names the shape of the value a field holds: string, bool, int,
// whole-number (an Int), float, any, table, list<…> or map<…>.
func dumpShape(t reflect.Type) string {
	t = dumpDeref(t)
	switch t.Kind() {
	case reflect.Slice, reflect.Array:
		return "list<" + dumpShape(t.Elem()) + ">"
	case reflect.Map:
		return "map<" + dumpShape(t.Elem()) + ">"
	case reflect.Interface:
		return "any"
	case reflect.Struct:
		return "table"
	case reflect.Int, reflect.Int64:
		if t == reflect.TypeFor[Int]() {
			return "whole-number"
		}
		return "int"
	case reflect.Float64:
		return "float"
	}
	return t.Kind().String()
}

func dumpEncode(v any) (string, error) {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return "", err
	}
	return strings.TrimSuffix(b.String(), "\n"), nil
}

func writeDumpLines(t *testing.T, path string, results []dumpResult) {
	var b strings.Builder
	for _, r := range results {
		line, err := r.line()
		if err != nil {
			t.Fatal(err)
		}
		b.WriteString(line + "\n")
	}
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
}

func writeDumpJSON(t *testing.T, path string, v any) {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
}
