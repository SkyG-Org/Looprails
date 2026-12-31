package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/jsonschema-go/jsonschema"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
)

// noOpenLine is the page's address --no-open printed: stdout's only line.
func noOpenLine(t *testing.T, stdout string) webAddress {
	t.Helper()
	if strings.Count(stdout, "\n") != 1 || !strings.HasSuffix(stdout, "\n") {
		t.Fatalf("stdout is not one line: %q", stdout)
	}
	var a webAddress
	dec := json.NewDecoder(strings.NewReader(stdout))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&a); err != nil {
		t.Fatalf("stdout %q: %v", stdout, err)
	}
	if !strings.HasPrefix(a.URL, "http://"+a.Addr+"/") || !strings.HasSuffix(a.URL, "/") {
		t.Errorf("url %q does not go with addr %q", a.URL, a.Addr)
	}
	return a
}

// getOK checks that the page at url answers 200.
func getOK(t *testing.T, url string) {
	t.Helper()
	resp, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Errorf("GET %s: %d", url, resp.StatusCode)
	}
}

// run --web --no-open starts no browser, and prints the page's address,
// on the port --addr names, as one line of JSON on stdout before the page
// is used.
func TestWebNoOpenPrintsTheAddressAndOpensNoBrowser(t *testing.T) {
	t.Parallel()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	wf := writeLooprail(t, `
[metadata]
spec_version = "1.0.0"
name = "asks"

[[step.ask]]
kind = "human"
description = "Asks."
ask = "Go on?"
`)
	opts, err := parseRunArgs([]string{"--web", "--no-open", "--addr", port, "--dir", filepath.Join(t.TempDir(), "run"), wf}, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	opts.yes = true
	var opened atomic.Bool
	var stdout, stderr lockedBuffer
	served := make(chan string, 1)
	done := make(chan int, 1)
	h := webHooks{
		open:    func(string) error { opened.Store(true); return nil },
		serving: func(u string) { served <- u },
		listen:  func(string, string) (net.Listener, error) { return ln, nil },
	}
	go func() { done <- runWeb(context.Background(), opts, strings.NewReader(""), &stdout, &stderr, h) }()
	var url string
	select {
	case url = <-served:
	case code := <-done:
		t.Fatalf("run --web ended before serving: exit %d, stderr %s", code, stderr.String())
	case <-time.After(30 * time.Second):
		t.Fatal("run --web never served the page")
	}
	a := noOpenLine(t, stdout.String())
	if a.URL != url || a.Addr != "127.0.0.1:"+port {
		t.Errorf("printed %+v, served at %s on port %s", a, url, port)
	}
	getOK(t, a.URL)
	q := follow(t, a.URL).findRequest(t, "question")
	reply(t, a.URL, "answer", map[string]any{"id": q["id"], "text": "yes"})
	select {
	case code := <-done:
		if code != 0 {
			t.Fatalf("exit %d\nstderr: %s", code, stderr.String())
		}
	case <-time.After(30 * time.Second):
		t.Fatal("run --web never exited")
	}
	if opened.Load() {
		t.Error("run --web --no-open opened a browser")
	}
	if got := stdout.String(); got != fmt.Sprintf("{\"url\":%q,\"addr\":%q}\n", url, a.Addr) {
		t.Errorf("stdout %q", got)
	}
	errOut := stderr.String()
	if !strings.Contains(errOut, "looprail: following the run at "+url+"\n") || strings.Contains(errOut, "could not open a browser") {
		t.Errorf("stderr %s", errOut)
	}
}

// runs status --web --no-open prints the page's address as run --web
// --no-open does, and starts no browser.
func TestStatusWebNoOpenPrintsTheAddress(t *testing.T) {
	t.Parallel()
	project := t.TempDir()
	writeDeadRun(t, filepath.Join(rundir.RunsDir(project), "wf-abc"))
	statusWebNoOpen(t, "--project", project, "wf-abc")
}

// statusWebNoOpen runs runs status --web --no-open with args, and checks it
// prints the address of the page it serves, which answers, and starts no
// browser.
func statusWebNoOpen(t *testing.T, args ...string) {
	t.Helper()
	var opened atomic.Bool
	var stdout, stderr lockedBuffer
	hold := make(chan struct{})
	served := make(chan string, 1)
	done := make(chan int, 1)
	h := webHooks{
		open: func(string) error { opened.Store(true); return nil },
		serving: func(u string) {
			served <- u
			<-hold
		},
	}
	go func() {
		done <- statusWith(context.Background(), append([]string{"--web", "--no-open"}, args...), strings.NewReader(""), &stdout, &stderr, h)
	}()
	var url string
	select {
	case url = <-served:
	case code := <-done:
		t.Fatalf("status --web ended before serving: exit %d, stderr %s", code, stderr.String())
	case <-time.After(30 * time.Second):
		t.Fatal("status --web never served the page")
	}
	a := noOpenLine(t, stdout.String())
	if a.URL != url || !strings.HasPrefix(a.Addr, "127.0.0.1:") {
		t.Errorf("printed %+v, served at %s", a, url)
	}
	getOK(t, a.URL)
	close(hold)
	select {
	case <-done:
	case <-time.After(time.Minute):
		t.Fatal("status --web did not exit")
	}
	if opened.Load() {
		t.Error("status --web --no-open opened a browser")
	}
	noOpenLine(t, stdout.String())
	if strings.Contains(stderr.String(), "could not open a browser") {
		t.Errorf("stderr %s", stderr.String())
	}
}

// webOutputCases are a call with --web --no-open of each command with
// --no-open, whose help --json declares the line as its json_output.
var webOutputCases = map[string]func(t *testing.T) []string{
	"run": func(t *testing.T) []string {
		return []string{"run", "--web", "--no-open", "--yes", "--dir", filepath.Join(t.TempDir(), "run"), writeLooprail(t, schemaLooprail)}
	},
	"runs status": func(t *testing.T) []string {
		dir := filepath.Join(t.TempDir(), "dead-run")
		writeDeadRun(t, dir)
		return []string{"runs", "status", "--web", "--no-open", dir}
	},
	"runs resume": func(t *testing.T) []string {
		args := detachedResumeArgs(t)
		return append([]string{"runs", "resume", "--web", "--no-open"}, args[4:]...)
	},
}

// TestHelpJSONWebOutputSchemasFitTheOutput checks the line each command
// with --no-open prints with --web --no-open against the json_output help
// --json gives for it, which each such command has.
func TestHelpJSONWebOutputSchemasFitTheOutput(t *testing.T) {
	schemas := map[string]*jsonschema.Schema{}
	for _, c := range helpJSONDoc(t, "--json").Commands {
		if !slices.ContainsFunc(c.Flags, func(f FlagDoc) bool { return f.Name == "--no-open" }) {
			continue
		}
		if c.JSONOutput == nil {
			t.Errorf("%s has --no-open and no json_output", c.Name)
			continue
		}
		schemas[c.Name] = c.JSONOutput
	}
	for _, name := range slices.Sorted(maps.Keys(schemas)) {
		if webOutputCases[name] == nil {
			t.Errorf("%s has --no-open and no case in webOutputCases", name)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(webOutputCases)) {
		t.Run(name, func(t *testing.T) {
			args := webOutputCases[name](t)
			_, out, errOut := runCLI(t, args...)
			line, _, _ := strings.Cut(out, "\n")
			var got any
			if err := json.Unmarshal([]byte(line), &got); err != nil {
				t.Fatalf("%v: %v\n%s%s", args, err, out, errOut)
			}
			schema, ok := schemas[name]
			if !ok {
				t.Fatalf("%s has a case and no --no-open", name)
			}
			r, err := schema.Resolve(nil)
			if err != nil {
				t.Fatal(err)
			}
			if err := r.Validate(got); err != nil {
				t.Errorf("%v does not fit its schema: %v\n%s", args, err, out)
			}
		})
	}
}

// run --web --no-open asks on stderr which looprail a bare name of both the
// project and the home means, so stdout holds the page's address alone.
func TestWebNoOpenAsksWhichLooprailOnStderr(t *testing.T) {
	f := newListFixture(t)
	t.Chdir(f.project)
	f.add(t, f.project, "checks.toml", schemaLooprail)
	f.add(t, f.home, "checks.toml", schemaLooprail)
	var stdout, stderr bytes.Buffer
	args := []string{"run", "--web", "--no-open", "--yes", "--dir", filepath.Join(t.TempDir(), "run"), "checks"}
	if code := Run(context.Background(), args, strings.NewReader("1\n"), &stdout, &stderr); code != 0 {
		t.Fatalf("exit %d\nstdout: %s\nstderr: %s", code, stdout.String(), stderr.String())
	}
	noOpenLine(t, stdout.String())
	if !strings.Contains(stderr.String(), "Run which looprail [1-2]? ") {
		t.Errorf("stderr %s", stderr.String())
	}
}
