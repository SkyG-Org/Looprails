// This file is not part of any Go package of the repo. The Blood tests of
// internal/spec/migrate lay it into looprail/internal/spec/migrate with go
// test -overlay, so it reads Go's package from the inside, and run
//
//	go test -count=1 -overlay <overlay.json> -run '^TestBloodDump$' ./internal/spec/migrate/ -args <dir>
//
// in looprail/. It writes <dir>/cases.jsonl: one case a line, each a file's
// name and text, with what Go's migrate makes of it. The texts are every
// file of the package's testdata, every TOML and JSON block of the
// migration guides, the repo's looprails as they are and rewritten to each
// older spec version, and variants generated from them with a fixed seed:
// comments in every position, CRLF, odd indentation, quoted keys, blank
// lines, trailing spaces, no final newline and a byte order mark.
//
// For each it gives the scan, each node with the lines and spans of its
// defs, the migration from the file's version to this looprail's, each fix
// run alone, and a sequence of generated edits, each with its error and the
// SHA-256 of the text it leaves.
package migrate

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"math/rand"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

type dumpChange struct {
	Fix  string `json:"fix"`
	Key  string `json:"key"`
	Line int    `json:"line"`
	Note string `json:"note"`
}

type dumpRun struct {
	To      string       `json:"to,omitempty"`
	Fix     string       `json:"fix,omitempty"`
	Text    string       `json:"text,omitempty"`
	Hash    string       `json:"hash"`
	Changes []dumpChange `json:"changes"`
	ByHand  []dumpChange `json:"by_hand"`
	Error   string       `json:"error"`
	Diff    string       `json:"diff,omitempty"`
}

type dumpOp struct {
	Op    string `json:"op"`
	Key   []any  `json:"key"`
	Value any    `json:"value,omitempty"`
	Name  string `json:"name,omitempty"`
	Error string `json:"error"`
	Hash  string `json:"hash"`
}

type dumpCase struct {
	ID         string    `json:"id"`
	Name       string    `json:"name"`
	Src        string    `json:"src"`
	ParseError string    `json:"parse_error"`
	Scan       []string  `json:"scan"`
	Sections   []int     `json:"sections"`
	Migrate    *dumpRun  `json:"migrate"`
	Fixes      []dumpRun `json:"fixes"`
	Ops        []dumpOp  `json:"ops"`
}

func hashOf(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func dumpChanges(cs []Change) []dumpChange {
	out := []dumpChange{}
	for _, c := range cs {
		out = append(out, dumpChange{c.Fix, c.Key, c.Line, c.Note})
	}
	return out
}

// scanLines writes each node of d, depth first, with its defs.
func scanLines(d *Doc) []string {
	var out []string
	var walk func(n *node, p Key)
	walk = func(n *node, p Key) {
		var b strings.Builder
		fmt.Fprintf(&b, "%s|%d|%v|%d", p, n.index, n.aot, d.Line(p))
		for _, df := range n.defs {
			fmt.Fprintf(&b, " [%d %d,%d %d,%d %d,%d", df.kind, df.seg.start, df.seg.end, df.line.start, df.line.end, df.val.start, df.val.end)
			if df.in != nil {
				fmt.Fprintf(&b, " in %d,%d item %d", df.in.open, df.in.close, df.item)
			}
			if df.list != nil {
				fmt.Fprintf(&b, " list %d,%d,%v:", df.list.open, df.list.close, df.list.table)
				for _, it := range df.list.items {
					fmt.Fprintf(&b, " %d,%d,%d", it.start, it.end, it.comma)
				}
			}
			if df.sec != nil {
				fmt.Fprintf(&b, " sec %d,%d", df.sec.start, df.sec.content)
			}
			b.WriteString("]")
		}
		out = append(out, b.String())
		for _, c := range n.children {
			if c.index >= 0 {
				walk(c, p.Add(c.index))
			} else {
				walk(c, p.Add(c.key))
			}
		}
	}
	walk(d.root, Key{})
	return out
}

func runChain(name, src string, chain []Migrator) dumpRun {
	d, err := Parse(name, []byte(src))
	if err != nil {
		return dumpRun{Error: "parse: " + err.Error()}
	}
	changes, byHand, err := Run(d, chain)
	r := dumpRun{Text: d.String(), Hash: hashOf(d.String()), Changes: dumpChanges(changes), ByHand: dumpChanges(byHand)}
	if err != nil {
		r.Error = err.Error()
	}
	return r
}

// paths lists the key of each node of d, and a key one past each.
func paths(d *Doc) []Key {
	var out []Key
	var walk func(n *node, p Key)
	walk = func(n *node, p Key) {
		out = append(out, p)
		elems := 0
		for _, c := range n.children {
			if c.index >= 0 {
				elems++
				walk(c, p.Add(c.index))
			} else {
				walk(c, p.Add(c.key))
			}
		}
		if n.aot || elems > 0 {
			out = append(out, p.Add(elems))
		}
		out = append(out, p.Add("added"))
	}
	walk(d.root, Key{})
	return out
}

// value is a generated value and its tagged JSON form, which the Blood
// test reads back.
func genValue(r *rand.Rand, depth int) (any, any) {
	switch k := r.Intn(9); {
	case k == 0:
		s := []string{"x", "with \"quotes\"", "tab\there", "ünï", "a\\b", "<&>", " ", ""}[r.Intn(8)]
		return s, map[string]any{"t": "str", "v": s}
	case k == 1:
		n := int64(r.Intn(2000) - 1000)
		return n, map[string]any{"t": "int", "v": n}
	case k == 2:
		f := []float64{1.5, 0.25, 1e21, 1e-7, 3, -2.5, 100000000}[r.Intn(7)]
		return f, map[string]any{"t": "float", "v": strconv.FormatFloat(f, 'g', -1, 64)}
	case k == 3:
		b := r.Intn(2) == 0
		return b, map[string]any{"t": "bool", "v": b}
	case k <= 5 && depth < 2:
		var items []any
		var tagged []any
		for range r.Intn(3) {
			v, t := genValue(r, depth+1)
			items = append(items, v)
			tagged = append(tagged, t)
		}
		if items == nil {
			return []any{}, map[string]any{"t": "list", "v": []any{}}
		}
		return items, map[string]any{"t": "list", "v": tagged}
	case depth < 2:
		t := Table{}
		var tagged []any
		for i := range r.Intn(3) {
			k := []string{"type", "a", "with space", "b-c", "ü"}[(i+r.Intn(5))%5]
			if slices.ContainsFunc(t, func(kv KV) bool { return kv.Key == k }) {
				continue
			}
			v, tv := genValue(r, depth+1)
			t = append(t, KV{Key: k, Value: v})
			tagged = append(tagged, []any{k, tv})
		}
		if tagged == nil {
			tagged = []any{}
		}
		return t, map[string]any{"t": "table", "v": tagged}
	}
	return "s", map[string]any{"t": "str", "v": "s"}
}

func keyJSON(p Key) []any {
	out := []any{}
	for _, s := range p {
		out = append(out, s)
	}
	return out
}

func genOps(name, src string, seed int64) []dumpOp {
	d, err := Parse(name, []byte(src))
	if err != nil {
		return nil
	}
	r := rand.New(rand.NewSource(seed))
	var out []dumpOp
	for range 8 {
		ps := paths(d)
		p := ps[r.Intn(len(ps))]
		op := dumpOp{Key: keyJSON(p)}
		err := applyOp(d, r, p, &op)
		_ = d.takeErr()
		if err != nil {
			op.Error = err.Error()
		}
		op.Hash = hashOf(d.String())
		out = append(out, op)
	}
	return out
}

// applyOp makes one generated edit of d at p. Go panics on a rename of the
// top of the file, which has no parent; that is an error here.
func applyOp(d *Doc, r *rand.Rand, p Key, op *dumpOp) (err error) {
	defer func() {
		if recover() != nil {
			err = errors.New("panic")
		}
	}()
	switch r.Intn(5) {
	case 0, 1:
		v, t := genValue(r, 0)
		op.Op, op.Value = "set", t
		err = d.Set(p, v)
	case 2:
		op.Op = "remove"
		err = d.Remove(p)
	case 3:
		op.Op = "rename"
		op.Name = []string{"renamed", "with space", "x"}[r.Intn(3)]
		err = d.Rename(p, op.Name)
	default:
		op.Op = "insert_table"
		err = d.InsertTable(p)
	}
	return err
}

func dumpOne(id, name, src string, seed int64) dumpCase {
	c := dumpCase{ID: id, Name: name, Src: src, Scan: []string{}, Sections: []int{}, Fixes: []dumpRun{}, Ops: []dumpOp{}}
	d, err := Parse(name, []byte(src))
	if err != nil {
		c.ParseError = err.Error()
		return c
	}
	c.Scan = scanLines(d)
	for _, s := range d.sections {
		c.Sections = append(c.Sections, s.start)
	}
	chain := Migrators()
	if from, ok := d.GetString(specVersionKey); ok {
		if _, err := spec.ParseVersion(from); err == nil {
			if ch, err := Path(from, spec.Version); err == nil {
				chain = ch
			}
		}
	}
	m := runChain(name, src, chain)
	m.Diff = unifiedDiff(name, src, m.Text)
	c.Migrate = &m
	for _, mg := range Migrators() {
		for _, f := range mg.Fixes {
			r := runChain(name, src, []Migrator{{To: mg.To, Fixes: []Fix{f}}})
			r.To, r.Fix, r.Text = mg.To, f.ID, ""
			c.Fixes = append(c.Fixes, r)
		}
	}
	c.Ops = genOps(name, src, seed)
	return c
}

type seedText struct{ id, name, src string }

func readSeeds(t *testing.T, root string) []seedText {
	var out []seedText
	add := func(id, name string, data []byte) {
		out = append(out, seedText{id, name, string(data)})
	}
	// Every file of this package's testdata.
	err := filepath.WalkDir("testdata", func(path string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		add("testdata/"+strings.TrimPrefix(path, "testdata/"), filepath.Base(path), data)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	// Every TOML and JSON block of the migration guides.
	block := regexp.MustCompile("(?s)```(toml|json)\n(.*?)```")
	guides, _ := filepath.Glob(filepath.Join(root, "looprail/lrp/migrations/*.md"))
	slices.Sort(guides)
	for _, g := range guides {
		data, err := os.ReadFile(g)
		if err != nil {
			t.Fatal(err)
		}
		for i, m := range block.FindAllSubmatch(data, -1) {
			add(fmt.Sprintf("guide/%s/%d", filepath.Base(g), i), "block."+string(m[1]), m[2])
		}
	}
	// The repo's looprails, as they are and at each older version.
	version := regexp.MustCompile(`(spec_version"?\s*[=:]\s*")[^"]*(")`)
	for _, dir := range []string{".agents/looprails", "docs/examples", "looprail/internal/cli/testdata", "looprail/internal/front/render/testdata", "looprail/internal/front/web/testdata"} {
		_ = filepath.WalkDir(filepath.Join(root, dir), func(path string, e fs.DirEntry, err error) error {
			if err != nil || e.IsDir() {
				return nil
			}
			ext := filepath.Ext(path)
			if ext != ".toml" && ext != ".json" {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil || !bytes.Contains(data, []byte("spec_version")) {
				return nil
			}
			rel, _ := filepath.Rel(root, path)
			add("repo/"+rel, filepath.Base(path), data)
			for _, v := range []string{"0.10.0", "1.0.0"} {
				add("repo/"+rel+"@"+v, filepath.Base(path), version.ReplaceAll(data, []byte("${1}"+v+"${2}")))
			}
			return nil
		})
	}
	return out
}

// templates are 0.x and 1.0.0 files written to reach what the fixes
// rewrite in each of TOML's shapes: sections, inline tables, dotted keys,
// quoted keys, multi-line strings and arrays of tables.
var templates = []seedText{
	{"template/shapes", "shapes.toml", `[metadata]
spec_version = "0.10.0"
name = "shapes"
description = """
Many
shapes."""

[inputs.static]
"issue" = { type = "int", description = 'The issue.', min = 1, max = 99 }
title.type = "string"
title.min_length = 1
title.description = "A title."

[inputs.static.kind]
type = "enum"
values = ["a", "b"]

[state.items]
type = "list"
description = "Items."
items = { name = { type = "string", description = "Its name." }, n = { type = "int" } }

[state.flag]
type = "bool"

[[step.code]]
kind = "agent"
description = "Codes."
agent = { provider = "claude", model = "opus" }
prompt = '''
Do it.
'''

[step.code.outputs]
done = { type = "bool" }

[[step.check]]
kind = "shell"
description = "Checks."
run = [
  "echo flag=1 >> $LOOPRAIL_STATE_UPDATES", # sets it
  "echo done",
]
outputs.ok.type = "bool"
outputs.ok.description = "OK."

[[step.check.override]]
match = { item = "x" }
agent.provider = "codex"

[step.review]
kind = "agent"
description = "Reviews."
prompt = "Review."

[step.review.agent]
command = ["my-acp", "--flag"]
model = "m"

[operator]
agent = { provider = "claude" }

[agents.old]
lifetime = "step"

[[agents.old.llm]]
command = ["acp"]
endpoint = "http://x"
auth_env = "K"

[[agents.old.llm]]
provider = "openai"
model = "gpt"
`},
	{"template/jev", "jev.toml", `[metadata]
spec_version = "1.0.0"
name = "jev"

[decision-models.a]
llm = [
  { provider = "jev" },
  { provider = "jev", model = "jev-2" }, # pinned
]

[[decision-models.b.llm]]
provider = "jev"

[limits.decision-model]
jev = 2

[[step.d]]
kind = "decision-model"
description = "Decides."
decision-model = { name = "a" }
state = "s"
`},
	{"template/json", "shapes.json", `{
  "metadata": {"spec_version": "0.10.0", "name": "j", "description": "J."},
  "inputs": {"static": {"n": {"type": "int", "min": 0, "description": "N."}}},
  "state": {
    "list": {"type": "list", "items": {"a": {"type": "string"}}},
    "e": {"type": "enum", "values": ["x", "y"]}
  },
  "step": {
    "a": [{"kind": "agent", "description": "A.", "agent": {"provider": "claude", "model": "opus"}, "prompt": "P."}],
    "b": {"kind": "shell", "description": "B.", "run": ["echo e=x >> $LOOPRAIL_STATE_UPDATES"], "outputs": {"ok": {"type": "bool"}}}
  },
  "operator": {"agent": {"command": ["acp"]}},
  "agents": {"x": {"lifetime": "step", "llm": [{"command": ["c"], "endpoint": "e", "auth_env": "k"}]}}
}
`},
	{"template/weird", "weird.toml", `# A file of odd layout.
"metadata" . 'spec_version' = "0.10.0"   # dotted and quoted
metadata.name = 'weird'

[ inputs . static ]
a = {
  type = "string", # a type
  description = "A.",
  min_length = 1,
}
b = { type = "list", items = { x = { type = "float", min = 0.5 }, "y z" = { type = "bool" } } } # trailing

[ "state" ]
s = { type = "enum", values = [
  "one", # first
  "two"
  , "three",
] }

[[ step . "do it" ]]
kind = "shell"
description = """Does it,
over lines."""
run = [ 'echo s=one >> "$LOOPRAIL_STATE_UPDATES"' ]
state_update.set.s = "outputs.v"

  [step."do it".outputs]
  v = { type = "bool" }

[[step."do it"]]
kind = "agent"
description = "Again."
prompt = "P."
agent.provider = "claude"
agent.model = "opus"

[[step.other]]
kind = "agent"
description = "Other."
prompt = "P."

[step.other.agent]
provider = "claude"
model = "opus"

[[step.other.override]]
match = {}
agent = { command = [
  "acp",
] }
`},
	{"template/empty", "empty.toml", `[metadata]
spec_version = "0.10.0"
`},
	{"template/flat", "flat.toml", `metadata.spec_version = "0.10.0"
metadata.name = "flat"
state.s.type = "int"
state.s.items = {}
`},
}

// probes are texts one reader reads and the other refuses, each named for
// the difference it shows.
func probes() []seedText {
	head := "[metadata]\nspec_version = \"0.10.0\"\nname = \"p\"\n\n"
	deep := strings.Repeat("[", 65) + strings.Repeat("]", 65)
	jdeep := strings.Repeat("[", 130) + strings.Repeat("]", 130)
	return []seedText{
		{"probe/bom", "bom.toml", "\xef\xbb\xbf" + head + "[state.s]\ntype = \"int\"\n"},
		{"probe/inline-extended", "inline.toml", head + "[state]\ns = { type = \"int\" }\ns.description = \"S.\"\n"},
		{"probe/table-twice", "twice.toml", head + "[state.s]\ntype = \"int\"\n\n[state]\ns.description = \"S.\"\n\n[state.s]\nmin = 1\n"},
		{"probe/dotted-over-value", "dotted.toml", head + "[state.s]\na.b.c = 1\na.b = 2\n"},
		{"probe/value-65-deep", "deep.toml", head + "[state.s]\ntype = \"list\"\ndefault = " + deep + "\n"},
		{"probe/json-129-deep", "deep.json", `{"metadata": {"spec_version": "0.10.0"}, "state": {"s": {"type": "list", "default": ` + jdeep + `}}}`},
		{"probe/json-after-object", "after.json", `{"metadata": {"spec_version": "0.10.0"}} ]`},
		{"probe/json-key-twice", "twice.json", `{"metadata": {"spec_version": "0.10.0", "spec_version": "0.10.0"}, "state": {"s": {"type": "int"}, "s": {"type": "bool"}}}`},
	}
}

// variants makes generated variants of a seed text with r.
func variants(s seedText, r *rand.Rand, n int) []seedText {
	var out []seedText
	isJSON := strings.HasSuffix(s.name, ".json")
	for i := range n {
		src := s.src
		var did []string
		for range 1 + r.Intn(3) {
			lines := strings.SplitAfter(src, "\n")
			k := r.Intn(11)
			if isJSON && k <= 3 {
				k = 4 + r.Intn(7)
			}
			switch k {
			case 0: // a comment at the end of a line
				j := r.Intn(len(lines))
				if l := strings.TrimRight(lines[j], "\r\n"); l != "" {
					lines[j] = l + " # note" + lines[j][len(l):]
				}
				did = append(did, "end-comment")
			case 1: // a comment on a line of its own
				j := r.Intn(len(lines))
				lines[j] = "# own line\n" + lines[j]
				did = append(did, "own-comment")
			case 2: // an indented line
				j := r.Intn(len(lines))
				lines[j] = []string{"  ", "\t", "    "}[r.Intn(3)] + lines[j]
				did = append(did, "indent")
			case 3: // a quoted key
				j := r.Intn(len(lines))
				if m := regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_-]*)( *=)`).FindStringSubmatchIndex(lines[j]); m != nil {
					lines[j] = `"` + lines[j][:m[3]] + `"` + lines[j][m[3]:]
				}
				did = append(did, "quoted-key")
			case 4: // CRLF
				src = strings.ReplaceAll(strings.ReplaceAll(strings.Join(lines, ""), "\r\n", "\n"), "\n", "\r\n")
				lines = []string{src}
				did = append(did, "crlf")
			case 5: // trailing spaces
				j := r.Intn(len(lines))
				if l := strings.TrimRight(lines[j], "\r\n"); l != "" {
					lines[j] = l + "   " + lines[j][len(l):]
				}
				did = append(did, "trailing")
			case 6: // no final newline
				src = strings.TrimRight(strings.Join(lines, ""), "\r\n")
				lines = []string{src}
				did = append(did, "no-final-newline")
			case 7: // a byte order mark, now and then
				if r.Intn(4) == 0 || isJSON {
					lines[0] = "\xef\xbb\xbf" + lines[0]
					did = append(did, "bom")
				} else {
					j := r.Intn(len(lines))
					lines[j] = "#\n" + lines[j]
					did = append(did, "empty-comment")
				}
			case 8: // blank lines
				j := r.Intn(len(lines))
				lines[j] = "\n\n" + lines[j]
				did = append(did, "blank")
			case 9: // tabs for indentation
				for j := range lines {
					lines[j] = strings.Replace(lines[j], "  ", "\t", 1)
				}
				did = append(did, "tabs")
			default: // one line, for JSON, or wider spacing
				if isJSON {
					src = regexp.MustCompile(`\r?\n\s*`).ReplaceAllString(strings.Join(lines, ""), "")
					lines = []string{src}
					did = append(did, "one-line")
				} else {
					for j := range lines {
						lines[j] = strings.Replace(lines[j], " = ", "   =   ", 1)
					}
					did = append(did, "wide")
				}
			}
			src = strings.Join(lines, "")
		}
		out = append(out, seedText{fmt.Sprintf("%s~%d:%s", s.id, i, strings.Join(did, "+")), s.name, src})
	}
	return out
}

type dumpFile struct {
	Path    string       `json:"path"`
	From    string       `json:"from"`
	Status  string       `json:"status"`
	To      string       `json:"to"`
	Hops    []string     `json:"hops"`
	RunBy   []RunBy      `json:"run_by"`
	Changes []dumpChange `json:"changes"`
	ByHand  []dumpChange `json:"by_hand"`
	Error   string       `json:"error"`
	Hash    string       `json:"hash"`
	Diff    string       `json:"diff"`
	Reason  string       `json:"reason"`
	// Loads is what fails when the migrated file loads, and LoadRules the
	// rule each breaks.
	Loads     []string `json:"loads"`
	LoadRules []string `json:"load_rules"`
}

// loadRules is the rule each of f's load errors breaks, as loadErrors
// loads the file.
func loadRules(f File) []string {
	if len(f.Loads) == 0 {
		return nil
	}
	d, err := Parse(f.Path, []byte(f.After))
	if err != nil {
		return nil
	}
	_, err = spec.Parse(d.Bytes(), spec.Source{Path: f.Path, Dir: filepath.Dir(f.Path), JSON: d.JSON()})
	var errs spec.Errors
	if !errors.As(err, &errs) {
		return []string{""}
	}
	var out []string
	for _, e := range errs {
		out = append(out, e.Rule)
	}
	return out
}

type dumpPlan struct {
	Target    string            `json:"target"`
	Base      string            `json:"base"`
	To        string            `json:"to"`
	Error     string            `json:"error"`
	Files     []dumpFile        `json:"files"`
	StepPaths map[string]string `json:"step_paths"`
	Reaches   string            `json:"reaches"`
	Older     bool              `json:"older_major"`
}

// dumpPlans plans the folders and files the package's tests plan, and the
// repo's looprail folders, each toward 1.0.0 and toward this looprail's
// version, from absolute paths.
func dumpPlans(t *testing.T, root string) []dumpPlan {
	corpus := "testdata/1.0.0/corpus"
	type target struct{ target, base string }
	targets := []target{
		{corpus + "/.agents/looprails", corpus},
		{corpus + "/docs/examples", corpus},
		{corpus + "/looprail/internal/cli/testdata/code-loop", corpus + "/looprail/internal/cli/testdata/code-loop"},
		{corpus + "/looprail/internal/cli/testdata/demo", corpus + "/looprail/internal/cli/testdata/demo"},
		{corpus + "/looprail/internal/front/render/testdata/looprails", corpus + "/looprail/internal/front/render/testdata/looprails"},
		{corpus + "/looprail/internal/cli/testdata/demo/demo.toml", corpus + "/looprail/internal/cli/testdata/demo"},
		{"testdata/1.1.0", "testdata"},
		{"testdata/json/review.json", "testdata"},
		{"testdata/nothing.toml", "testdata"},
		{root + "/.agents/looprails", root},
		{root + "/docs/examples", root},
		{root + "/looprail/internal/cli/testdata/demo", root + "/looprail/internal/cli/testdata/demo"},
	}
	var out []dumpPlan
	for _, tg := range targets {
		for _, to := range []string{"1.0.0", ""} {
			target, _ := filepath.Abs(tg.target)
			base, _ := filepath.Abs(tg.base)
			p := dumpPlan{Target: target, Base: base, To: to, Files: []dumpFile{}, StepPaths: map[string]string{}}
			r, err := Plan(target, Options{To: to, Base: base})
			if err != nil {
				p.Error = err.Error()
				out = append(out, p)
				continue
			}
			for _, f := range r.Files {
				p.Files = append(p.Files, dumpFile{
					Path: f.Path, From: f.From, Status: string(f.Status), To: f.To, Hops: f.Hops, RunBy: f.RunBy,
					Changes: dumpChanges(f.Changes), ByHand: dumpChanges(f.ByHand), Error: f.Error,
					Hash: hashOf(f.After), Diff: f.Diff, Reason: f.Reason(r.To),
					Loads: f.Loads, LoadRules: loadRules(f),
				})
			}
			p.StepPaths = r.StepPaths()
			p.Reaches = r.Reaches()
			p.Older = r.OlderMajor()
			out = append(out, p)
		}
	}
	return out
}

func TestBloodDump(t *testing.T) {
	args := flag.Args()
	if len(args) != 1 {
		t.Skip("run by the Blood tests of internal/spec/migrate, with the folder to write to")
	}
	root := "../../../.."
	seeds := append(readSeeds(t, root), templates...)
	seeds = append(seeds, probes()...)
	r := rand.New(rand.NewSource(20261224))
	var cases []seedText
	cases = append(cases, seeds...)
	for _, s := range seeds {
		if strings.HasPrefix(s.id, "testdata/1.0.0/moved") || strings.Contains(s.id, "/after.") || strings.HasPrefix(s.id, "probe/") {
			continue
		}
		cases = append(cases, variants(s, r, 4)...)
	}
	if err := os.MkdirAll(args[0], 0o755); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	for i, c := range cases {
		if err := enc.Encode(dumpOne(c.id, c.name, c.src, int64(i))); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(args[0], "cases.jsonl"), out.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	for _, p := range dumpPlans(t, root) {
		if err := enc.Encode(p); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(args[0], "plans.jsonl"), out.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}
