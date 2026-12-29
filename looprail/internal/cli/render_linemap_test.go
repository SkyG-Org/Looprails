package cli

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/linemap"
)

// The line map's page is drawn in the browser from its one definition
// document, so these tests read what render wrote there.

const lineMapBody = `<body data-render="linemap">`

var definitionBlock = regexp.MustCompile(`(?s)<script type="application/json" id="looprail-definition">(.*?)</script>`)

// lineMapOf is the definition document of page, which must be the line
// map's, with the one block.
func lineMapOf(t *testing.T, page string) *linemap.Definition {
	t.Helper()
	if !strings.Contains(page, lineMapBody) {
		t.Fatalf("the page is not the line map's: it has no %s", lineMapBody)
	}
	blocks := definitionBlock.FindAllStringSubmatch(page, -1)
	if len(blocks) != 1 {
		t.Fatalf("the page has %d definition blocks, want one", len(blocks))
	}
	var d linemap.Definition
	if err := json.Unmarshal([]byte(blocks[0][1]), &d); err != nil {
		t.Fatalf("the definition block is no JSON: %v", err)
	}
	return &d
}

// fileNamed is the looprail of d named name.
func fileNamed(t *testing.T, d *linemap.Definition, name string) *linemap.FileDef {
	t.Helper()
	for _, f := range d.Files {
		if f.Name == name {
			return f
		}
	}
	t.Fatalf("the page has no looprail %s", name)
	return nil
}

// stepNamed is the step of f named name.
func stepNamed(t *testing.T, f *linemap.FileDef, name string) *linemap.StepDef {
	t.Helper()
	for _, s := range f.Steps {
		if s.Name == name {
			return s
		}
	}
	t.Fatalf("%s has no step %s", f.Name, name)
	return nil
}

// stepKinds are f's steps as name:kind, in the file's order.
func stepKinds(f *linemap.FileDef) string {
	var parts []string
	for _, s := range f.Steps {
		parts = append(parts, s.Name+":"+s.Kind)
	}
	return strings.Join(parts, " ")
}

// childOf is the looprail the looprail step s runs.
func childOf(t *testing.T, d *linemap.Definition, s *linemap.StepDef) *linemap.FileDef {
	t.Helper()
	if s.Runs == nil || d.Files[s.Runs.File] == nil {
		t.Fatalf("step %s runs no looprail of the page: %+v", s.Name, s.Runs)
	}
	return d.Files[s.Runs.File]
}

func TestRenderShowsEveryStepAndItsKind(t *testing.T) {
	t.Parallel()
	page := renderPage(t, writeRenderLooprail(t))
	if !strings.HasPrefix(page, "<!DOCTYPE html>\n<html lang=\"en\">") {
		t.Errorf("the page does not start as an HTML document: %.60q", page)
	}
	if !strings.HasSuffix(strings.TrimRight(page, "\n"), "</html>") {
		t.Errorf("the page does not end as an HTML document: %.60q", page[max(len(page)-60, 0):])
	}
	d := lineMapOf(t, page)
	demo := d.Files[d.Root]
	if demo == nil || demo.Name != "demo" || demo.Description != "A gate, a loop and a looprail step." {
		t.Fatalf("the root is %q, %+v", d.Root, demo)
	}
	if got := stepKinds(demo); got != "build:shell check:agent-gate checks:looprail ship:human" {
		t.Errorf("demo's steps are %s", got)
	}
	child := childOf(t, d, stepNamed(t, demo, "checks"))
	if got := stepKinds(child); child.Name != "child-check" || got != "probe:shell verdict:shell-gate" {
		t.Errorf("checks runs %s, whose steps are %s", child.Name, got)
	}
	if len(d.Files) != 2 {
		t.Errorf("the page has %d looprails, want demo and child-check", len(d.Files))
	}
	var inputs []string
	for _, in := range demo.Inputs {
		inputs = append(inputs, fmt.Sprintf("%s/%s schema=%v default=%v value=%q", in.Group, in.Name, in.Schema, in.Default, in.Value))
	}
	want := []string{
		`static/tag schema=map[minLength:1 type:string] default=<nil> value=""`,
		`static/deep schema=map[type:boolean] default=false value=""`,
		`derived/branch schema=<nil> default=<nil> value="release/{{ inputs.tag }}"`,
	}
	if !slices.Equal(inputs, want) {
		t.Errorf("demo's inputs are\n%s\nwant\n%s", strings.Join(inputs, "\n"), strings.Join(want, "\n"))
	}
	if !slices.ContainsFunc(demo.Limits, func(l linemap.LimitDef) bool { return l.Key == "shell" && l.MaxParallel == 2 }) {
		t.Errorf("demo's limits are %+v", demo.Limits)
	}
	if got := fmt.Sprint(demo.Agents); got != "[{reviewer step [{ opus [claude-agent-acp] map[]}] [check] false }]" {
		t.Errorf("demo's named agents are %s", got)
	}
}

func TestRenderShowsTheGateTheLoopAndTheEdges(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeRenderLooprail(t)))
	demo := d.Files[d.Root]
	check := stepNamed(t, demo, "check")
	if !check.Gate || check.OnFail == nil || check.OnFail.Step != "build" || check.OnFail.MaxLoops == nil || *check.OnFail.MaxLoops != 3 {
		t.Errorf("check is no gate that sends a failure back to build at most 3 times: %+v, %+v", check, check.OnFail)
	}
	if !slices.ContainsFunc(check.Keys, func(k linemap.KeyDef) bool { return k.Key == "accept" && k.Text == "pass" }) {
		t.Errorf("check's keys are %+v, without accept", check.Keys)
	}
	verdict := stepNamed(t, childOf(t, d, stepNamed(t, demo, "checks")), "verdict")
	if !verdict.Gate || !slices.ContainsFunc(verdict.Keys, func(k linemap.KeyDef) bool { return k.Key == "accept_exit" && k.Text == "accept_exit = [0, 3]" }) {
		t.Errorf("verdict is no gate with its accept_exit: %+v", verdict)
	}
	for name, needs := range map[string]string{"build": "[]", "check": "[build]", "checks": "[check]", "ship": "[checks]"} {
		if got := fmt.Sprint(stepNamed(t, demo, name).Needs); got != needs {
			t.Errorf("%s needs %s, want %s", name, got, needs)
		}
	}
	if ship := stepNamed(t, demo, "ship"); ship.When != "{{ inputs.deep }}" {
		t.Errorf("ship's when is %q", ship.When)
	}
}

func TestRenderNestsTheChildUnderTheLooprailStep(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeRenderLooprail(t)))
	demo := d.Files[d.Root]
	checks := stepNamed(t, demo, "checks")
	child := childOf(t, d, checks)
	if checks.Description != "Runs the checks on what the build left." || filepath.Base(checks.Runs.Path) != "child.toml" {
		t.Errorf("checks is %+v, running %+v", checks, checks.Runs)
	}
	if slices.ContainsFunc(child.Steps, func(s *linemap.StepDef) bool { return s.Name == "ship" }) {
		t.Error("the child holds ship, which is the parent's")
	}
	if slices.ContainsFunc(demo.Steps, func(s *linemap.StepDef) bool { return s.Name == "probe" }) {
		t.Error("the parent holds probe, which is the child's")
	}
}

func TestRenderShowsTheDescriptions(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeRenderLooprail(t)))
	demo := d.Files[d.Root]
	child := childOf(t, d, stepNamed(t, demo, "checks"))
	for f, steps := range map[*linemap.FileDef]map[string]string{
		demo:  {"build": "Builds the tag.", "ship": "Ships the branch."},
		child: {"probe": "Probes the build.", "verdict": "Judges the report."},
	} {
		for name, want := range steps {
			if got := stepNamed(t, f, name).Description; got != want {
				t.Errorf("%s's description is %q, want %q", name, got, want)
			}
		}
	}
	var described []string
	for _, in := range demo.Inputs {
		described = append(described, in.Description)
	}
	if !slices.Contains(described, "The tag to build.") || !slices.Contains(described, "Whether to ship.") {
		t.Errorf("the inputs are described as %q", described)
	}
	if out := stepNamed(t, demo, "build").Outputs; len(out) != 1 || out[0].Description != "What the build made." {
		t.Errorf("build's outputs are %+v", out)
	}
}

func TestRenderShowsReadsAndUsedBy(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeRenderLooprail(t)))
	demo := d.Files[d.Root]
	child := childOf(t, d, stepNamed(t, demo, "checks"))
	reads := func(s *linemap.StepDef) string {
		var parts []string
		for _, r := range s.Reads {
			ref := slices.DeleteFunc([]string{r.Scope, r.Step, r.Field, r.Name}, func(p string) bool { return p == "" })
			parts = append(parts, strings.Join(ref, "."))
		}
		return strings.Join(parts, " ")
	}
	for f, want := range map[*linemap.StepDef]string{
		stepNamed(t, child, "verdict"): "steps.probe.outputs.report",
		stepNamed(t, demo, "ship"):     "inputs.deep inputs.branch",
		stepNamed(t, demo, "check"):    "inputs.tag",
		stepNamed(t, demo, "build"):    "",
	} {
		if got := reads(f); got != want {
			t.Errorf("%s reads %q, want %q", f.Name, got, want)
		}
	}
	if out := stepNamed(t, child, "probe").Outputs; len(out) != 1 || fmt.Sprint(out[0].ReadBy) != "[verdict]" {
		t.Errorf("probe's report is read by %+v, want verdict", out)
	}
	if out := stepNamed(t, demo, "build").Outputs; len(out) != 1 || len(out[0].ReadBy) != 0 {
		t.Errorf("build's artifact is read by %+v, want no step", out)
	}
	readBy := map[string]string{}
	for _, in := range demo.Inputs {
		readBy[in.Name] = fmt.Sprint(in.ReadBy)
	}
	if fmt.Sprint(readBy) != "map[branch:[ship] deep:[ship] tag:[check]]" {
		t.Errorf("the inputs are read by %v", readBy)
	}
}

var (
	// faviconRE is the page's icon, a data URL the page carries itself.
	faviconRE = regexp.MustCompile(`<link rel="icon" href="data:image/svg[^"]*">`)
	hrefRE    = regexp.MustCompile(`href="([^"]*)"`)
	idRE      = regexp.MustCompile(` id="([^"]*)"`)
	urlRE     = regexp.MustCompile(`url\(([^)]*)\)`)
	scriptsRE = regexp.MustCompile(`(?s)<script>.*?</script>|<script type="application/json" id="looprail-definition">.*?</script>`)
)

func TestRenderIsSelfContained(t *testing.T) {
	t.Parallel()
	selfContained(t, renderPage(t, writeRenderLooprail(t)))
}

// selfContained checks that the line map's page reaches nothing outside
// itself: its icon is a data URL, it carries its two scripts and its
// definition block inline, its ids are unique, every link stays on the
// page and every url() names one of its elements.
func selfContained(t *testing.T, page string) {
	t.Helper()
	if strings.Count(page, `<link rel="icon"`) != 1 || len(faviconRE.FindAllString(page, -1)) != 1 {
		t.Error("the page has not one icon, as a data URL")
	}
	page = faviconRE.ReplaceAllString(page, "")
	markup := scriptsRE.ReplaceAllString(page, "")
	for _, bad := range []string{"http://", "https://", "<link", "<img", " src=", "@import", "<script"} {
		if strings.Contains(markup, bad) {
			t.Errorf("the page reaches outside itself with %q", bad)
		}
	}
	if got := strings.Count(page, "<script"); got != 3 || strings.Count(page, "<script>") != 2 {
		t.Errorf("the page has %d scripts, want two inline scripts and the definition block", got)
	}
	ids := map[string]bool{}
	for _, m := range idRE.FindAllStringSubmatch(markup, -1) {
		if ids[m[1]] {
			t.Errorf("id %q is on more than one element", m[1])
		}
		ids[m[1]] = true
	}
	for _, m := range hrefRE.FindAllStringSubmatch(markup, -1) {
		if !strings.HasPrefix(m[1], "#") {
			t.Errorf("href %q leaves the page", m[1])
		}
	}
	for _, m := range urlRE.FindAllStringSubmatch(markup, -1) {
		target, ok := strings.CutPrefix(m[1], "#")
		if !ok || !ids[target] {
			t.Errorf("url(%s) is not an element of the page", m[1])
		}
	}
}

func TestRenderEscapesTheLooprailsText(t *testing.T) {
	t.Parallel()
	const description = "<script>alert('x')</script> & <b>bold</b>"
	wf := writeLooprail(t, `
[metadata]
spec_version = "1.0.0"
name = "escapes"
description = "`+description+`"

[[step.a]]
kind = "shell"
description = "Ends the script: </script><script>alert(1)</script>"
run = ["echo '<not a tag>' && true"]
`)
	page := renderPage(t, wf)
	for _, bad := range []string{"<script>alert", "<b>bold", "<not a tag>", "</script><script>alert"} {
		if strings.Contains(page, bad) {
			t.Errorf("the page holds %q unescaped", bad)
		}
	}
	if got := strings.Count(page, "<script"); got != 3 {
		t.Errorf("the page opens %d scripts, want only its own", got)
	}
	if got := strings.Count(page, "</script"); got != 3 {
		t.Errorf("the page closes %d scripts, want only its own", got)
	}
	d := lineMapOf(t, page)
	f := d.Files[d.Root]
	a := stepNamed(t, f, "a")
	if f.Description != description || a.Description != "Ends the script: </script><script>alert(1)</script>" || a.Keys[0].Text != "echo '<not a tag>' && true" {
		t.Errorf("the text does not come back as written: %q, %q, %+v", f.Description, a.Description, a.Keys)
	}
}

func TestRenderFolderShowsEveryLooprail(t *testing.T) {
	t.Parallel()
	dir := writeRenderFolder(t)
	page := renderPage(t, dir)
	selfContained(t, page)
	if strings.Contains(page, "notes.md") {
		t.Error("the page holds notes.md, which is not a looprail file")
	}
	d := lineMapOf(t, page)
	if d.Root != "" || d.Folder == nil {
		t.Fatalf("the page is no folder's: root %q, folder %+v", d.Root, d.Folder)
	}
	var entries []string
	keys := map[string]string{}
	for _, e := range d.Folder.Entries {
		entries = append(entries, filepath.Base(e.Path))
		keys[filepath.Base(e.Path)] = e.Key
		if e.Key == "" || e.Errors != "" || d.Files[e.Key] == nil {
			t.Errorf("%s does not load on the page: %+v", e.Path, e)
		}
	}
	if fmt.Sprint(entries) != "[main.toml sub.toml]" {
		t.Errorf("the folder lists %v", entries)
	}
	if len(d.Files) != 2 {
		t.Errorf("the page has %d looprails, want main and sub, each once", len(d.Files))
	}
	main := fileNamed(t, d, "main")
	if main.Description != "Builds, then runs the checks." || fileNamed(t, d, "child-check").Description != "Checks what the build left." {
		t.Error("the looprails lose their descriptions")
	}
	if checks := stepNamed(t, main, "checks"); checks.Runs == nil || checks.Runs.File != keys["sub.toml"] {
		t.Errorf("main's checks runs %+v, not the folder's sub.toml", checks.Runs)
	}
}

func TestRenderFolderListsAFileThatDoesNotLoad(t *testing.T) {
	t.Parallel()
	dir := writeRenderFolder(t)
	writeFile(t, filepath.Join(dir, "broken.toml"), "[metadata]\nspec_version = \"1.0.0\"\nname = \"broken\"\n[[step.a]]\nkind = \"<shell>\"\ndescription = \"Breaks.\"\n")
	code, page, errOut := runCLI(t, "render", "--raw", dir)
	if code != 0 {
		t.Fatalf("exit %d, want 0 while two looprails render; stderr %q", code, errOut)
	}
	_, _, wantErr := runCLI(t, "validate", filepath.Join(dir, "broken.toml"))
	if errOut != wantErr {
		t.Errorf("stderr %q, want validate's %q", errOut, wantErr)
	}
	selfContained(t, page)
	if strings.Contains(page, "<shell>") {
		t.Error("the page holds the error unescaped")
	}
	d := lineMapOf(t, page)
	i := slices.IndexFunc(d.Folder.Entries, func(e linemap.EntryDef) bool { return filepath.Base(e.Path) == "broken.toml" })
	if i < 0 {
		t.Fatalf("the folder does not list broken.toml: %+v", d.Folder.Entries)
	}
	if broken := d.Folder.Entries[i]; broken.Key != "" || !strings.Contains(broken.Errors, "<shell>") {
		t.Errorf("broken.toml is not listed as not loading, with its error: %+v", broken)
	}
	fileNamed(t, d, "main")
	fileNamed(t, d, "child-check")
}

func TestRenderWithNoArgumentDrawsTheProjectsLooprails(t *testing.T) {
	project := t.TempDir()
	writeFile(t, filepath.Join(project, ".agents", "looprails", "sub.toml"), renderChildLooprail)
	t.Chdir(project)
	code, page, errOut := runCLI(t, "render", "--raw")
	if code != 0 {
		t.Fatalf("exit %d, stderr %q", code, errOut)
	}
	fileNamed(t, lineMapOf(t, page), "child-check")
}

func TestRenderLeavesOutTheLiveParts(t *testing.T) {
	t.Parallel()
	page := renderPage(t, writeRenderLooprail(t))
	markup := scriptsRE.ReplaceAllString(page, "")
	for _, live := range []string{"data-path=", `id="runbar"`, `id="requests"`, "EventSource", "run --web"} {
		if strings.Contains(markup, live) || live == "EventSource" && strings.Contains(page, live) {
			t.Errorf("the static page holds %s, which only run --web serves", live)
		}
	}
}

func TestRenderShowsEachStepsBrief(t *testing.T) {
	t.Parallel()
	dir := writeBriefLooprails(t)
	page := renderPage(t, filepath.Join(dir, "main.toml"))
	selfContained(t, page)
	d := lineMapOf(t, page)
	main := d.Files[d.Root]
	if gate := stepNamed(t, main, "gate").Brief; gate == nil || gate.Path != "gate.md" || gate.Text != "Check {{ inputs.tag }} & say </pre><script>alert(1)</script>.\n" {
		t.Errorf("the gate's brief is %+v", gate)
	}
	review := childOf(t, d, stepNamed(t, main, "checks"))
	if judge := stepNamed(t, review, "judge").Brief; judge == nil || judge.Path != "briefs/judge.md" || judge.Text != "Judge {{ steps.prep.outputs.notes }}.\nSecond line.\n" {
		t.Errorf("the child's brief is %+v", judge)
	}
	for _, s := range []*linemap.StepDef{stepNamed(t, main, "checks"), stepNamed(t, review, "prep")} {
		if s.Brief != nil {
			t.Errorf("%s has no brief, but the page gives it %+v", s.Name, s.Brief)
		}
	}
}

func TestRenderFolderShowsEachStepsBrief(t *testing.T) {
	t.Parallel()
	d := lineMapOf(t, renderPage(t, writeBriefLooprails(t)))
	if gate := stepNamed(t, fileNamed(t, d, "main"), "gate").Brief; gate == nil || gate.Path != "gate.md" {
		t.Errorf("main's gate has the brief %+v", gate)
	}
	if judge := stepNamed(t, fileNamed(t, d, "review"), "judge").Brief; judge == nil || !strings.HasPrefix(judge.Text, "Judge {{ steps.prep.outputs.notes }}.") {
		t.Errorf("review's judge has the brief %+v", judge)
	}
}

// TestRenderDrawsTheLineMap holds the page of a file and of a folder to the
// line map's shell: its menu of three pages and the Theme button, and no
// part of the old Line, Detail and Setup page in its markup.
func TestRenderDrawsTheLineMap(t *testing.T) {
	t.Parallel()
	file := renderPage(t, writeRenderLooprail(t))
	folder := renderPage(t, writeRenderFolder(t))
	for _, page := range []string{file, folder} {
		selfContained(t, page)
		lineMapOf(t, page)
		for _, want := range []string{`id="theme-open"`, `<a href="#map" data-page="map" aria-current="page">Line map</a>`, `data-page="state">State</a>`, `data-page="setup">Setup</a>`} {
			if !strings.Contains(page, want) {
				t.Errorf("render draws no %s", want)
			}
		}
		markup := scriptsRE.ReplaceAllString(page, "")
		for _, old := range []string{`<section class="railhost"`, `<ol class="stepdata"`, `id="lrpick"`, `<article class="card`, `<svg class="flow"`} {
			if strings.Contains(markup, old) {
				t.Errorf("render still draws the old page's %s", old)
			}
		}
	}
}
