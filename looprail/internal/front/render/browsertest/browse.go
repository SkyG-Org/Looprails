// Package browsertest runs page tests in headless Chromium, one per test
// binary or one a suite shares, and component tests in Node with jsdom: a
// browser page passes when its checks mark the body data-test="passed",
// and fails with its data-failure text. A load ends as soon as the page
// sets either, so its virtual time budget only caps a page that never
// does. Only tests and browserd import it. Headless Chromium and jsdom
// component runs for every page's tests go through it.
//
// A test binary starts its Chromium on the first page a test opens and
// drives it with chromedp. The TestMain of each package that opens pages
// calls Run, which stops it when the tests end. When EndpointEnv names a
// browser that a suite owns, as `looprail-dev check web` does with
// browserd, the binary connects to that one instead: it launches none, and
// as it ends it disposes of every browser context it made and leaves the
// browser running for the suite to stop. Serve starts such a browser. The
// binaries of one suite share its browser but no context, so no storage:
// each binary's Shared profile is its own.
//
// Each page opens in a tab of a browser context of its own, so pages share
// no storage unless a test opens them in one NewProfile, as a reload does,
// or a package opens every page in the one Shared profile of its test
// binary, which saves the cost of a context per page. A Tab loads one page
// after another in one tab, which saves the cost of a tab per page.
// Dark mode, reduced motion and exact viewport sizing are emulated per tab
// with Dark, ReducedMotion and ExactViewport, never set as browser flags.
// SiteHost resolves to this machine, so a page served at
// http://looprails.io:<port>/ is served as the site.
//
// Components runs a suite of *.component.ts tests in
// Node against Go-generated fixtures, using the pinned jsdom modules named
// by LOOPRAIL_PAGE_MODULES; it skips locally when node or
// LOOPRAIL_PAGE_MODULES is unset and fails in CI. Replay reports whether a comma-separated group
// name is set in LOOPRAIL_BROWSER_REPLAY so migrated browser assertions can
// run alongside their component proofs.
//
// A page test that shares no files, server or global state calls
// t.Parallel(). At most half of GOMAXPROCS tabs, and at least two, run at
// once. Under -race or with CI set, at most a quarter of GOMAXPROCS tabs,
// and at least two, run at once, and a tab gets 8 times its virtual time
// budget in real time rather than 4.5.
package browsertest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"maps"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/chromedp/cdproto/browser"
	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/emulation"
	"github.com/chromedp/cdproto/page"
	cdpruntime "github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/cdproto/target"
	"github.com/chromedp/chromedp"
)

func Chromium(t testing.TB) {
	t.Helper()
	if _, err := exec.LookPath("chromium"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("chromium not found; nix develop provides it")
		}
		t.Skip("chromium not found; run the test in nix develop")
	}
}

// SiteHost is the site's host, which the browser resolves to 127.0.0.1.
const SiteHost = "looprails.io"

// EndpointEnv names the unix socket of a Chromium that the suite running
// the tests owns, the one Serve starts. Unset, each test binary launches a
// Chromium of its own.
const EndpointEnv = "LOOPRAIL_BROWSER"

type Option func(*tab)

func Dark(c *tab) {
	c.media = append(c.media, &emulation.MediaFeature{Name: "prefers-color-scheme", Value: "dark"})
}

func ReducedMotion(c *tab) {
	c.media = append(c.media, &emulation.MediaFeature{Name: "prefers-reduced-motion", Value: "reduce"})
}

// ExactViewport makes size the page's viewport, excluding window decorations.
func ExactViewport(c *tab) { c.viewport = true }

type tab struct {
	viewport bool
	media    []*emulation.MediaFeature
	test     string
}

var (
	bodyTag = regexp.MustCompile(`<body[^>]*>`)
	failure = regexp.MustCompile(`data-failure="([^"]*)"`)
)

// Profile is a browser context: its tabs share storage, so a test can
// reload a page and see what it stored.
type Profile struct {
	id cdp.BrowserContextID
}

func NewProfile(t testing.TB) *Profile {
	t.Helper()
	b := start(t)
	p, err := b.newProfile()
	if err != nil {
		t.Fatalf("browser context: %v", err)
	}
	t.Cleanup(func() { b.dispose(p.id) })
	return p
}

var (
	sharedMu      sync.Mutex
	sharedProfile *Profile
)

// Shared is the one Profile of the test binary: it lives until Run
// returns, not until one test ends, so its tabs share storage with the
// pages of every test that uses it. A package whose pages write no storage
// and need none cleared uses it, as a context of its own costs each page
// about half a CPU-second.
func Shared(t testing.TB) *Profile {
	t.Helper()
	b := start(t)
	sharedMu.Lock()
	defer sharedMu.Unlock()
	if sharedProfile == nil {
		p, err := b.newProfile()
		if err != nil {
			t.Fatalf("browser context: %v", err)
		}
		sharedProfile = p
	}
	return sharedProfile
}

func (b *shared) newProfile() (*Profile, error) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	defer trace(Span{Kind: "context"}, time.Now())
	res, err := cdp.Call(ctx, b.browser(), target.CreateBrowserContext, target.CreateBrowserContextParams{})
	if err != nil {
		return nil, err
	}
	b.contextsMu.Lock()
	b.contexts[res.BrowserContextID] = true
	b.contextsMu.Unlock()
	return &Profile{id: res.BrowserContextID}, nil
}

// dispose disposes of the context id, once: its tabs close with it.
func (b *shared) dispose(id cdp.BrowserContextID) {
	b.contextsMu.Lock()
	made := b.contexts[id]
	delete(b.contexts, id)
	b.contextsMu.Unlock()
	if !made {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	defer trace(Span{Kind: "dispose context"}, time.Now())
	_, _ = cdp.Call(ctx, b.browser(), target.DisposeBrowserContext, target.DisposeBrowserContextParams{BrowserContextID: id})
}

func Browse(t testing.TB, budget time.Duration, size, url string, opts ...Option) string {
	t.Helper()
	return NewProfile(t).Browse(t, budget, size, url, opts...)
}

// The page's checks run in virtual time, which a loaded machine can take
// far longer than the budget to spend, so the wall-clock deadline in open
// only catches a tab that hangs.
func (p *Profile) Browse(t testing.TB, budget time.Duration, size, url string, opts ...Option) string {
	t.Helper()
	c := options(opts)
	c.test = t.Name()
	width, height := parseSize(t, size)
	b := start(t)
	b.slots <- struct{}{}
	defer func() { <-b.slots }()
	out, err := b.open(p.id, width, height, budget, url, c)
	if err != nil {
		t.Fatalf("browser: %s: %v", url, err)
	}
	return verdict(t, url, out)
}

// Drive opens a tab, in a browser context of its own, and runs fn with the
// tab's chromedp context, for a test that acts in a page rather than waits
// for its checks' verdict, as one that answers in a frame of another
// origin: chromedp.Targets lists that frame's own target, and
// chromedp.NewContext with chromedp.WithTargetID drives it. fn has timeout
// in real time. The tab closes when fn returns, and an error of fn fails
// the test.
func Drive(t testing.TB, timeout time.Duration, fn func(ctx context.Context) error) {
	t.Helper()
	p := NewProfile(t)
	b := start(t)
	b.slots <- struct{}{}
	defer func() { <-b.slots }()
	o, err := b.newTab(p.id, 1280, 800)
	if err != nil {
		t.Fatalf("browser: new tab: %v", err)
	}
	defer o.close()
	ctx, cancel := context.WithTimeout(o.ctx, timeout)
	defer cancel()
	if err := fn(ctx); err != nil {
		t.Fatalf("browser: %v", err)
	}
}

// Tab is one tab, in a browser context of its own, that loads one page
// after another: each load after the first sets the window to its size
// and its media, and clears the local and session storage the page before
// it left, so it sees what a new tab would. The loads share a renderer,
// which a new tab per load would start again. The tab holds one of the
// binary's tab slots until Close, or until the test that opened it ends,
// so a test that opens a second tab closes the first.
type Tab struct {
	b     *shared
	p     *Profile
	o     *openTab
	close func()
}

func NewTab(t testing.TB) *Tab {
	t.Helper()
	p := NewProfile(t)
	b := start(t)
	b.slots <- struct{}{}
	tab := &Tab{b: b, p: p}
	tab.close = sync.OnceFunc(func() {
		if tab.o != nil {
			tab.o.close()
		}
		<-b.slots
	})
	t.Cleanup(tab.Close)
	return tab
}

// Close closes the tab and frees its slot. A Pooled tab goes back to the
// pool instead, unless its test failed.
func (tb *Tab) Close() { tb.close() }

// pooledTab is an idle tab of the binary's pool, in its own context.
type pooledTab struct {
	p *Profile
	o *openTab
}

// Pooled is a Tab the test borrows from the binary's pool of idle tabs,
// or a new one when none is idle, each in a browser context of its own.
// It loads as a Tab does: each load after the tab's first sets the window
// to its size and its media, and clears the local and session storage the
// page before it left, whichever test loaded that page. As each tab has a
// context of its own, no other tab sees that storage in the meantime. The
// test gives the tab back as it ends, or at Close: the tab clears what its
// page stored and leaves it for about:blank. A test that failed closes the
// tab with its context instead, so no later test meets what it left, and so
// does a tab whose history holds more than maxHistory entries.
//
// A borrowed tab starts with the history of the pages before it, at most
// maxHistory entries and one, so a test that goes back or forward past the
// entries its own page pushed, or needs history.length to be 1, needs
// NewTab or Browse. So does a page that keeps state
// another way: cookies, IndexedDB, or storage of a frame of another origin.
// A pool saves a tab, its renderer and a context per test: the binary
// holds at most as many tabs as it runs at once.
func Pooled(t testing.TB) *Tab {
	t.Helper()
	b := start(t)
	b.slots <- struct{}{}
	tab := &Tab{b: b}
	b.poolMu.Lock()
	if n := len(b.idle); n > 0 {
		tab.p, tab.o = b.idle[n-1].p, b.idle[n-1].o
		b.idle = b.idle[:n-1]
	}
	b.poolMu.Unlock()
	if tab.p == nil {
		p, err := b.newProfile()
		if err != nil {
			<-b.slots
			t.Fatalf("browser context: %v", err)
		}
		tab.p = p
	}
	tab.close = sync.OnceFunc(func() {
		defer func() { <-b.slots }()
		if tab.o == nil || t.Failed() {
			if tab.o != nil {
				tab.o.close()
			}
			b.dispose(tab.p.id)
			return
		}
		if err := tab.o.park(); err != nil {
			tab.o.close()
			b.dispose(tab.p.id)
			return
		}
		b.poolMu.Lock()
		b.idle = append(b.idle, pooledTab{tab.p, tab.o})
		b.poolMu.Unlock()
	})
	t.Cleanup(tab.Close)
	return tab
}

// Browse loads url in the tab, as Profile.Browse does in a tab of its own.
// Loads of one tab run one after another.
func (tb *Tab) Browse(t testing.TB, budget time.Duration, size, url string, opts ...Option) string {
	t.Helper()
	c := options(opts)
	c.test = t.Name()
	width, height := parseSize(t, size)
	again := tb.o != nil
	if !again {
		o, err := tb.b.newTab(tb.p.id, width, height)
		if err != nil {
			t.Fatalf("browser: new tab: %v", err)
		}
		tb.o = o
	}
	out, err := tb.o.load(width, height, budget, url, c, again)
	if err != nil {
		t.Fatalf("browser: %s: %v", url, err)
	}
	return verdict(t, url, out)
}

func options(opts []Option) tab {
	var c tab
	for _, o := range opts {
		o(&c)
	}
	return c
}

func parseSize(t testing.TB, size string) (width, height int64) {
	t.Helper()
	w, h, ok := strings.Cut(size, ",")
	width, err1 := strconv.ParseInt(w, 10, 64)
	height, err2 := strconv.ParseInt(h, 10, 64)
	if !ok || err1 != nil || err2 != nil {
		t.Fatalf("window size %q is not width,height", size)
	}
	return width, height
}

// verdict answers the page's DOM when its checks passed, and fails the
// test with what they found otherwise.
func verdict(t testing.TB, url, out string) string {
	t.Helper()
	tag := bodyTag.FindString(out)
	if strings.Contains(tag, `data-test="passed"`) {
		return out
	}
	if m := failure.FindStringSubmatch(tag); m != nil {
		t.Fatalf("%s: %s", url, html.UnescapeString(m[1]))
	}
	t.Fatalf("%s: the browser did not finish the checks: %.2000s", url, out)
	return ""
}

// A race build runs code many times slower, and a CI runner runs every
// package's tests side by side, so each tab gets less of the machine.
func slow() bool {
	return raceBuild || os.Getenv("CI") != ""
}

// Tests in parallel would otherwise swamp the machine with tabs. A slow
// machine gets half as many, not two: Chromium is not race-instrumented, so a
// tab costs about as much under -race, and two slots left the tests queueing.
func slots() int {
	if slow() {
		return max(2, runtime.GOMAXPROCS(0)/4)
	}
	return max(2, runtime.GOMAXPROCS(0)/2)
}

// shared is the browser of the test binary: one it launched, with its
// process and folder, or, with proc nil, one a suite owns that it
// connected to.
type shared struct {
	ctx    context.Context
	cancel context.CancelFunc
	alloc  context.CancelFunc
	proc   *os.Process
	tmp    string
	slots  chan struct{}

	// contexts are the browser contexts the binary made and has not
	// disposed of, which stop disposes of in a browser it did not launch.
	contextsMu sync.Mutex
	contexts   map[cdp.BrowserContextID]bool
	detached   sync.Once

	// idle are the Pooled tabs no test holds.
	poolMu sync.Mutex
	idle   []pooledTab
}

var (
	once      sync.Once
	the       *shared
	launchErr error
	closed    bool
	mu        sync.Mutex
)

func start(t testing.TB) *shared {
	t.Helper()
	Chromium(t)
	once.Do(func() {
		if path := os.Getenv(EndpointEnv); path != "" {
			the, launchErr = connect(path)
		} else {
			the, launchErr = launch()
		}
	})
	if launchErr != nil {
		t.Fatalf("browser: %v", launchErr)
	}
	mu.Lock()
	defer mu.Unlock()
	if closed {
		t.Fatal("browser: the browser of the test binary is closed")
	}
	return the
}

const (
	// maxSocketPath is the longest path a Unix socket can be bound at on
	// Linux: sun_path holds 108 bytes, with the NUL.
	maxSocketPath = 107
	// chromiumAdds is what launch and Chromium add to the base folder to
	// make Chromium's socket path:
	// "/lr-chromium-" (13) + up to 10 digits from os.MkdirTemp (10) +
	// "/org.chromium.Chromium." (23) + "XXXXXX" (6) + "/SingletonSocket" (16)
	// = 68.
	chromiumAdds = 68
)

// chromiumBase is the folder launch makes Chromium's TMPDIR in:
// os.TempDir() when it leaves room for Chromium's socket path, else
// $XDG_RUNTIME_DIR when it does, else /tmp.
func chromiumBase() string {
	for _, dir := range []string{os.TempDir(), os.Getenv("XDG_RUNTIME_DIR")} {
		if filepath.IsAbs(dir) && len(dir)+chromiumAdds <= maxSocketPath {
			return dir
		}
	}
	return "/tmp"
}

// --no-zygote lets Chromium start on the CI runner, and nix develop's
// LD_LIBRARY_PATH points a system Chromium at the wrong glibc.
// --disable-extensions keeps out extensions a machine's policy forces into
// every profile, whose background pages can keep the browser busy past the
// timeout. Chromium leaves files in its TMPDIR, so it gets a folder of its
// own, in a base chromiumBase picks short enough for its socket path.
// SiteHost resolves to this machine, so a test serves a page as the site
// at http://looprails.io:<port>/ and no test ever reaches the real one.
func launch() (*shared, error) {
	defer trace(Span{Kind: "launch"}, time.Now())
	path, err := exec.LookPath("chromium")
	if err != nil {
		return nil, err
	}
	tmp, err := os.MkdirTemp(chromiumBase(), "lr-chromium-")
	if err != nil {
		return nil, err
	}
	opts := []chromedp.ExecAllocatorOption{chromedp.ExecPath(path)}
	for _, f := range chromiumFlags {
		opts = append(opts, chromedp.Flag(f.name, f.value))
	}
	opts = append(opts,
		chromedp.UserDataDir(tmp+"/profile"),
		chromedp.NoInheritEnv,
		chromedp.Env(chromiumEnv(tmp)...),
		chromedp.ModifyCmdFunc(func(cmd *exec.Cmd) { cmd.SysProcAttr = chromiumProc() }),
	)
	actx, acancel := chromedp.NewExecAllocator(context.Background(), opts...)
	ctx, cancel := chromedp.NewContext(actx)
	started := make(chan error, 1)
	go func() { started <- chromedp.Do(ctx) }()
	select {
	case err = <-started:
	case <-time.After(time.Minute):
		err = errors.New("chromium did not start within a minute")
	}
	if err != nil {
		cancel()
		acancel()
		os.RemoveAll(tmp)
		return nil, err
	}
	return &shared{ctx: ctx, cancel: cancel, alloc: acancel, proc: chromedp.FromContext(ctx).Browser.Process(), tmp: tmp,
		slots: make(chan struct{}, slots()), contexts: map[cdp.BrowserContextID]bool{}}, nil
}

// chromiumFlags are the flags every Chromium of the tests starts with,
// launch's and Serve's, as launch's comment says.
var chromiumFlags = []struct {
	name  string
	value any
}{
	{"headless", true},
	{"no-sandbox", true},
	{"no-zygote", true},
	{"disable-gpu", true},
	{"disable-dev-shm-usage", true},
	{"no-proxy-server", true},
	{"host-resolver-rules", "MAP " + SiteHost + " 127.0.0.1"},
	{"disable-extensions", true},
	{"no-first-run", true},
	{"no-default-browser-check", true},
	// Tabs run side by side, so none may be slowed as a hidden one.
	{"disable-background-timer-throttling", true},
	{"disable-backgrounding-occluded-windows", true},
	{"disable-renderer-backgrounding", true},
}

// chromiumEnv is Chromium's environment: this process's, less
// LD_LIBRARY_PATH, with TMPDIR the folder tmp.
func chromiumEnv(tmp string) []string {
	env := slices.DeleteFunc(os.Environ(), func(kv string) bool {
		return strings.HasPrefix(kv, "LD_LIBRARY_PATH=") || strings.HasPrefix(kv, "TMPDIR=")
	})
	return append(env, "TMPDIR="+tmp)
}

// chromiumProc puts Chromium in a process group of its own, which a
// teardown stops whole, and stops it if the Go process ends.
func chromiumProc() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
}

// connect attaches to the browser a suite owns through the unix socket
// at path, which Serve listens on: it opens no tab, and stop leaves the
// browser running.
func connect(path string) (*shared, error) {
	defer trace(Span{Kind: "connect"}, time.Now())
	actx, acancel := chromedp.NewAllocatorContext(context.Background(), &socketAllocator{path: path})
	ctx, cancel := chromedp.NewContext(actx)
	attached := make(chan error, 1)
	go func() {
		_, err := chromedp.Targets(ctx)
		attached <- err
	}()
	var err error
	select {
	case err = <-attached:
	case <-time.After(time.Minute):
		err = errors.New("the browser did not answer within a minute")
	}
	if err != nil {
		cancel()
		acancel()
		return nil, fmt.Errorf("%s %s: %w", EndpointEnv, path, err)
	}
	return &shared{ctx: ctx, cancel: cancel, alloc: acancel, slots: make(chan struct{}, slots()), contexts: map[cdp.BrowserContextID]bool{}}, nil
}

// socketAllocator is a chromedp allocator that attaches to the browser a
// Server serves on the unix socket at path, with the protocol's messages
// as Chromium's pipe carries them: JSON, each ended by a NUL byte.
type socketAllocator struct {
	path string
	wg   sync.WaitGroup
}

func (a *socketAllocator) Allocate(ctx context.Context, opts ...chromedp.BrowserOption) (*chromedp.Browser, error) {
	// The connection outlives ctx until the tabs are closed, as the
	// remote allocator's does.
	wctx, cancel := context.WithCancel(context.Background())
	a.wg.Go(func() {
		<-ctx.Done()
		_ = chromedp.Cancel(ctx)
		cancel()
	})
	dial, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	conn, err := (&net.Dialer{}).DialContext(dial, "unix", a.path)
	if err != nil {
		return nil, err
	}
	return chromedp.NewBrowserTransport(wctx, chromedp.NewPipeConn(conn, conn), opts...)
}

func (a *socketAllocator) Wait() { a.wg.Wait() }

// Attaches is true: the browser runs already, and the allocator starts
// none.
func (a *socketAllocator) Attaches() bool { return true }

func (b *shared) browser() *chromedp.Browser {
	return chromedp.FromContext(b.ctx).Browser
}

// deadline is how long a load may take in real time: it only catches a
// tab that hangs.
func deadline(budget time.Duration) time.Duration {
	if slow() {
		return budget * 8
	}
	return budget * 9 / 2
}

// open loads url in a new tab of the context id, and closes the tab.
func (b *shared) open(id cdp.BrowserContextID, width, height int64, budget time.Duration, url string, c tab) (string, error) {
	o, err := b.newTab(id, width, height)
	if err != nil {
		return "", fmt.Errorf("new tab: %w", err)
	}
	defer o.close()
	return o.load(width, height, budget, url, c, false)
}

type openTab struct {
	viewport bool
	calls    int64
	ctx      context.Context
	cancel   context.CancelFunc
}

func (b *shared) newTab(id cdp.BrowserContextID, width, height int64) (*openTab, error) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	defer trace(Span{Kind: "tab", Width: width, Height: height}, time.Now())
	created, err := cdp.Call(ctx, b.browser(), target.CreateTarget, target.CreateTargetParams{
		URL: "about:blank", BrowserContextID: id, Width: width, Height: height, NewWindow: new(true),
	})
	if err != nil {
		return nil, err
	}
	// The first Run on a context binds the tab's life to the context it is
	// given, so it gets tctx, which lives until close, and a watchdog
	// rather than a timeout.
	tctx, tcancel := chromedp.NewContext(b.ctx, chromedp.WithTargetID(created.TargetID))
	attached := make(chan error, 1)
	go func() { attached <- chromedp.Do(tctx) }()
	select {
	case err = <-attached:
	case <-time.After(time.Minute):
		err = errors.New("the tab did not attach within a minute")
	}
	if err != nil {
		tcancel()
		return nil, err
	}
	return &openTab{ctx: tctx, cancel: tcancel}, nil
}

func (o *openTab) close() {
	defer trace(Span{Kind: "close tab"}, time.Now())
	o.cancel()
}

// maxHistory is the most history entries a pooled tab may hold as it is
// given back, or it is closed. Chromium keeps at most 50, so a tab that
// kept every test's entries would push no new one once full.
const maxHistory = 25

// errLongHistory is park's answer for a tab whose history is too long to
// lend again.
var errLongHistory = errors.New("the tab's history is too long to lend again")

// park clears what the tab's page stored, as the next load would, and
// leaves the page for about:blank, so an idle tab holds no page and the
// next load resizes no layout of the last one. It fails, and the tab is
// closed, when the history holds more than maxHistory entries.
func (o *openTab) park() error {
	ctx, cancel := context.WithTimeout(o.ctx, 10*time.Second)
	defer cancel()
	defer trace(Span{Kind: "park"}, time.Now())
	_, err := chromedp.Run(ctx, func(ctx context.Context, t *chromedp.Target) (struct{}, error) {
		res, err := cdp.Call(ctx, t, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: clearStorage + " history.length", ReturnByValue: new(true)})
		if err != nil {
			return struct{}{}, err
		}
		if res.ExceptionDetails != nil {
			return struct{}{}, errors.New(res.ExceptionDetails.Text)
		}
		var entries int
		if err := json.Unmarshal(res.Result.Value, &entries); err != nil {
			return struct{}{}, err
		}
		if entries > maxHistory {
			return struct{}{}, errLongHistory
		}
		navigated, stop := t.Subscribe(page.FrameNavigated.Method)
		defer stop()
		nav, err := cdp.Call(ctx, t, page.Navigate, page.NavigateParams{URL: "about:blank"})
		if err == nil && nav.ErrorText != "" {
			err = errors.New(nav.ErrorText)
		}
		if err != nil {
			return struct{}{}, err
		}
		select {
		case <-navigated:
		case <-ctx.Done():
			return struct{}{}, fmt.Errorf("the tab did not leave for about:blank: %w", ctx.Err())
		}
		return struct{}{}, nil
	})
	return err
}

// clearStorage is what a load after the first runs in the page before it.
// No page writes storage as it unloads, so the next page finds none.
const clearStorage = `try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}`

// The binding and script persist across navigations. The script keeps the
// browser's requestAnimationFrame for drawTwice. Only the top-level
// document can finish a load. Save the DOM in the same microtask as the
// signal, before another timer can change it while the pause is in flight.
const watchVerdict = `window.looprailTestRAF = window.requestAnimationFrame.bind(window);
if (window === top) {
  const check = () => {
    const body = document.body;
    if (body && (body.dataset.test === "passed" || body.hasAttribute("data-failure"))) {
      observer.disconnect();
      document.removeEventListener("DOMContentLoaded", check);
      window.looprailTestDone("");
      window.looprailTestDOM = document.documentElement.outerHTML;
    }
  };
  document.addEventListener("DOMContentLoaded", check);
  const observer = new MutationObserver(check);
  observer.observe(document, {subtree: true, attributeFilter: ["data-test", "data-failure"]});
}`

// Virtual time runs from navigation until the page reports a verdict or
// spends its budget, never past a pending fetch.
// again is a load after the first in the tab, which sets its window size
// and media and clears what the page before it stored.
func (o *openTab) load(width, height int64, budget time.Duration, url string, c tab, again bool) (out string, err error) {
	ctx, cancel := context.WithTimeout(o.ctx, deadline(budget))
	defer cancel()
	begun := time.Now()
	var n int64
	var seen probeSeen
	probes := probing()
	defer func() {
		o.calls += n
		trace(Span{Kind: "load", Test: c.test, URL: filepath.Base(url), Width: width, Height: height, Again: again, Calls: n, Failed: err != nil,
			Probed: probes && err == nil, Left: seen.Left, Read: seen.Read, Sets: seen.Sets, Gets: seen.Gets, Origin: seen.Origin}, begun)
	}()
	return chromedp.Run(ctx, func(ctx context.Context, t *chromedp.Target) (string, error) {
		s := counted{Target: t, n: &n}
		if again {
			win, err := cdp.Call(ctx, s, browser.GetWindowForTarget, browser.GetWindowForTargetParams{})
			if err != nil {
				return "", err
			}
			if _, err := cdp.Call(ctx, s, browser.SetWindowBounds, browser.SetWindowBoundsParams{WindowID: win.WindowID, Bounds: &browser.Bounds{Width: width, Height: height}}); err != nil {
				return "", err
			}
			res, err := cdp.Call(ctx, s, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: clearStorage})
			if err != nil {
				return "", err
			}
			if res.ExceptionDetails != nil {
				return "", errors.New(res.ExceptionDetails.Text)
			}
		}
		if c.viewport {
			if _, err := cdp.Call(ctx, s, emulation.SetDeviceMetricsOverride, emulation.SetDeviceMetricsOverrideParams{Width: width, Height: height, DeviceScaleFactor: 1}); err != nil {
				return "", err
			}
		} else if o.viewport {
			if _, err := cdp.Call(ctx, s, emulation.ClearDeviceMetricsOverride, cdp.Empty{}); err != nil {
				return "", err
			}
		}
		o.viewport = c.viewport
		if len(c.media) > 0 || again {
			if _, err := cdp.Call(ctx, s, emulation.SetEmulatedMedia, emulation.SetEmulatedMediaParams{Features: c.media}); err != nil {
				return "", err
			}
		}
		if !again {
			if _, err := cdp.Call(ctx, s, cdpruntime.AddBinding, cdpruntime.AddBindingParams{Name: "looprailTestDone"}); err != nil {
				return "", err
			}
			if _, err := cdp.Call(ctx, s, cdpruntime.AddBinding, cdpruntime.AddBindingParams{Name: lookBinding}); err != nil {
				return "", err
			}
			if _, err := cdp.Call(ctx, s, page.AddScriptToEvaluateOnNewDocument, page.AddScriptToEvaluateOnNewDocumentParams{Source: watchVerdict}); err != nil {
				return "", err
			}
			// The trace's probe goes past s, so the calls a load counts
			// are the same traced or not.
			if probes {
				begun := time.Now()
				_, err := cdp.Call(ctx, t, page.AddScriptToEvaluateOnNewDocument, page.AddScriptToEvaluateOnNewDocumentParams{Source: probe})
				probeTook(begun)
				if err != nil {
					return "", err
				}
			}
		}
		finished, stopFinished := s.Subscribe(cdpruntime.BindingCalled.Method)
		defer stopFinished()
		expired, stop := s.Subscribe(emulation.VirtualTimeBudgetExpired.Method)
		defer stop()
		loading, stopLoading := s.Subscribe(page.FrameStartedLoading.Method)
		defer stopLoading()
		if _, err := cdp.Call(ctx, s, emulation.SetVirtualTimePolicy, emulation.SetVirtualTimePolicyParams{Policy: emulation.VirtualTimePolicyPause}); err != nil {
			return "", err
		}
		nav, err := cdp.Call(ctx, s, page.Navigate, page.NavigateParams{URL: url})
		if err != nil {
			return "", err
		}
		if nav.ErrorText != "" {
			return "", errors.New(nav.ErrorText)
		}
		select {
		case <-loading:
		case <-ctx.Done():
			return "", fmt.Errorf("the page did not start to load: %w", ctx.Err())
		}
		ms := float64(budget.Milliseconds())
		if _, err := cdp.Call(ctx, s, emulation.SetVirtualTimePolicy, emulation.SetVirtualTimePolicyParams{Policy: emulation.VirtualTimePolicyPauseIfNetworkFetchesPending, Budget: &ms}); err != nil {
			return "", err
		}
		// looked is set once the page took a look. From then its virtual
		// time runs for afterLook, and an expiry may be of a budget given
		// before: one that ran out while the page waited for a look, with no
		// timer due. So only a verdict or the deadline ends the load.
		looked := false
	wait:
		for {
			select {
			case ev := <-finished:
				var called cdpruntime.EventBindingCalled
				if err := json.Unmarshal(ev, &called); err != nil {
					return "", err
				}
				if called.Name == lookBinding {
					if err := o.look(ctx, s, called.Payload); err != nil {
						return "", fmt.Errorf("a look: %w", err)
					}
					looked = true
					continue
				}
				if _, err := cdp.Call(ctx, s, emulation.SetVirtualTimePolicy, emulation.SetVirtualTimePolicyParams{Policy: emulation.VirtualTimePolicyPause}); err != nil {
					return "", err
				}
				break wait
			case <-expired:
				// A page that waits for its first look with no timer due spends
				// its budget at once; the look is on its way.
				if looked {
					continue
				}
				res, err := cdp.Call(ctx, s, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: "window.looprailTestLooking === true", ReturnByValue: new(true)})
				if err != nil {
					return "", err
				}
				if res.ExceptionDetails != nil || string(res.Result.Value) != "true" {
					break wait
				}
			case <-ctx.Done():
				return "", fmt.Errorf("the page did not finish within the time limit: %w; %s", ctx.Err(), o.where())
			}
		}
		res, err := cdp.Call(ctx, s, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: "window.looprailTestDOM ?? document.documentElement.outerHTML", ReturnByValue: new(true)})
		if err != nil {
			return "", err
		}
		if res.ExceptionDetails != nil {
			return "", errors.New(res.ExceptionDetails.Text)
		}
		var dom string
		if err := json.Unmarshal(res.Result.Value, &dom); err != nil {
			return "", err
		}
		if probes {
			begun := time.Now()
			seen, err = storageSeen(ctx, t)
			probeTook(begun)
			if err != nil {
				return "", fmt.Errorf("the trace's probe: %w", err)
			}
		}
		return dom, nil
	})
}

// drawTwice resolves after two frames: by then the page has heard the
// resize and the media's changes, and its resize observers have run. It
// asks for them of the browser's requestAnimationFrame, which watchVerdict
// keeps before a check can stand in for it with a timer.
const drawTwice = `new Promise((done) => { const f = window.looprailTestRAF ?? requestAnimationFrame; f(() => f(() => done(true))); })`

// draw waits for two of the page's frames, at most drawWithin. A tab
// that draws none, as one now and then does under load, is made to draw by
// a screenshot of one pixel, and waited for as long again.
func (o *openTab) draw(ctx context.Context, s counted) error {
	wait := func() error {
		dctx, cancel := context.WithTimeout(ctx, drawWithin)
		defer cancel()
		drawn, err := cdp.Call(dctx, s, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: drawTwice, AwaitPromise: new(true), ReturnByValue: new(true)})
		if err == nil && drawn.ExceptionDetails != nil {
			err = errors.New(drawn.ExceptionDetails.Text)
		}
		return err
	}
	err := wait()
	if err == nil || ctx.Err() != nil {
		return err
	}
	trace(Span{Kind: "undrawn look"}, time.Now())
	one := &page.Viewport{Width: 1, Height: 1, Scale: 1}
	sctx, cancel := context.WithTimeout(ctx, drawWithin)
	defer cancel()
	if _, serr := cdp.Call(sctx, s, page.CaptureScreenshot, page.CaptureScreenshotParams{Clip: one}); serr != nil {
		return fmt.Errorf("the page drew no frame within %s, and no screenshot: %w", drawWithin, serr)
	}
	if err := wait(); err != nil {
		return fmt.Errorf("the page drew no frame within %s, nor after a screenshot: %w", drawWithin, err)
	}
	return nil
}

// drawWithin is how long draw waits for a page's frames, each time.
const drawWithin = 5 * time.Second

// where says where a page that did not finish stood: its body's tag, and
// whether it was waiting for a look, read within 5 s.
func (o *openTab) where() string {
	ctx, cancel := context.WithTimeout(o.ctx, 5*time.Second)
	defer cancel()
	var at string
	_, err := chromedp.Run(ctx, func(ctx context.Context, t *chromedp.Target) (struct{}, error) {
		res, err := cdp.Call(ctx, t, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: whereAt, ReturnByValue: new(true)})
		if err == nil && res.ExceptionDetails == nil {
			err = json.Unmarshal(res.Result.Value, &at)
		}
		return struct{}{}, err
	})
	if err != nil {
		return "the page did not say where it stood: " + err.Error()
	}
	return at
}

// whereAt is what where reads of the page.
const whereAt = `(() => {
  const b = document.body;
  const tag = b ? b.outerHTML.slice(0, b.outerHTML.indexOf(">") + 1).slice(0, 400) : "no body";
  return "the body is " + tag + (window.looprailTestLooking ? ", waiting for a look" : "");
})()`

// lookBinding is what looprailTest.look calls with the look it asks for,
// as JSON of looprailTest.Look. The page sets looprailTestLooking while it
// waits, so the load knows an expiry then for the wait's, not the page's.
const lookBinding = "looprailTestLook"

// look gives the page the look asked: its viewport, exactly, and its
// colour scheme and motion. With virtual time paused, it waits for two of
// the page's frames, so the page has heard the resize and the media's
// changes and its resize observers have run, as after a resize of the
// window. Then it lets the page's look resolve, and lets virtual time run
// again, for afterLook.
func (o *openTab) look(ctx context.Context, s counted, asked string) error {
	var l struct {
		Width  int64 `json:"width"`
		Height int64 `json:"height"`
		Dark   bool  `json:"dark"`
		Still  bool  `json:"still"`
	}
	if err := json.Unmarshal([]byte(asked), &l); err != nil {
		return err
	}
	if l.Width <= 0 || l.Height <= 0 {
		return fmt.Errorf("the look %s has no size", asked)
	}
	if _, err := cdp.Call(ctx, s, emulation.SetDeviceMetricsOverride, emulation.SetDeviceMetricsOverrideParams{Width: l.Width, Height: l.Height, DeviceScaleFactor: 1}); err != nil {
		return err
	}
	o.viewport = true
	scheme, motion := "light", "no-preference"
	if l.Dark {
		scheme = "dark"
	}
	if l.Still {
		motion = "reduce"
	}
	if _, err := cdp.Call(ctx, s, emulation.SetEmulatedMedia, emulation.SetEmulatedMediaParams{Features: []*emulation.MediaFeature{
		{Name: "prefers-color-scheme", Value: scheme}, {Name: "prefers-reduced-motion", Value: motion},
	}}); err != nil {
		return err
	}
	if _, err := cdp.Call(ctx, s, emulation.SetVirtualTimePolicy, emulation.SetVirtualTimePolicyParams{Policy: emulation.VirtualTimePolicyPause}); err != nil {
		return err
	}
	if err := o.draw(ctx, s); err != nil {
		return err
	}
	res, err := cdp.Call(ctx, s, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: "window.looprailTestLooked && window.looprailTestLooked()"})
	if err != nil {
		return err
	}
	if res.ExceptionDetails != nil {
		return errors.New(res.ExceptionDetails.Text)
	}
	after := float64(afterLook.Milliseconds())
	_, err = cdp.Call(ctx, s, emulation.SetVirtualTimePolicy, emulation.SetVirtualTimePolicyParams{Policy: emulation.VirtualTimePolicyPauseIfNetworkFetchesPending, Budget: &after})
	return err
}

// afterLook is the budget of virtual time a page gets after each look:
// virtual time moves only under a budget, and the load takes no expiry for
// its end once the page took a look, as an expiry of a budget given before
// may come after, so the load's deadline in real time bounds it.
const afterLook = time.Hour

// probeSeen is what the probe saw a load's pages do with storage.
type probeSeen struct {
	Left   []string `json:"left"`
	Read   []string `json:"read"`
	Sets   int      `json:"sets"`
	Gets   int      `json:"gets"`
	Origin string   `json:"origin"`
}

// storageSeen is what the probe says the page read and set in storage.
func storageSeen(ctx context.Context, t *chromedp.Target) (probeSeen, error) {
	var seen probeSeen
	res, err := cdp.Call(ctx, t, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: probed, ReturnByValue: new(true)})
	if err != nil {
		return seen, err
	}
	if res.ExceptionDetails != nil {
		return seen, errors.New(res.ExceptionDetails.Text)
	}
	err = json.Unmarshal(res.Result.Value, &seen)
	return seen, err
}

func Run(m *testing.M) int {
	code := m.Run()
	Close()
	return code
}

// Headless Chromium can hang on shutdown, hence SIGTERM and then SIGKILL
// to its process group.
func Close() {
	defer traceCost()
	mu.Lock()
	defer mu.Unlock()
	if the == nil || closed {
		closed = true
		return
	}
	closed = true
	the.stop()
}

func (b *shared) stop() {
	if b.proc == nil {
		b.detach()
		return
	}
	defer trace(Span{Kind: "teardown"}, time.Now())
	done := make(chan struct{})
	go func() {
		ctx, cancel := context.WithTimeout(b.ctx, 10*time.Second)
		defer cancel()
		_ = chromedp.Cancel(ctx)
		b.cancel()
		b.alloc()
		close(done)
	}()
	group := -b.proc.Pid
	for _, s := range []syscall.Signal{syscall.SIGTERM, syscall.SIGKILL} {
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			_ = syscall.Kill(group, s)
		}
	}
	<-done
	// Helpers left in the group outlive the browser otherwise.
	_ = syscall.Kill(group, syscall.SIGKILL)
	os.RemoveAll(b.tmp)
}

// detach leaves a browser the suite owns as the binary found it: it
// disposes of each context the binary made and did not dispose of, such as
// the Shared one or that of a test that failed before its cleanup, with
// their tabs, and closes the connection, once.
func (b *shared) detach() {
	b.detached.Do(func() {
		defer trace(Span{Kind: "disconnect"}, time.Now())
		b.contextsMu.Lock()
		left := slices.Collect(maps.Keys(b.contexts))
		b.contextsMu.Unlock()
		for _, id := range left {
			b.dispose(id)
		}
		b.cancel()
		b.alloc()
	})
}
