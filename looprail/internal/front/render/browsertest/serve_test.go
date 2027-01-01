package browsertest

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/chromedp/cdproto/browser"
	"github.com/chromedp/cdproto/cdp"
)

// serve is a Server for one test, closed as it ends.
func serve(t *testing.T) *Server {
	t.Helper()
	Chromium(t)
	s, err := Serve()
	if err != nil {
		t.Fatalf("serve: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// binary is a test binary's connection to s.
func binary(t *testing.T, s *Server) *shared {
	t.Helper()
	b, err := connect(s.Socket)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(b.detach)
	return b
}

// load loads url in a new tab of p, as Profile.Browse does, in b.
func load(t *testing.T, b *shared, p *Profile, url string) {
	t.Helper()
	out, err := b.open(p.id, 800, 600, 20*time.Second, url, tab{test: t.Name()})
	if err != nil {
		t.Fatalf("browser: %s: %v", url, err)
	}
	verdict(t, url, out)
}

// contextsOf are the browser contexts s holds, its default one left out.
func contextsOf(t *testing.T, s *Server) []string {
	t.Helper()
	res, err := s.call("Target.getBrowserContexts", time.Minute)
	if err != nil {
		t.Fatalf("browser contexts: %v", err)
	}
	var got struct {
		BrowserContextIDs []string `json:"browserContextIds"`
	}
	if err := json.Unmarshal(res, &got); err != nil {
		t.Fatal(err)
	}
	return got.BrowserContextIDs
}

// Two binaries of one suite share its browser and nothing in it: a page of
// one finds none of the storage a page of the other left on the same
// origin, even in the one profile each binary shares. One binary that ends
// leaves the other's pages loading, and takes its contexts with it, though
// a test of it failed before it disposed of its own. The server saw one
// launch, every context, tab and navigation, and the binaries' calls.
func TestTheSuitesBrowserKeepsEachBinaryApart(t *testing.T) {
	t.Parallel()
	s := serve(t)
	first, second := binary(t, s), binary(t, s)
	mine, err := first.newProfile()
	if err != nil {
		t.Fatal(err)
	}
	theirs, err := second.newProfile()
	if err != nil {
		t.Fatal(err)
	}
	load(t, first, mine, testPage(t, 0, `localStorage.setItem("k", "v"); sessionStorage.setItem("k", "v"); return "";`))
	load(t, first, mine, testPage(t, 0, `return localStorage.getItem("k") === "v" ? "" : "no k in its own profile";`))
	load(t, second, theirs, testPage(t, 0, `return localStorage.getItem("k") === null && sessionStorage.getItem("k") === null ? "" : "k leaked across binaries";`))
	if _, err := first.newProfile(); err != nil { // a context a failed test left
		t.Fatal(err)
	}
	if got := len(contextsOf(t, s)); got != 3 {
		t.Fatalf("the browser holds %d contexts, want 3", got)
	}
	first.detach()
	if got := contextsOf(t, s); len(got) != 1 || got[0] != string(theirs.id) {
		t.Fatalf("after one binary ended the browser holds %v, want only %s", got, theirs.id)
	}
	load(t, second, theirs, testPage(t, 0, `return "";`))
	second.detach()
	if got := contextsOf(t, s); len(got) != 0 {
		t.Fatalf("after both binaries ended the browser holds %v", got)
	}
	pid, tmp, dir := s.PID(), s.tmp, s.dir
	stats := s.Close()
	if stats.Launches != 1 || stats.Contexts != 3 || stats.Tabs != 4 || stats.Navigations != 4 || stats.Calls < 4*stats.Tabs || stats.Lost {
		t.Errorf("the server saw %+v, want 1 launch, 3 contexts, 4 tabs, 4 navigations and their calls", stats)
	}
	if stats.PeakProcesses == 0 || stats.CPUS <= 0 || stats.PeakRSSKiB <= 0 || stats.WallS < stats.LaunchS {
		t.Errorf("the server read no usage: %+v", stats)
	}
	if groupAlive(pid) {
		t.Error("a process of the browser's group outlived Close")
	}
	for _, d := range []string{tmp, dir} {
		if _, err := os.Stat(d); !os.IsNotExist(err) {
			t.Errorf("the folder %s outlived Close: %v", d, err)
		}
	}
}

// A browser that ends before the suite stops it is lost, and Close still
// leaves none of its group.
func TestTheSuitesBrowserNotesItsEnd(t *testing.T) {
	t.Parallel()
	s := serve(t)
	pid := s.PID()
	if err := syscall.Kill(-pid, syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	select {
	case <-s.Lost():
	case <-time.After(time.Minute):
		t.Fatal("the server did not see its browser end")
	}
	if stats := s.Close(); !stats.Lost {
		t.Errorf("the server saw %+v, want it lost", stats)
	}
	if groupAlive(pid) {
		t.Error("a process of the browser's group outlived Close")
	}
}

// A binary pointed at an address where no browser answers fails at once,
// naming the variable and the address, rather than launching one.
func TestTheSuitesBrowserMustAnswer(t *testing.T) {
	t.Parallel()
	none := filepath.Join(t.TempDir(), "cdp")
	_, err := connect(none)
	if err == nil {
		t.Fatal("connected to no browser")
	}
	if want := EndpointEnv + " " + none; len(err.Error()) < len(want) || err.Error()[:len(want)] != want {
		t.Errorf("the error is %q, want it to start %q", err, want)
	}
}

// The suite's browser opens no DevTools port: Chromium speaks on its pipe
// alone, and the socket the binaries connect to is in a folder only this
// user may open. A binary cannot close the browser for the others.
func TestTheSuitesBrowserListensOnNoPort(t *testing.T) {
	t.Parallel()
	s := serve(t)
	cmdline, err := os.ReadFile(filepath.Join("/proc", strconv.Itoa(s.PID()), "cmdline"))
	if err != nil {
		t.Fatal(err)
	}
	// Chromium writes its arguments back as one line, so they are read as
	// words.
	args := strings.Fields(strings.ReplaceAll(string(cmdline), "\x00", " "))
	if slices.ContainsFunc(args, func(a string) bool { return strings.HasPrefix(a, "--remote-debugging-port") }) || !slices.Contains(args, "--remote-debugging-pipe") {
		t.Errorf("chromium runs with %q, want the pipe and no port", args)
	}
	dir, err := os.Stat(filepath.Dir(s.Socket))
	if err != nil {
		t.Fatal(err)
	}
	if dir.Mode().Perm() != 0o700 {
		t.Errorf("the socket's folder has mode %v, want 0700", dir.Mode().Perm())
	}
	b := binary(t, s)
	ctx, cancel := context.WithTimeout(b.ctx, time.Minute)
	defer cancel()
	if _, err := cdp.Call(ctx, b.browser(), browser.Close, cdp.Empty{}); err == nil {
		t.Error("a binary closed the suite's browser")
	}
	if _, err := s.call("Browser.getVersion", time.Minute); err != nil {
		t.Errorf("the browser stopped answering: %v", err)
	}
}
