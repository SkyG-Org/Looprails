package cli

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const renderChildLooprail = `
[metadata]
spec_version = "1.0.0"
name = "child-check"
description = "Checks what the build left."

[[step.probe]]
kind = "shell"
description = "Probes the build."
run = ["echo probing"]

[step.probe.outputs]
report = { description = "What the probe found.", schema = { type = "string" } }

[[step.verdict]]
kind = "shell-gate"
description = "Judges the report."
needs = ["probe"]
run = ["test -n {{ steps.probe.outputs.report }}"]
accept_exit = [0, 3]
`

// writeRenderLooprail writes a parent with a gate, a loop back through
// on_fail, and a looprail step, with the child it runs beside it.
func writeRenderLooprail(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	child := filepath.Join(dir, "child.toml")
	writeFile(t, child, renderChildLooprail)
	writeFile(t, filepath.Join(dir, "review.md"), "Review {{ inputs.tag }}.\n")
	parent := filepath.Join(dir, "parent.toml")
	writeFile(t, parent, fmt.Sprintf(`
[metadata]
spec_version = "1.0.0"
name = "demo"
description = "A gate, a loop and a looprail step."

[inputs.static]
tag = { description = "The tag to build.", schema = { type = "string", minLength = 1 } }
deep = { description = "Whether to ship.", schema = { type = "boolean" }, default = false }

[inputs.derived]
branch = "release/{{ inputs.tag }}"

[limits.shell]
max_parallel = 2

[[step.build]]
kind = "shell"
description = "Builds the tag."
run = ["make build"]

[step.build.outputs]
artifact = { description = "What the build made.", schema = { type = "string" } }

[[step.check]]
kind = "agent-gate"
description = "Reviews the build."
needs = ["build"]
agent = { name = "reviewer" }
brief = "review.md"
accept = "pass"
on_fail = "build"
max_loops = 3

[[step.checks]]
kind = "looprail"
description = "Runs the checks on what the build left."
looprail = %q
needs = ["check"]

[[step.ship]]
kind = "human"
description = "Ships the branch."
needs = ["checks"]
when = "{{ inputs.deep }}"
ask = "Ship {{ inputs.branch }}?"

[agents.reviewer]
lifetime = "step"

[[agents.reviewer.llm]]
command = ["claude-agent-acp"]
model = "opus"
`, relative(t, child)))
	return parent
}

// renderWith is render with args, its flags parsed as dispatch parses them,
// and the hooks h.
func renderWith(ctx context.Context, args []string, stdout, stderr io.Writer, h renderHooks) int {
	c, err := callOf(ctx, processEnviron(), "render", args, h.stdin, stdout, stderr)
	if err != nil {
		return 2
	}
	return renderCmd(c, h)
}

func renderPage(t *testing.T, args ...string) string {
	t.Helper()
	code, out, errOut := runCLI(t, append([]string{"render", "--raw"}, args...)...)
	if code != 0 {
		t.Fatalf("exit %d, stderr %q", code, errOut)
	}
	return out
}

func TestRenderWritesTheFile(t *testing.T) {
	t.Parallel()
	wf := writeRenderLooprail(t)
	out := filepath.Join(t.TempDir(), "page.html")
	code, stdout, errOut := runCLI(t, "render", "--out", out, wf)
	if code != 0 {
		t.Fatalf("exit %d, stderr %q", code, errOut)
	}
	if stdout != "wrote "+out+"\n" {
		t.Errorf("stdout %q", stdout)
	}
	b, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != renderPage(t, wf) {
		t.Error("the file and stdout do not hold the same page")
	}
}

// TestRenderReportsTheSameErrorsAsValidate keeps stdout for the page, so the
// errors go to stderr, and writes no file.
func TestRenderReportsTheSameErrorsAsValidate(t *testing.T) {
	wf := writeLooprail(t, strings.Replace(goodLooprail, "{{ inputs.who }}", "{{ inputs.tag }}", 1))
	_, _, wantOut := runCLI(t, "validate", wf)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	out := filepath.Join(tmp, "p.html")
	for _, flags := range [][]string{nil, {"--raw"}, {"--out", out}} {
		code, stdout, errOut := runCLI(t, append(append([]string{"render"}, flags...), wf)...)
		if code != 2 {
			t.Errorf("%v: exit %d, want 2", flags, code)
		}
		if errOut != wantOut {
			t.Errorf("%v: stderr %q, want validate's %q", flags, errOut, wantOut)
		}
		if stdout != "" {
			t.Errorf("%v: stdout %q, want nothing", flags, stdout)
		}
	}
	if left, _ := os.ReadDir(tmp); len(left) != 0 {
		t.Errorf("render wrote %v for a file that does not load", left)
	}
	if code, _, errOut := runCLI(t, "render", filepath.Join(t.TempDir(), "missing.toml")); code != 2 || !strings.Contains(errOut, "is not valid:") {
		t.Errorf("a missing file: exit %d, stderr %q", code, errOut)
	}
}

func TestRenderReportsAChildsError(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	child := filepath.Join(dir, "child.toml")
	writeFile(t, child, "[metadata]\nspec_version = \"1.0.0\"\ndescription = \"no name\"\n[[step.a]]\nkind = \"shell\"\nrun = [\"true\"]\n")
	wf := filepath.Join(dir, "parent.toml")
	writeFile(t, wf, "[metadata]\nspec_version = \"1.0.0\"\nname = \"parent\"\n\n[[step.run]]\nkind = \"looprail\"\ndescription = \"Runs run.\"\nlooprail = "+fmt.Sprintf("%q", relative(t, child))+"\n")
	code, _, errOut := runCLI(t, "render", wf)
	if code != 2 || !strings.Contains(errOut, ".looprail: ") || !strings.Contains(errOut, "\nmetadata.name: is required") {
		t.Errorf("exit %d, stderr %q", code, errOut)
	}
}

func TestRenderUsage(t *testing.T) {
	t.Parallel()
	wf := writeRenderLooprail(t)
	for _, args := range [][]string{{"render", "a", "b"}, {"render", "--nope", "a"}, {"render", "--raw", "--out", filepath.Join(t.TempDir(), "p.html"), wf}} {
		if code, _, _ := runCLI(t, args...); code != 2 {
			t.Errorf("%v: exit %d", args, code)
		}
	}
}

// renderDefault runs render with no flags, the temp dir moved to a test dir
// and open replaced, so no browser starts.
func renderDefault(t *testing.T, wf string, h renderHooks) (int, string, string, string) {
	t.Helper()
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	var out, errOut bytes.Buffer
	code := renderWith(context.Background(), []string{wf}, &out, &errOut, h)
	return code, out.String(), errOut.String(), tmp
}

func TestRenderOpensThePageFromTheTempDir(t *testing.T) {
	wf := writeRenderLooprail(t)
	var opened []string
	code, stdout, errOut, tmp := renderDefault(t, wf, renderHooks{
		open: func(path string) error { opened = append(opened, path); return nil },
	})
	if code != 0 {
		t.Fatalf("exit %d, stderr %q", code, errOut)
	}
	if len(opened) != 1 {
		t.Fatalf("opened %v, want one page", opened)
	}
	path := opened[0]
	if filepath.Dir(path) != tmp || !strings.HasPrefix(filepath.Base(path), "looprail-demo-") || !strings.HasSuffix(path, ".html") {
		t.Errorf("the page is at %s, want looprail-demo-*.html in %s", path, tmp)
	}
	if stdout != "wrote "+path+"\n" {
		t.Errorf("stdout %q", stdout)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != renderPage(t, wf) {
		t.Error("the file and --raw do not hold the same page")
	}
}

func TestRenderServesThePageWhenNoBrowserOpens(t *testing.T) {
	wf := writeRenderLooprail(t)
	want := renderPage(t, wf)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	urls := make(chan string, 1)
	type result struct {
		code           int
		stdout, stderr string
	}
	done := make(chan result, 1)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	go func() {
		var out, errOut bytes.Buffer
		code := renderWith(ctx, []string{wf}, &out, &errOut, renderHooks{
			open:    func(string) error { return errors.New("no browser here") },
			serving: func(url string) { urls <- url },
		})
		done <- result{code, out.String(), errOut.String()}
	}()
	var url string
	select {
	case url = <-urls:
	case r := <-done:
		t.Fatalf("render returned before serving: exit %d, stderr %q", r.code, r.stderr)
	case <-time.After(10 * time.Second):
		t.Fatal("render never served the page")
	}
	if !strings.HasPrefix(url, "http://127.0.0.1:") || !strings.HasSuffix(url, "/") {
		t.Errorf("url %q", url)
	}
	resp, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(resp.Body)
	resp.Body.Close()
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusOK || string(body) != want {
		t.Errorf("GET %s: %s, and the body is not the page", url, resp.Status)
	}
	select {
	case r := <-done:
		t.Fatalf("render stopped serving before Ctrl-C: exit %d", r.code)
	default:
	}
	cancel()
	var r result
	select {
	case r = <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("render kept serving after the context ended")
	}
	if r.code != 0 {
		t.Errorf("exit %d, want 0", r.code)
	}
	if !strings.Contains(r.stderr, "could not open a browser: no browser here") {
		t.Errorf("stderr %q", r.stderr)
	}
	if !strings.Contains(r.stdout, "serving "+url) {
		t.Errorf("stdout %q does not give the url", r.stdout)
	}
}

func TestRenderRawAndOutWriteNoTempFile(t *testing.T) {
	wf := writeRenderLooprail(t)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	out := filepath.Join(t.TempDir(), "page.html")
	for _, flags := range [][]string{{"--raw"}, {"--out", out}} {
		var stdout, errOut bytes.Buffer
		code := renderWith(context.Background(), append(flags, wf), &stdout, &errOut, renderHooks{
			open: func(path string) error { t.Errorf("%v opened %s", flags, path); return nil },
		})
		if code != 0 {
			t.Errorf("%v: exit %d, stderr %q", flags, code, errOut.String())
		}
	}
	if left, _ := os.ReadDir(tmp); len(left) != 0 {
		t.Errorf("--raw or --out wrote %v to the temp dir", left)
	}
}

// writeRenderFolder writes a folder of two looprails, main running sub,
// and returns it.
func writeRenderFolder(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	sub := filepath.Join(dir, "sub.toml")
	writeFile(t, sub, renderChildLooprail)
	writeFile(t, filepath.Join(dir, "main.toml"), fmt.Sprintf(`
[metadata]
spec_version = "1.0.0"
name = "main"
description = "Builds, then runs the checks."

[[step.build]]
kind = "shell"
description = "Builds."
run = ["make"]

[[step.checks]]
kind = "looprail"
description = "Runs checks."
looprail = %q
needs = ["build"]
`, relative(t, sub)))
	writeFile(t, filepath.Join(dir, "notes.md"), "Not a looprail.\n")
	return dir
}

func TestRenderFolderWhereNothingLoads(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "a.toml"), "[metadata]\nspec_version = \"1.0.0\"\ndescription = \"no name\"\n")
	writeFile(t, filepath.Join(dir, "b.json"), "{")
	code, out, errOut := runCLI(t, "render", "--raw", dir)
	if code != 2 || out != "" {
		t.Errorf("exit %d, stdout %q, want 2 and nothing", code, out)
	}
	for _, want := range []string{"a.toml is not valid:", "b.json is not valid:", "no looprail file in " + dir + " loads"} {
		if !strings.Contains(errOut, want) {
			t.Errorf("stderr %q does not say %q", errOut, want)
		}
	}
}

func TestRenderEmptyFolder(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "README.md"), "Nothing here.\n")
	code, out, errOut := runCLI(t, "render", "--raw", dir)
	if code != 2 || out != "" || !strings.Contains(errOut, dir+" holds no looprail files") {
		t.Errorf("exit %d, stdout %q, stderr %q", code, out, errOut)
	}
}

func TestRenderWithNoArgumentAndNoLooprailsFolderFails(t *testing.T) {
	t.Chdir(t.TempDir())
	code, out, errOut := runCLI(t, "render", "--raw")
	if code != 2 || out != "" || !strings.Contains(errOut, filepath.Join(".agents", "looprails")+" is not a folder here") {
		t.Errorf("exit %d, stdout %q, stderr %q", code, out, errOut)
	}
}

func TestRenderOpensAFolderFromTheTempDir(t *testing.T) {
	dir := writeRenderFolder(t)
	var opened string
	code, _, errOut, tmp := renderDefault(t, dir, renderHooks{
		open: func(path string) error { opened = path; return nil },
	})
	if code != 0 {
		t.Fatalf("exit %d, stderr %q", code, errOut)
	}
	want := "looprail-" + filepath.Base(dir) + "-"
	page, err := os.ReadFile(opened)
	if err != nil {
		t.Fatal(err)
	}
	if string(page) != renderPage(t, dir) {
		t.Error("opened folder differs from --raw")
	}
	if filepath.Dir(opened) != tmp || !strings.HasPrefix(filepath.Base(opened), want) {
		t.Errorf("the page is at %s, want %s*.html in %s", opened, want, tmp)
	}
}

// writeBriefLooprails writes a parent with an agent gate and a looprail
// step, and the child it runs, whose agent's brief sits in a folder
// beside it, and returns the folder of both.
func writeBriefLooprails(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "gate.md"), "Check {{ inputs.tag }} & say </pre><script>alert(1)</script>.\n")
	child := filepath.Join(dir, "review.toml")
	writeFile(t, filepath.Join(dir, "briefs", "judge.md"), "Judge {{ steps.prep.outputs.notes }}.\nSecond line.\n")
	writeFile(t, child, `
[metadata]
spec_version = "1.0.0"
name = "review"

[[step.prep]]
kind = "shell"
description = "Writes notes."
run = ["echo notes"]

[step.prep.outputs]
notes = { description = "The notes.", schema = { type = "string" } }

[[step.judge]]
kind = "agent"
description = "Judges the notes."
needs = ["prep"]
agent = { name = "judge" }
brief = "briefs/judge.md"

[agents.judge]
lifetime = "step"

[[agents.judge.llm]]
command = ["claude-agent-acp"]
`)
	writeFile(t, filepath.Join(dir, "main.toml"), fmt.Sprintf(`
[metadata]
spec_version = "1.0.0"
name = "main"

[inputs.static]
tag = { description = "The tag.", schema = { type = "string" } }

[[step.gate]]
kind = "agent-gate"
description = "Checks the tag."
agent = { name = "gatekeeper" }
brief = "gate.md"
accept = "pass"

[[step.checks]]
kind = "looprail"
description = "Runs checks."
looprail = %q
needs = ["gate"]
[agents.gatekeeper]
lifetime = "step"

[[agents.gatekeeper.llm]]
command = ["claude-agent-acp"]
`, relative(t, child)))
	return dir
}

func TestRenderOutMatchesRaw(t *testing.T) {
	t.Parallel()
	for _, target := range []string{writeRenderLooprail(t), writeRenderFolder(t)} {
		out := filepath.Join(t.TempDir(), "page.html")
		code, stdout, stderr := runCLI(t, "render", "--out", out, target)
		if code != 0 || !strings.Contains(stdout, "wrote "+out) {
			t.Fatalf("render --out: exit %d, stdout %q, stderr %q", code, stdout, stderr)
		}
		page, err := os.ReadFile(out)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(page, []byte(renderPage(t, target))) {
			t.Errorf("--out and --raw differ for %s", target)
		}
	}
}
