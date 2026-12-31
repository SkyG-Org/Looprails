package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/browser"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/term"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/web"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/flow"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/operator/oprun"
	"github.com/SkyG-Org/Looprail/looprail/internal/runner"
	"github.com/SkyG-Org/Looprail/looprail/internal/update"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// webStatusFlag is the flag of runs status that follows a run as run --web
// showed it.
const webStatusFlag = "--web"

// webFirstPage is the page web.first_page says the page's address serves
// and the browser opens: simple or expert.
func webFirstPage(env environ) (string, error) {
	home, _ := env.home()
	return userconfig.FirstPage(home, env.get)
}

// webFrameAncestors is the one origin web.frame_ancestors says may show
// the pages in a frame, or "" for none.
func webFrameAncestors(env environ) (string, error) {
	home, _ := env.home()
	return userconfig.FrameAncestors(home)
}

// webHosts are the hosts web.allowed_hosts names, with
// LOOPRAIL_WEB_ALLOWED_HOSTS over it, which the page also answers on behind
// a reverse proxy.
func webHosts(env environ) ([]string, error) {
	home, _ := env.home()
	return userconfig.WebHosts(home, env.get)
}

// webGen says whether the flag features.gen is on in the config file in the
// home env names, with env's LOOPRAIL_FEATURE_GEN over it, so the page
// offers the Gen view, and its settings gen.*. A file that cannot be used
// leaves it off.
func webGen(env environ) (bool, userconfig.Gen) {
	home, _ := env.home()
	f, err := userconfig.Load(home)
	if err != nil {
		return false, userconfig.DefaultGen()
	}
	return genOn(f, env.get), f.Gen()
}

// webThemes reads the look the pages show from the config file in the
// home env names, on each load of a page, and saves there each change their
// Theme dialog posts.
func webThemes(env environ) web.Themes {
	home, _ := env.home()
	return web.Themes{
		Read: func() (userconfig.Theme, error) { return userconfig.ReadTheme(home) },
		Save: func(t userconfig.Theme) error { return userconfig.SaveTheme(home, t) },
	}
}

// webHooks lets tests open the page without a browser and learn its
// address, and see what the front end of runs status and run gets.
type webHooks struct {
	open    func(url string) error
	serving func(url string)
	front   frontWrap
	// listen, when set, opens the page's listener in place of net.Listen:
	// tests use it to hand over a listener they already hold, so no other
	// process can take the port between a probe and the run's listen.
	listen func(network, addr string) (net.Listener, error)
}

// noOpenUsage is what help says of --no-open, on each command with --web.
const noOpenUsage = "with --web, start no browser, and once the page is up print its address on stdout as one line of JSON: url, the page's full address, and addr, the host:port it listens on"

// webAddress is what --web --no-open prints on stdout once the page is up.
type webAddress struct {
	URL  string `json:"url" jsonschema:"The page's full address, with its token, ending in /."`
	Addr string `json:"addr" jsonschema:"The host:port the server listens on."`
}

// pageOut is where --no-open prints the page's address: stdout with the
// flag, and nil, which opens a browser, without it.
func pageOut(noOpen bool, stdout io.Writer) io.Writer {
	if noOpen {
		return stdout
	}
	return nil
}

// webAddr is the address --addr names: a port alone, or :port, is on
// 127.0.0.1, and any host must be a loopback one.
func webAddr(addr string) (string, error) {
	switch {
	case addr == "":
		return "127.0.0.1:0", nil
	case strings.Trim(addr, "0123456789") == "":
		addr = "127.0.0.1:" + addr
	case strings.HasPrefix(addr, ":"):
		addr = "127.0.0.1" + addr
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return "", fmt.Errorf("--addr %s: %w", addr, err)
	}
	if !web.Loopback(host) {
		return "", fmt.Errorf("--addr %s is not a loopback address: the page answers what the run asks, so it serves this machine only", addr)
	}
	return addr, nil
}

// runWeb is run --web, which serves the Simple and the Expert page. The
// run goes in a runner, as run --std's does, and this process serves the
// page and attaches to it: the page shows the run's events and hands each
// answer and control to the runner as a reply. A signal is passed on to the runner; with a terminal on stdin
// and stderr, a person is there, and Ctrl-C asks whether the run keeps
// going instead.
func runWeb(ctx context.Context, opts runOptions, stdin io.Reader, stdout, stderr io.Writer, h webHooks) int {
	stderr = syncStderr(stderr)
	if _, err := webAddr(opts.addr); err != nil {
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	first, err := webFirstPage(processEnviron())
	if err != nil {
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	frame, err := webFrameAncestors(processEnviron())
	if err != nil {
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	if opts.loaded == nil {
		data, src, err := runner.ReadLooprail(opts.path, stdin)
		opts.loaded = &runner.Loaded{Data: data, Src: src, Err: err}
	}
	opts.confirm = opts.confirms()
	opts.offer = opts.migrates() && promptTerminals(stdin, stderr)
	update.Start()
	page, pageErr := webPage(opts)
	if pageErr != nil && (opts.offer || opts.migrate) && opensForUpdate(opts) {
		// The page opens before the file loads, to show the runner's offer
		// to update it, or with --migrate the run the runner starts once it
		// has updated it.
		page, pageErr = flagPage(opts), nil
	}
	page.UpdateURL, page.ExpertFirst, page.Themes = updateURL(), first == userconfig.FirstPageExpert, webThemes(processEnviron())
	page.FrameAncestors = frame
	page.Gen, page.GenBatch = opts.gen, opts.genSettings.Batch
	page.GenQuietOK, page.GenRedraw = opts.genSettings.QuietOK, opts.genSettings.RedrawEvery
	if pageErr != nil {
		// The runner reads the same looprail, and says what is wrong with it.
		p, err := startRunner(opts, stdin, stderr)
		if err != nil {
			fmt.Fprintf(stderr, "looprail: %v\n", err)
			return 2
		}
		code := p.Wait()
		p.Remove()
		return max(code, 2)
	}
	// The page listens before the runner starts, so the runner's notifier
	// knows the page a click opens.
	l, err := listenWeb(opts.addr, h)
	if err != nil {
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	if opts.notify.On() {
		opts.notify.WebURL = web.PageURL(l.ln.Addr().String(), l.token)
	}
	p, err := startRunner(opts, stdin, stderr)
	if err != nil {
		l.ln.Close()
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	flag, command := webStatusFlag, followRunWeb
	var resume string
	code := serveOn(ctx, l, "follow the run and answer it", pageOut(opts.noOpen, stdout), stderr, h, func(w *web.Web) int {
		if err := w.Begin(page); err != nil {
			fmt.Fprintf(stderr, "looprail: %v\n", err)
			p.Signal(os.Interrupt)
			p.Wait()
			p.Remove()
			return 2
		}
		w.SetAfterEnd(afterEnd)
		var leave func() bool
		if _, tty, ok := terminals(stdin, stderr); ok {
			lines := newTypedLines(stdin)
			leave = func() bool {
				answers, stop := lines.ask()
				defer stop()
				return leaving{dir: p.Dir, runDir: func() string { return movedTo(p.Dir) }, flag: flag,
					reply: w.Reply, ended: p.Done(), answers: answers, out: tty}.leave()
			}
		}
		kept := make(chan struct{})
		stopForwarding := forwardSignals(ctx, p, leave, kept)
		attached := make(chan struct{})
		go func() {
			defer close(attached)
			if err := attachFront(context.Background(), command, p.Dir, w, h.front); err != nil {
				fmt.Fprintf(stderr, "looprail: reading the run's events: %v\n", err)
			}
		}()
		select {
		case <-kept:
			stopForwarding()
			w.Left("looprail stopped following the run; the run goes on")
			return 0
		case <-attached:
		}
		code := p.Wait()
		stopForwarding()
		p.Remove()
		resume = w.Resume()
		printOutputs(stderr, w.Outputs())
		return code
	})
	if resume != "" {
		fmt.Fprintf(stderr, "looprail: stopped; to continue, run:\n  %s\n", resume)
	}
	return code
}

// webPage is what run --web's page shows beyond the run's events: the
// home's kind limits and the inputs given; the page takes the folder the
// run started in from the run's record. The looprail is loaded as the
// runner loads it only to say what is wrong with it before a page opens;
// the page draws the looprail from the run's design event.
func webPage(opts runOptions) (web.Page, error) {
	l := *opts.loaded
	l.Src.Continuing = opts.mode == flow.Continue
	f, err := loadRuns(&l)
	if err != nil {
		return web.Page{}, err
	}
	if err := f.ApplySets(opts.sets); err != nil {
		return web.Page{}, err
	}
	return flagPage(opts), nil
}

// flagPage is what webPage shows, made from the flags alone.
func flagPage(opts runOptions) web.Page {
	var page web.Page
	if ks := runner.KindSlots(opts.kinds); ks != nil {
		page.Kinds = ks.Limits
	}
	if opts.inputs != "" {
		dec := json.NewDecoder(strings.NewReader(opts.inputs))
		dec.UseNumber()
		dec.Decode(&page.Given)
	}
	return page
}

// opensForUpdate says whether run --web opens its page on a looprail that
// does not load, for the runner to update it first: when it, or a looprail
// it runs, is of an older major. With --migrate, a step left by hand keeps
// the run from starting, so the page does not open, and the runner says
// which places to change.
func opensForUpdate(opts runOptions) bool {
	r := opts.updatePlan()
	if r == nil {
		return false
	}
	ev := runner.MigrateEvent(r, opts.path)
	return !opts.migrate || !ev.ByHand()
}

// afterEnd is what the page asks the operator of a run that ended with:
// the operator opened on the run folder in this process, as looprail runs
// ask and looprail runs reflect open it; and how it writes a person's title
// there.
var afterEnd = web.AfterEnd{
	Ask: func(ctx context.Context, dir, question string) (string, string, error) {
		return oprun.AskRun(ctx, dir, question, nil)
	},
	Reflect: func(ctx context.Context, dir string) (string, string, error) {
		return oprun.ReflectRun(ctx, dir, nil)
	},
	Title: func(_ context.Context, dir, title string) (string, error) {
		return flow.TitleEnded(dir, title)
	},
}

// typedLines reads the lines a person types on stdin, and hands each to the
// question of leaving while it waits for one.
type typedLines struct {
	mu    sync.Mutex
	asked chan string
	ended bool
}

func newTypedLines(stdin io.Reader) *typedLines {
	t := &typedLines{}
	go func() {
		sc := events.NewScanner(stdin)
		for sc.Scan() {
			t.mu.Lock()
			if t.asked != nil {
				t.asked <- sc.Text()
				t.asked = nil
			}
			t.mu.Unlock()
		}
		t.mu.Lock()
		t.ended = true
		if t.asked != nil {
			close(t.asked)
			t.asked = nil
		}
		t.mu.Unlock()
	}()
	return t
}

// ask hands the next line typed to the channel it returns, until stop is
// called. The channel is closed once stdin ended.
func (t *typedLines) ask() (<-chan string, func()) {
	t.mu.Lock()
	defer t.mu.Unlock()
	ch := make(chan string, 1)
	if t.ended {
		close(ch)
		return ch, func() {}
	}
	t.asked = ch
	return ch, func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		if t.asked == ch {
			t.asked = nil
		}
	}
}

// serveWeb serves the page, on addr while follow feeds it, and ends the
// page with the exit code follow returns. A page that offers to ask the
// operator or have it reflect stays up while a page is open, or a question
// or a reflection runs, and for a grace period after, until ctx ends. what
// says what the page is for. With out set, as --no-open sets it, no browser
// opens, and the page's address goes to out as JSON once the page is up.
func serveWeb(ctx context.Context, addr, what string, out, stderr io.Writer, h webHooks, follow func(*web.Web) int) int {
	l, err := listenWeb(addr, h)
	if err != nil {
		fmt.Fprintf(stderr, "looprail: %v\n", err)
		return 2
	}
	return serveOn(ctx, l, what, out, stderr, h, follow)
}

// listening is the page's listener, the token its pages live under and the
// hosts beyond its loopback address it answers on, as web.allowed_hosts
// names them.
type listening struct {
	ln    net.Listener
	token string
	hosts []string
}

// listenWeb opens the page's listener on addr and makes the page's token.
func listenWeb(addr string, h webHooks) (listening, error) {
	addr, err := webAddr(addr)
	if err != nil {
		return listening{}, err
	}
	hosts, err := webHosts(processEnviron())
	if err != nil {
		return listening{}, err
	}
	listen := h.listen
	if listen == nil {
		listen = net.Listen
	}
	ln, err := listen("tcp", addr)
	if err != nil {
		return listening{}, err
	}
	token, err := web.Token()
	if err != nil {
		ln.Close()
		return listening{}, err
	}
	return listening{ln: ln, token: token, hosts: hosts}, nil
}

// serveOn is serveWeb on a listener already open.
func serveOn(ctx context.Context, l listening, what string, out, stderr io.Writer, h webHooks, follow func(*web.Web) int) int {
	stderr = syncStderr(stderr)
	ln := l.ln
	open := h.open
	if open == nil {
		open = browser.Open
	}
	addr := ln.Addr().String()
	// opened is made once the page is up, and closed once the opener
	// returns: $BROWSER may not return until the browser quits.
	var opened chan struct{}
	w := web.New(addr, l.token, func(url string) {
		fmt.Fprintf(stderr, "looprail: following the run at %s\n", url)
		if out != nil {
			printWebAddress(out, webAddress{URL: url, Addr: addr})
		}
		if h.serving != nil {
			h.serving(url)
		}
		if out != nil {
			return
		}
		opened = make(chan struct{})
		go func(opened chan struct{}) {
			defer close(opened)
			if err := open(url); err != nil {
				fmt.Fprintf(stderr, "looprail: could not open a browser: %v\nlooprail: open %s to %s\n", err, url, what)
			}
		}(opened)
	})
	w.AllowHosts(l.hosts)
	srv := &http.Server{Handler: w.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	code := follow(w)
	w.Done(code)
	if w.Offers() {
		fmt.Fprintf(stderr, "looprail: the run is over; the page stays up while it is open, to Self-reflect or ask the operator; press Ctrl-C to end now\n")
	}
	w.Linger(ctx)
	w.Close()
	shutdown, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if srv.Shutdown(shutdown) != nil {
		srv.Close()
	}
	if opened != nil {
		select {
		case <-opened:
		case <-time.After(time.Second):
		}
	}
	return code
}

// printWebAddress writes a on one line of JSON, as --no-open prints it.
func printWebAddress(out io.Writer, a webAddress) {
	enc := json.NewEncoder(out)
	enc.SetEscapeHTML(false)
	enc.Encode(a)
}

// printOutputs writes the run's outputs to stderr as the run ends, as the
// end of run --tui does, so they outlive the page. It writes nothing when
// there are none.
func printOutputs(stderr io.Writer, outputs map[string]any) {
	if lines := term.Outputs(outputs, ui.New(stderr, os.Getenv)); len(lines) > 0 {
		fmt.Fprintf(stderr, "\n%s\n", strings.Join(lines, "\n"))
	}
}
