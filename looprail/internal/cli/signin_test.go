package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/agent/acptest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/mcpserver"
	"github.com/SkyG-Org/Looprail/looprail/internal/harnessauth"
	"github.com/SkyG-Org/Looprail/looprail/internal/mcpauth"
	"github.com/SkyG-Org/Looprail/looprail/internal/mcpauth/mcpauthtest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

// signInLooprail is a looprail whose one step calls search on the MCP
// server at url, which demands an OAuth sign-in (LRP-0046).
func signInLooprail(url string) string {
	return fmt.Sprintf(`[metadata]
spec_version = %q
name = "signin"

[mcp-servers.tracker]
url = %q
auth = { type = "oauth" }

[[step.find]]
kind = "mcp"
description = "Finds the open issues."
server = "tracker"
tool = "search"
arguments = { query = "open" }
`, spec.Version, url)
}

// stdLine is what these tests read of a line of run --std.
type stdLine struct {
	Event, ID, Reply, Error, Field string
	Servers                        []events.AuthorizeServer
}

func stdLines(out *lockedBuffer) []stdLine {
	var lines []stdLine
	for line := range strings.Lines(out.String()) {
		var l stdLine
		if json.Unmarshal([]byte(line), &l) == nil {
			lines = append(lines, l)
		}
	}
	return lines
}

// A paste with no address on the stdin of run --std is refused on
// authorize.url, and the whole address signs in with no error.
func TestStdPasteSignsIn(t *testing.T) {
	t.Parallel()
	srv := mcpauthtest.Start(t, mcpauthtest.Options{})
	dir := filepath.Join(t.TempDir(), "run")
	cmd := exec.Command(os.Args[0], "run", "--std", "--dir", dir, writeLooprail(t, signInLooprail(srv.URL)))
	cmd.Env = append(os.Environ(), asCLIEnv+"=1", rundir.RunDirEnv+"="+filepath.Join(t.TempDir(), "runs"))
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, wait := startAnotherWith(t, cmd, stdin)
	var form stdLine
	waitfor.WaitFor(t, "the sign-in form's link", func() bool {
		for _, l := range stdLines(stdout) {
			if l.Event == "authorize" && len(l.Servers) == 1 && l.Servers[0].Link != "" {
				form = l
				return true
			}
		}
		return false
	})
	send := func(id, url string) {
		b, _ := json.Marshal(map[string]any{"id": id, "authorize": events.AuthorizeChoice{Form: form.ID, Action: events.AuthorizePaste, URL: url}})
		if _, err := stdin.Write(append(b, '\n')); err != nil {
			t.Fatal(err)
		}
	}
	refused := func(id string) string {
		for _, l := range stdLines(stdout) {
			if l.Event == "error" && l.Reply == id {
				return l.Error + " " + l.Field
			}
		}
		return ""
	}
	send("bare", "")
	waitfor.WaitFor(t, "the paste with no address to be refused", func() bool { return refused("bare") != "" })
	if got := refused("bare"); got != events.BadInput+" authorize.url" {
		t.Errorf("the paste with no address: %s", got)
	}
	pasted, err := mcpauthtest.Browse(form.Servers[0].Link)
	if err != nil {
		t.Fatal(err)
	}
	send("pasted", pasted)
	if err := wait(); err != nil {
		t.Fatalf("the run: %v\nstdout %s", err, stdout)
	}
	if got := refused("pasted"); got != "" {
		t.Errorf("the paste: %s", got)
	}
	if s := stepOf(t, dir, "find"); s.Status != engine.Passed || srv.Calls.Load() != 1 {
		t.Errorf("find %+v, calls %d", s, srv.Calls.Load())
	}
}

// The page of run --web refuses a paste with no address with 400, and
// answers the whole address with ok.
func TestWebPasteSignsIn(t *testing.T) {
	t.Setenv(rundir.RunDirEnv, filepath.Join(t.TempDir(), "runs"))
	srv := mcpauthtest.Start(t, mcpauthtest.Options{})
	dir := filepath.Join(t.TempDir(), "run")
	r := startWeb(t, context.Background(), "--dir", dir, writeLooprail(t, signInLooprail(srv.URL)))
	page := follow(t, r.url)
	var form map[string]any
	var link string
	page.find(t, "the sign-in form's link", func(m map[string]any) bool {
		form = requestOf(m, "authorize")
		a, _ := form["authorize"].(map[string]any)
		servers, _ := a["servers"].([]any)
		if len(servers) == 1 {
			link, _ = servers[0].(map[string]any)["link"].(string)
		}
		return link != ""
	})
	if code, body := r.post(map[string]any{"id": form["id"], "authorize": map[string]any{"action": "paste"}}); code != http.StatusBadRequest {
		t.Errorf("a paste with no address: %d %v", code, body)
	}
	pasted, err := mcpauthtest.Browse(link)
	if err != nil {
		t.Fatal(err)
	}
	if code, body := r.post(map[string]any{"id": form["id"], "authorize": map[string]any{"action": "paste", "url": pasted}}); code != http.StatusOK || body["ok"] != true {
		t.Errorf("the paste: %d %v", code, body)
	}
	if res := r.exit(); res.code != 0 {
		t.Fatalf("exit %d\nstderr: %s", res.code, res.stderr)
	}
	if s := stepOf(t, dir, "find"); s.Status != engine.Passed || srv.Calls.Load() != 1 {
		t.Errorf("find %+v, calls %d", s, srv.Calls.Load())
	}
}

// provide_looprail_input refuses a paste with no address before it sends
// it, and passes the whole address on with no error.
func TestMCPPasteSignsIn(t *testing.T) {
	t.Parallel()
	srv := mcpauthtest.Start(t, mcpauthtest.Options{})
	project := t.TempDir()
	writeProjectLooprail(t, project, "signin.toml", signInLooprail(srv.URL))
	h := startMCPIn(t, homeEnviron(t, rundir.RunDirEnv+"="+filepath.Join(t.TempDir(), "runs")), project)
	st := h.start(map[string]any{"file": ".agents/looprails/signin.toml"})
	var form mcpserver.RequestOutput
	waitfor.WaitFor(t, "the sign-in form's link", func() bool {
		h.ok("get_looprail_status", map[string]any{"run_id": st.ID, "wait_seconds": 1}, &st)
		for _, p := range st.Pending {
			if p.Authorize != nil && len(p.Authorize.Servers) == 1 && p.Authorize.Servers[0].Link != "" {
				form = p
				return true
			}
		}
		return false
	})
	if msg := h.fails("provide_looprail_input", map[string]any{"run_id": st.ID, "id": form.ID, "authorize": map[string]any{"action": "paste"}}); !strings.Contains(msg, "authorize.url") {
		t.Errorf("a paste with no address: %s", msg)
	}
	pasted, err := mcpauthtest.Browse(form.Authorize.Servers[0].Link)
	if err != nil {
		t.Fatal(err)
	}
	h.provide(map[string]any{"run_id": st.ID, "id": form.ID, "authorize": map[string]any{"action": "paste", "url": pasted}})
	h.waitState(st.ID, "passed")
	if srv.Calls.Load() != 1 {
		t.Errorf("calls %d", srv.Calls.Load())
	}
}

// mcp --project, served from another folder, keeps a run's grants beside
// the runs folder that holds the run, which is where list --project and the
// sign-in from the list read and write them: the project's own with no
// shared runs folder, and the one a relative LOOPRAIL_RUN_DIR names against
// the server's working directory, not the project.
func TestMCPProjectGrantsBesideItsRunsFromAnotherDir(t *testing.T) {
	t.Parallel()
	for name, runDir := range map[string]string{"unset": "", "relative": "runs"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			srv := mcpauthtest.Start(t, mcpauthtest.Options{})
			env := homeEnviron(t, rundir.RunDirEnv+"="+runDir)
			env.wd = t.TempDir()
			project := t.TempDir()
			writeProjectLooprail(t, project, "signin.toml", signInLooprail(srv.URL))
			h := startMCPIn(t, env, project)
			st := h.start(map[string]any{"file": ".agents/looprails/signin.toml"})
			if got, want := filepath.Dir(st.Dir), env.runsDir(project); got != want {
				t.Fatalf("runs folder %s, want %s", got, want)
			}
			var form mcpserver.RequestOutput
			waitfor.WaitFor(t, "the sign-in form's link", func() bool {
				h.ok("get_looprail_status", map[string]any{"run_id": st.ID, "wait_seconds": 1}, &st)
				for _, p := range st.Pending {
					if p.Authorize != nil && len(p.Authorize.Servers) == 1 && p.Authorize.Servers[0].Link != "" {
						form = p
						return true
					}
				}
				return false
			})
			pasted, err := mcpauthtest.Browse(form.Authorize.Servers[0].Link)
			if err != nil {
				t.Fatal(err)
			}
			h.provide(map[string]any{"run_id": st.ID, "id": form.ID, "authorize": map[string]any{"action": "paste", "url": pasted}})
			h.waitState(st.ID, "passed")
			grants := env.grants(project).Dir
			if want := mcpauth.Dir(filepath.Dir(st.Dir)); grants != want {
				t.Errorf("list's grants folder %s, want %s beside the runs", grants, want)
			}
			if entries, err := os.ReadDir(grants); err != nil || len(entries) == 0 {
				t.Errorf("no grant in %s: %v", grants, err)
			}
		})
	}
}

// The harness records of a run an mcp --project server started from
// another folder land in the same auth folder as its grants, beside the
// runs folder a relative LOOPRAIL_RUN_DIR names against the server's
// working directory, where doctor and list given --project read them.
func TestMCPProjectHarnessRecordsBesideItsRunsFromAnotherDir(t *testing.T) {
	t.Parallel()
	flags := []string{"-auth-methods", acptest.AuthDevice}
	harness := acptest.Command(t, "TestFakeAgent", flags...)
	env := homeEnviron(t, rundir.RunDirEnv+"=runs")
	env.wd = t.TempDir()
	project := t.TempDir()
	writeFile(t, filepath.Join(catalog.LooprailsDir(project), "brief.md"), "Code.")
	writeProjectLooprail(t, project, "loop.toml", fmt.Sprintf(`[metadata]
spec_version = %q
name = "loop"

[[step.code]]
kind = "agent"
description = "Codes."
agent = { name = "coder" }
brief = "brief.md"
`, spec.Version)+namedAgent("coder", agentVector(t, flags...), ""))
	h := startMCPIn(t, env, project)
	st := h.start(map[string]any{"file": ".agents/looprails/loop.toml"})
	// The step's session checks its harness first, whatever its prompt
	// then does.
	waitfor.WaitFor(t, "the step to end", func() bool {
		h.ok("get_looprail_status", map[string]any{"run_id": st.ID, "wait_seconds": 1}, &st)
		return st.State == "passed" || len(st.Pending) > 0
	})
	records := env.harnessRecords(project)
	if want := harnessauth.StoreIn(mcpauth.Dir(filepath.Join(env.wd, "runs"))).Dir; records.Dir != want {
		t.Errorf("doctor's records folder %s, want %s", records.Dir, want)
	}
	if rec, err := records.Load(harnessauth.Key(harness)); err != nil || rec == nil {
		t.Errorf("no record of the run's harness in %s: %+v, %v", records.Dir, rec, err)
	}
}

// A registration answer the go-sdk cannot read, which holds the client's
// secret, shows on the form of run --std as its failure, and no byte of it
// reaches the events or any file of the run: its folder, or the runs
// folder, where the events of a run at its sign-in are kept until it
// starts.
func TestStdHidesAnUnreadableRegistration(t *testing.T) {
	t.Parallel()
	const secret = "Zx9q7Lm"
	srv := mcpauthtest.Start(t, mcpauthtest.Options{RegisterStatus: http.StatusCreated, RegisterBody: `{"client_id":"c-Wq3","client_secret":"` + secret + `","redirect_uris":"x"}`})
	dir, runs := filepath.Join(t.TempDir(), "run"), filepath.Join(t.TempDir(), "runs")
	cmd := exec.Command(os.Args[0], "run", "--std", "--dir", dir, writeLooprail(t, signInLooprail(srv.URL)))
	cmd.Env = append(os.Environ(), asCLIEnv+"=1", rundir.RunDirEnv+"="+runs)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, wait := startAnotherWith(t, cmd, stdin)
	var form stdLine
	waitfor.WaitFor(t, "the failed sign-in form", func() bool {
		for _, l := range stdLines(stdout) {
			if l.Event == "authorize" && len(l.Servers) == 1 && l.Servers[0].State == events.AuthorizeFailed {
				form = l
				return true
			}
		}
		return false
	})
	const want = "failed to decode successful registration response: the registration endpoint's answer could not be read"
	if !strings.HasSuffix(form.Servers[0].Error, want) {
		t.Errorf("the failure %q", form.Servers[0].Error)
	}
	parts := []string{secret, "c-Wq3", "redirect_uris"}
	// leaks reports each file of the run that holds a byte of the answer,
	// and returns those that hold the failure.
	leaks := func(when string) (holding []string) {
		for _, root := range []string{dir, runs} {
			filepath.Walk(root, func(p string, info os.FileInfo, err error) error {
				if err != nil || info.IsDir() {
					return nil
				}
				b, _ := os.ReadFile(p)
				if strings.Contains(string(b), want) {
					holding = append(holding, p)
				}
				for _, part := range parts {
					if strings.Contains(string(b), part) {
						t.Errorf("%s, %s holds %q", when, p, part)
					}
				}
				return nil
			})
		}
		return holding
	}
	if holding := leaks("on the form"); len(holding) == 0 {
		t.Error("no file of the run holds the failure the form shows, so none of its events was read")
	}
	b, _ := json.Marshal(map[string]any{"id": "cancel", "authorize": events.AuthorizeChoice{Form: form.ID, Action: events.AuthorizeCancel}})
	if _, err := stdin.Write(append(b, '\n')); err != nil {
		t.Fatal(err)
	}
	wait()
	for _, part := range parts {
		if strings.Contains(stdout.String(), part) {
			t.Errorf("the events hold %q", part)
		}
	}
	leaks("once the run ended")
}
