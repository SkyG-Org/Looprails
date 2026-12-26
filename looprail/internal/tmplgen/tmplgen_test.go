package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

func moduleRoot(t *testing.T) string {
	t.Helper()
	root, err := packfs.ModuleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	return root
}

// Two generations write the same files, and they are the ones on disk, so
// no test runs a stale renderer.
func TestGenerationIsRepeatableAndCurrent(t *testing.T) {
	root := moduleRoot(t)
	first, err := Generate(root)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Generate(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, tg := range targets {
		if !bytes.Equal(first[tg.Dir], second[tg.Dir]) {
			t.Errorf("%s: two generations write different renderers", tg.Dir)
		}
		disk, err := os.ReadFile(filepath.Join(root, tg.Dir, output))
		if err != nil || !bytes.Equal(disk, first[tg.Dir]) {
			t.Errorf("%s/%s is not what its templates generate: run go generate ./... in looprail/", tg.Dir, output)
		}
	}
}

// A template that does not parse, escape or type-check, or that holds a
// construct the renderers do not support, fails generation, naming its
// file, line and column.
func TestABadTemplateFailsWithItsPlace(t *testing.T) {
	root := moduleRoot(t)
	pkgs, err := list(root, "./"+fixture.Dir)
	if err != nil {
		t.Fatal(err)
	}
	l, err := load(pkgs)
	if err != nil {
		t.Fatal(err)
	}
	const file = "internal/tmplgen/fixture/assets/page.html.tmpl"
	for _, c := range []struct{ text, want string }{
		{"<p>{{ .Nope }}</p>", file + ":1:6: at <.Nope>: can't evaluate field Nope in type fixture.Page"},
		{"<p>{{ nope .Title }}</p>", file + `:1: function "nope" not defined`},
		{"<p>{{ .Note.Size }}</p>", file + ":1:11: at <.Note.Size>: can't evaluate field Size of a value of type any: give the value a type"},
		{"<p>{{ upper 1 }}</p>", file + ":1:12: at <1>: wrong type for value; expected string; got untyped int"},
		{"<p>{{ check }}</p>", file + ":1:6: at <check>: wrong number of args for check: want 1 got 0"},
		{"<p>{{ .Title.Size }}</p>", file + ":1:12: at <.Title.Size>: can't evaluate field Size in type string"},
		{"<p>{{ call .Title }}</p>", file + `:1:6: at <call>: the function "call" is not supported`},
		{"<p>{{ eq .Title 1 }}</p>", file + ":1:6: at <eq .Title 1>: incompatible types for comparison: string and untyped int"},
		{"<p>{{ range .Title }}x{{ end }}</p>", file + ":1:12: at <{{range .Title}}x{{end}}>: range can't iterate over a value of type string"},
		{"<p>{{ template \"nope\" . }}</p>", file + `:1:15: no such template "nope"`},
		{"<script>{{ .Title }}", file + ": ends in a non-text context"},
		{"<a title=\"{{ template \"row\" .Owner }}\"></a>{{ define \"row\" }}{{ .Name }}{{ end }}", "a template called inside an attribute, script or style, which is not supported"},
		{"<p>{{ .Title | upper }}{{ </p>", file + `:1: unexpected "<" in command`},
	} {
		tg := *fixture
		tg.Entries = tg.Entries[:1]
		tg.texts = map[string]string{"assets/page.html.tmpl": c.text}
		_, err := generate(root, l, &tg)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%q: want %q, got %v", c.text, c.want, err)
		}
	}
}

// A part that no entry calls is escaped on its own, as html/template
// escapes it when it first runs it, and not printed raw.
func TestAPartNoEntryCallsIsEscaped(t *testing.T) {
	root := moduleRoot(t)
	pkgs, err := list(root, "./"+fixture.Dir)
	if err != nil {
		t.Fatal(err)
	}
	l, err := load(pkgs)
	if err != nil {
		t.Fatal(err)
	}
	tg := *fixture
	tg.Entries = tg.Entries[:1]
	tg.texts = map[string]string{"assets/page.html.tmpl": `<p>page</p>{{ define "lone" }}<b>{{ .Title }}</b>{{ end }}`}
	tg.Parts, tg.PartNames, tg.PartTable, tg.Dot = []string{"lone"}, "loneNames", "loneParts", "Page"
	src, err := generate(root, l, &tg)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(src), "htmlsafe.HTMLEscaper(dot.Title)") || strings.Contains(string(src), "w.WriteString(dot.Title)") {
		t.Errorf("the part is not escaped:\n%s", src)
	}
}

// The renderers write what html/template writes of their templates, byte
// for byte: each target's parity test runs with the tag tmplparity, under
// which the content types of htmlsafe are html/template's, so both run on
// the same data. The binary's renderers and the fixture's are each held so.
func TestTheRenderersMatchTheTemplates(t *testing.T) {
	root := moduleRoot(t)
	args := []string{"test", "-tags", "tmplparity", "-run", "^TestTheRenderers?Match"}
	for _, tg := range targets {
		if tg.HTML {
			args = append(args, "./"+tg.Dir)
		}
	}
	cmd := exec.Command("go", args...)
	cmd.Dir = root
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("go %s: %v\n%s", strings.Join(args, " "), err, out)
	}
	for _, tg := range targets {
		if tg.HTML && !strings.Contains(string(out), "ok  \t"+module+"/"+tg.Dir) {
			t.Errorf("the parity test of %s did not pass:\n%s", tg.Dir, out)
		}
	}
}

// allowedImporters are the only packages the binary links that may import
// a template package: termenv, whose TemplateFuncs returns a FuncMap, and
// which the binary never calls, and text/template itself.
var allowedImporters = map[string][]string{
	"text/template":       {"github.com/muesli/termenv"},
	"text/template/parse": {"text/template"},
	"html/template":       nil,
}

// The binary parses no template: no package it links but termenv imports
// a template package, none links html/template, none embeds or packs a
// .tmpl file, and the linker keeps no method of text/template's execution,
// so every exported method is not kept for a name looked up at run time.
// A new page or fragment is a template tmplgen's targets list, and the
// renderer go generate writes from it.
func TestTheBinaryLinksNoTemplate(t *testing.T) {
	root := moduleRoot(t)
	cmd := exec.Command("go", "list", "-deps", "-json=ImportPath,Imports,Module,EmbedFiles,Dir,GoFiles", "./cmd/looprail")
	cmd.Dir = root
	cmd.Env = append(os.Environ(), "CGO_ENABLED=0", "GOOS=linux", "GOARCH=amd64")
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	dec := json.NewDecoder(bytes.NewReader(out))
	for {
		var p struct {
			ImportPath string
			Imports    []string
			Module     *struct{ Path string }
			EmbedFiles []string
			Dir        string
			GoFiles    []string
		}
		if err := dec.Decode(&p); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			t.Fatal(err)
		}
		if p.ImportPath == "html/template" {
			t.Error("the binary links html/template")
		}
		for _, imp := range p.Imports {
			if allowed, ok := allowedImporters[imp]; ok && !slices.Contains(allowed, p.ImportPath) {
				t.Errorf("%s imports %s: add its template to tmplgen's targets, and call the renderer go generate writes", p.ImportPath, imp)
			}
		}
		if p.Module == nil || p.Module.Path != module {
			continue
		}
		for _, f := range p.EmbedFiles {
			if strings.HasSuffix(f, ".tmpl") {
				t.Errorf("%s embeds the template %s: add it to tmplgen's targets", p.ImportPath, f)
			}
		}
		for _, name := range p.GoFiles {
			for _, line := range generateLines(t, filepath.Join(p.Dir, name)) {
				if strings.Contains(line, ".tmpl") {
					t.Errorf("%s packs a template: %s", filepath.Join(p.Dir, name), line)
				}
			}
		}
	}
	if testing.Short() {
		t.Skip("the binary is not built with -short")
	}
	bin := filepath.Join(t.TempDir(), "looprail")
	build := exec.Command("go", "build", "-trimpath", "-o", bin, "./cmd/looprail")
	build.Dir = root
	build.Env = append(os.Environ(), "CGO_ENABLED=0")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	nm, err := exec.Command("go", "tool", "nm", bin).Output()
	if err != nil {
		t.Fatal(err)
	}
	for _, sym := range []string{"text/template.(*state).evalField", "html/template."} {
		if bytes.Contains(nm, []byte(sym)) {
			t.Errorf("the binary links %s", sym)
		}
	}
}

// generateLines are the //go:generate lines of a Go file.
func generateLines(t *testing.T, path string) []string {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var out []string
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		if line := sc.Text(); strings.HasPrefix(line, "//go:generate ") {
			out = append(out, line)
		}
	}
	return out
}
