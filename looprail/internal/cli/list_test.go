package cli

import (
	"context"
	"encoding/json"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

type listFixture struct {
	project, home string
}

func newListFixture(t *testing.T) listFixture {
	f := listFixture{project: t.TempDir(), home: t.TempDir()}
	t.Setenv("HOME", f.home)
	return f
}

func (f listFixture) add(t *testing.T, scopeDir, file, text string) string {
	t.Helper()
	path := filepath.Join(catalog.LooprailsDir(scopeDir), file)
	writeFile(t, path, text)
	return path
}

func (f listFixture) listJSON(t *testing.T, args ...string) catalog.Listing {
	t.Helper()
	code, out, errOut := runCLI(t, append([]string{"list", "--json", "--project", f.project}, args...)...)
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut)
	}
	var res catalog.Listing
	if err := json.Unmarshal([]byte(out), &res); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	return res
}

func names(res catalog.Listing) map[string]string {
	out := map[string]string{}
	for _, l := range res.Looprails {
		out[filepath.Base(l.File)] = l.Scope + ":" + l.Name
	}
	return out
}

func TestListScopes(t *testing.T) {
	f := newListFixture(t)
	if res := f.listJSON(t); len(res.Looprails) != 0 || len(res.Clashes) != 0 {
		t.Errorf("no .agents/looprails anywhere: %+v", res)
	}
	good := f.add(t, f.project, "good.toml", goodLooprail)
	f.add(t, f.project, "notes.md", "not a looprail")
	f.add(t, f.home, "other.json", `{"metadata":{"spec_version":"1.0.0","name":"other"},"step":{"a":{"kind":"shell","description":"Runs a.","run":["true"]}}}`)

	res := f.listJSON(t)
	if got := names(res); !reflect.DeepEqual(got, map[string]string{"good.toml": "project:good", "other.json": "global:other"}) {
		t.Errorf("both scopes: %v", got)
	}
	entry, _ := json.Marshal(res.Looprails[0])
	want := `{"name":"good","description":"Says hello.","scope":"project","file":` + strconv.Quote(good) +
		`,"inputs":[{"name":"who","description":"Who to greet.","schema":{"minLength":1,"type":"string"}},{"name":"loud","description":"Whether to shout.","default":false,"schema":{"type":"boolean"}}]` +
		`,"steps":[{"name":"hello","kind":"shell","description":"Greets them."}]}`
	if string(entry) != want {
		t.Errorf("project entry %s\nwant %s", entry, want)
	}
	if got := names(f.listJSON(t, "--global")); !reflect.DeepEqual(got, map[string]string{"other.json": "global:other"}) {
		t.Errorf("--global: %v", got)
	}
	t.Setenv("COLUMNS", "200")
	_, out, _ := runCLI(t, "list", "--project", f.project)
	for part, want := range map[string][]string{
		"  NAME ":  {"SCOPE", "INPUTS", "STEPS", "DESCRIPTION", "FILE"},
		"  good ":  {"project", "2, 1 required", "1", "Says hello.", filepath.Join(".agents", "looprails", "good.toml")},
		"  other ": {"global", "none", "~/" + filepath.Join(".agents", "looprails", "other.json")},
	} {
		line := lineWith(out, part)
		for _, w := range want {
			if !strings.Contains(line, w) {
				t.Errorf("row %q: %q has no %q:\n%s", part, line, w, out)
			}
		}
	}
}

func TestListClashAndBrokenFile(t *testing.T) {
	f := newListFixture(t)
	mine := f.add(t, f.project, "review.toml", strings.Replace(goodLooprail, `"good"`, `"review"`, 1))
	theirs := f.add(t, f.home, "review.toml", strings.Replace(goodLooprail, `"good"`, `"review"`, 1))
	broken := f.add(t, f.project, "broken.toml", strings.Replace(goodLooprail, "{{ inputs.who }}", "{{ inputs.tag }}", 1))
	fine := f.add(t, f.home, "fine.toml", goodLooprail)

	res := f.listJSON(t)
	want := []catalog.Clash{{Name: "good", Files: []string{broken, fine}}, {Name: "review", Files: []string{mine, theirs}}}
	if !reflect.DeepEqual(res.Clashes, want) {
		t.Errorf("clashes %+v", res.Clashes)
	}
	var sawBroken, sawFine int
	for _, l := range res.Looprails {
		switch {
		case l.Name == "review" && !l.Clash:
			t.Errorf("%s is not marked as a clash", l.File)
		case l.File == broken:
			sawBroken++
			want := []catalog.LoadError{{Field: "step.hello.run[0]", Message: `{{ inputs.tag }}: no input is named "tag"`, Rule: "no-such-input"}}
			if l.Name != "good" || !l.Clash || !reflect.DeepEqual(l.Errors, want) {
				t.Errorf("broken entry %+v", l)
			}
		case l.File == fine:
			sawFine++
		}
	}
	if sawBroken != 1 || sawFine != 1 || len(res.Looprails) != 4 {
		t.Errorf("looprails %+v", res.Looprails)
	}
	t.Setenv("COLUMNS", "200")
	_, out, _ := runCLI(t, "list", "--project", f.project)
	rel := func(dir, file string) string {
		r, _ := filepath.Rel(dir, file)
		return r
	}
	for _, line := range []string{
		"\nNot valid\n",
		"  FAIL " + rel(f.project, broken) + "  step.hello.run[0]: {{ inputs.tag }}: no input is named \"tag\"\n",
		"  good is the name of " + rel(f.project, broken) + " and ~/" + rel(f.home, fine) + ": run it by its path.\n",
		"  review is the name of " + rel(f.project, mine) + " and ~/" + rel(f.home, theirs) + ": run it by its path.\n",
	} {
		if !strings.Contains(out, line) {
			t.Errorf("text output has no %q:\n%s", line, out)
		}
	}
}

// TestListResolvesDirInItsEnviron checks that list finds the project, under
// the default --project and a relative one, in its environ's working directory
// and its home in the environ's HOME, not in the process's.
func TestListResolvesDirInItsEnviron(t *testing.T) {
	t.Parallel()
	root, home := t.TempDir(), t.TempDir()
	f := listFixture{project: filepath.Join(root, "proj"), home: home}
	good := f.add(t, f.project, "good.toml", goodLooprail)
	f.add(t, f.home, "other.json", `{"metadata":{"spec_version":"1.0.0","name":"other"},"step":{"a":{"kind":"shell","description":"Runs a.","run":["true"]}}}`)
	want := map[string]string{"good.toml": "project:good", "other.json": "global:other"}
	for _, c := range []struct{ wd, dir string }{{f.project, "."}, {root, "proj"}} {
		env := environ{vars: []string{"HOME=" + home}, wd: c.wd}
		var out, errOut strings.Builder
		if code := run(context.Background(), env, []string{"list", "--json", "--project", c.dir}, nil, &out, &errOut); code != 0 {
			t.Fatalf("wd %s, --project %s: exit %d: %s", c.wd, c.dir, code, errOut.String())
		}
		var res catalog.Listing
		if err := json.Unmarshal([]byte(out.String()), &res); err != nil {
			t.Fatalf("%v: %s", err, out.String())
		}
		if got := names(res); !reflect.DeepEqual(got, want) || res.Looprails[0].File != good {
			t.Errorf("wd %s, --project %s: %+v", c.wd, c.dir, res.Looprails)
		}
	}
}

func TestListProjectIsHome(t *testing.T) {
	f := newListFixture(t)
	f.add(t, f.home, "good.toml", goodLooprail)
	code, out, _ := runCLI(t, "list", "--json", "--project", f.home)
	var res catalog.Listing
	json.Unmarshal([]byte(out), &res)
	if code != 0 || len(res.Looprails) != 1 || res.Looprails[0].Scope != "global" || len(res.Clashes) != 0 {
		t.Errorf("exit %d: %s", code, out)
	}
}

// TestListDirIsDeprecated checks that --dir still names the project, and
// that help --json marks it deprecated and not --project.
func TestListDirIsDeprecated(t *testing.T) {
	f := newListFixture(t)
	f.add(t, f.project, "good.toml", goodLooprail)
	code, out, errOut := runCLI(t, "list", "--json", "--dir", f.project)
	var res catalog.Listing
	if err := json.Unmarshal([]byte(out), &res); code != 0 || err != nil || len(res.Looprails) != 1 {
		t.Fatalf("--dir: exit %d: %s%s", code, out, errOut)
	}
	code, out, _ = runCLI(t, "help", "--json", "list")
	var doc HelpDoc
	if err := json.Unmarshal([]byte(out), &doc); code != 0 || err != nil || len(doc.Commands) != 1 {
		t.Fatalf("help --json list: exit %d: %v", code, err)
	}
	deprecated := map[string]bool{}
	for _, fl := range doc.Commands[0].Flags {
		deprecated[fl.Name] = fl.Deprecated
	}
	if d, ok := deprecated["--dir"]; !ok || !d || deprecated["--project"] {
		t.Errorf("flags %v", deprecated)
	}
	if c := doc.Commands[0]; strings.Contains(c.Example+c.Usage+strings.Join(c.Details, " "), "under --dir") {
		t.Errorf("list's help names --dir as the project: %+v", c)
	}
}

// TestListPipedIsPlainAndFitsTheWidth checks that list piped writes no
// escape and no line wider than COLUMNS, hiding the columns that do not fit.
func TestListPipedIsPlainAndFitsTheWidth(t *testing.T) {
	f := newListFixture(t)
	f.add(t, f.project, "good.toml", goodLooprail)
	f.add(t, f.project, "broken.toml", strings.Replace(goodLooprail, "{{ inputs.who }}", "{{ inputs.tag }}", 1))
	f.add(t, f.home, "good.toml", goodLooprail)
	t.Setenv("COLUMNS", "60")
	t.Setenv("NO_COLOR", "")
	t.Setenv("FORCE_COLOR", "")
	code, out, errOut := runCLI(t, "list", "--project", f.project)
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut)
	}
	if strings.Contains(out, "\x1b") {
		t.Errorf("piped list holds an escape:\n%q", out)
	}
	for _, l := range strings.Split(out, "\n") {
		if n := utf8.RuneCountInString(l); n > 60 {
			t.Errorf("%d columns: %q", n, l)
		}
	}
	for _, want := range []string{"hidden at this width: FILE", "FAIL .agents/looprails/broken.toml", "Name clashes"} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q:\n%s", want, out)
		}
	}
}

func TestListTakesNoArguments(t *testing.T) {
	t.Parallel()
	code, _, errOut := runCLI(t, "list", "extra")
	if code != 2 || errOut != "looprail: list takes no arguments\nlooprail: usage: looprail list [flags]\n" {
		t.Errorf("exit %d: %q", code, errOut)
	}
}

// escLooprail carries control characters, through TOML's escapes, in the
// texts list shows.
const escLooprail = `
[metadata]
spec_version = "1.2.8"
name = "esc\u001b[1m"
description = "plain \u001b]0;PWNED\u0007 then \u001b[2J\u001b[31mred"

[inputs.static]
who = { description = "who \u001b[42mgreen", schema = { type = "string" }, default = "x\u001b[7m" }

[[step.a]]
kind = "shell"
description = "step \u001b[41mbg"
run = ["true"]

[[step.b]]
kind = "agent"
description = "Codes."
brief = "b.md"
agent = { name = "co\u001b[1mder" }

[agents."co\u001b[1mder"]
lifetime = "step"

[[agents."co\u001b[1mder".llm]]
provider = "claude"
model = "opus"
`

// TestListDropsTheControlCharactersAFileGives checks that list's text, its
// browse view, its run form, its overrides, its notes and the catalog's text
// hold no control character a file gives, in a name, a description, an
// input, a step, an agent or an error, and that --json keeps them as the
// file has them.
func TestListDropsTheControlCharactersAFileGives(t *testing.T) {
	f := newListFixture(t)
	f.add(t, f.project, "esc.toml", escLooprail)
	f.add(t, f.project, "b.md", "Do it.\n")
	f.add(t, f.project, "bad.toml", "[metadata]\nspec_version = \"1.2.8\"\nname = \"bad\"\n\n[[step.\"bad\\u001b[31mstep\"]]\nkind = \"shell\"\nrun = [\"true\"]\n")
	t.Chdir(f.project)
	t.Setenv("COLUMNS", "300")
	clean := func(what, out string) {
		t.Helper()
		for _, b := range []byte(out) {
			if b < 0x20 && b != '\n' || b == 0x7f {
				t.Errorf("%s holds the byte %#x:\n%q", what, b, out)
				return
			}
		}
	}

	if res := f.listJSON(t); len(res.Looprails) != 2 || res.Looprails[1].Description != "plain \x1b]0;PWNED\x07 then \x1b[2J\x1b[31mred" {
		t.Errorf("--json does not keep the description as the file has it: %+v", res.Looprails)
	}

	code, out, errOut := runCLI(t, "list", "--project", f.project)
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut)
	}
	clean("list", out)
	for _, want := range []string{"esc[1m", "plain ]0;PWNED then [2J[31mred", "description: is required"} {
		if !strings.Contains(out, want) {
			t.Errorf("list has no %q:\n%s", want, out)
		}
	}

	res, err := catalog.List(f.project, f.home, false)
	if err != nil {
		t.Fatal(err)
	}
	var b strings.Builder
	res.WriteText(&b)
	clean("the catalog's text", b.String())
	for _, want := range []string{"plain ]0;PWNED then [2J[31mred", "who [42mgreen", "step [41mbg"} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("the catalog's text has no %q:\n%s", want, b.String())
		}
	}

	v := newTestListView(t, f)
	for _, e := range v.all {
		v.open[e.File] = true
	}
	view := v.View()
	clean("the browse view", view)
	for _, want := range []string{"esc[1m", "plain ]0;PWNED then [2J[31mred", "who [42mgreen", "step [41mbg", "description: is required"} {
		if !strings.Contains(view, want) {
			t.Errorf("the browse view has no %q:\n%s", want, view)
		}
	}
	v = selectRow(t, v, "esc.toml")
	v.openForm()
	form := v.View()
	clean("the run form", form)
	for _, want := range []string{"[x[7m", "who [42mgreen"} {
		if !strings.Contains(form, want) {
			t.Errorf("the run form has no %q:\n%s", want, form)
		}
	}

	ov := typeKeys(v, "ctrl+o")
	if !ov.form.ov.open {
		t.Fatalf("the overrides are not open:\n%s", ov.View())
	}
	overrides := ov.View()
	clean("the overrides", overrides)
	for _, want := range []string{"Overrides · esc[1m", "@co[1mder"} {
		if !strings.Contains(overrides, want) {
			t.Errorf("the overrides have no %q:\n%s", want, overrides)
		}
	}

	// Every note shows on the status line cleaned, whatever built it.
	v = typeKeys(selectRow(t, newTestListView(t, f), "esc.toml"), "l")
	if !strings.Contains(v.note, "needs no login") {
		t.Fatalf("l on esc: note %q", v.note)
	}
	clean("the login note", v.View())
	if !strings.Contains(v.View(), "esc[1m needs no login") {
		t.Errorf("the status line has no cleaned name:\n%s", v.View())
	}
	v.note = "Started esc\x1b]0;PWNED\x07 in the background"
	clean("the start note", v.View())
	v = selectRow(t, v, "esc.toml")
	v.openForm()
	v.form.note = "Not started: esc\x1b[2J"
	clean("the form's note", v.View())
}
