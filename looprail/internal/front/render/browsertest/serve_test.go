package browsertest

import (
	"context"
	"os"
	"syscall"
	"testing"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/target"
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

// client is a test binary's connection to s.
func client(t *testing.T, s *Server) *shared {
	t.Helper()
	b, err := connect(s.URL)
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
	ctx, cancel := context.WithTimeout(s.b.ctx, time.Minute)
	defer cancel()
	got, err := cdp.Call(ctx, s.b.browser(), target.GetBrowserContexts, cdp.Empty{})
	if err != nil {
		t.Fatalf("browser contexts: %v", err)
	}
	var ids []string
	for _, id := range got.BrowserContextIDs {
		ids = append(ids, string(id))
	}
	return ids
}

// Two binaries of one suite share its browser and nothing in it: a page of
// one finds none of the storage a page of the other left on the same
// origin, even in the one profile each binary shares. One binary that ends
// leaves the other's pages loading, and takes its contexts with it, though
// a test of it failed before it disposed of its own. The server saw one
// launch, every tab, and the two contexts a tab opened in.
func TestTheSuitesBrowserKeepsEachBinaryApart(t *testing.T) {
	t.Parallel()
	s := serve(t)
	first, second := client(t, s), client(t, s)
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
	pid, tmp := s.PID(), s.b.tmp
	stats := s.Close()
	if stats.Launches != 1 || stats.Contexts != 2 || stats.Tabs != 4 || stats.Addresses != 4 || stats.Lost {
		t.Errorf("the server saw %+v, want 1 launch, 2 contexts, 4 tabs and 4 addresses", stats)
	}
	if stats.PeakProcesses == 0 || stats.CPUS <= 0 || stats.PeakRSSKiB <= 0 || stats.WallS < stats.LaunchS {
		t.Errorf("the server read no usage: %+v", stats)
	}
	if groupAlive(pid) {
		t.Error("a process of the browser's group outlived Close")
	}
	if _, err := os.Stat(tmp); !os.IsNotExist(err) {
		t.Errorf("the browser's folder outlived Close: %v", err)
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
	_, err := connect("ws://127.0.0.1:1/devtools/browser/none")
	if err == nil {
		t.Fatal("connected to no browser")
	}
	if want := EndpointEnv + " ws://127.0.0.1:1/"; len(err.Error()) < len(want) || err.Error()[:len(want)] != want {
		t.Errorf("the error is %q, want it to start %q", err, want)
	}
}
