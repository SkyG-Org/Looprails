package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/chromedp/cdproto/cdp"
	cdplog "github.com/chromedp/cdproto/log"
	cdpruntime "github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/cdproto/target"
	"github.com/chromedp/chromedp"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/content"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

// framed is a run's page served on a loopback port, with web.frame_ancestors
// naming the embedder's origin, and the embedder's pages, each an iframe of
// the Expert page or, with ?page=simple, the Simple page.
type framed struct {
	w *Web
	// page is the Expert page's address, base the address of the run's
	// pages, allowed the origin of the
	// embedder at http://localhost:<port>, and other the embedder's same
	// server at http://127.0.0.1:<port>, an origin it does not name.
	page, base, allowed, other string
	// replies are the answers the page posted, as the run got them.
	replies chan map[string]any

	mu sync.Mutex
	// asked are the routes the page's server was asked for, in order, and
	// answered each request's method, route and status, as "OPTIONS reply 405".
	asked    []string
	answered []string
}

// frameStatus keeps the status the page's server answers with, and lets the
// events stream flush through it.
type frameStatus struct {
	http.ResponseWriter
	code int
}

func (s *frameStatus) WriteHeader(code int) {
	s.code = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *frameStatus) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func serveFramed(t *testing.T) *framed {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	embed, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, port, _ := net.SplitHostPort(embed.Addr().String())
	base := "http://" + ln.Addr().String() + "/tok/"
	f := &framed{w: New(ln.Addr().String(), "tok", nil), page: base + "expert", base: base,
		allowed: "http://localhost:" + port, other: "http://127.0.0.1:" + port, replies: make(chan map[string]any, 4)}
	f.w.tailEvery = time.Hour
	// The run closes a question with the reply that answers it, as a
	// runner does once it took the answer.
	f.w.Attached(func(b []byte) error {
		var r map[string]any
		if err := json.Unmarshal(b, &r); err != nil {
			return err
		}
		if q, ok := r["answer"].(string); ok {
			go f.event(events.Closed{Event: "closed", ID: q, Reply: fmt.Sprint(r["id"])})
		}
		f.replies <- r
		return nil
	}, content.Open(t.TempDir()))
	if err := f.w.Begin(Page{FrameAncestors: f.allowed}); err != nil {
		t.Fatal(err)
	}
	page := &http.Server{Handler: http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		route := strings.TrimPrefix(r.URL.Path, "/tok/")
		f.mu.Lock()
		f.asked = append(f.asked, route)
		f.mu.Unlock()
		rec := &frameStatus{ResponseWriter: rw, code: http.StatusOK}
		f.w.Handler().ServeHTTP(rec, r)
		f.mu.Lock()
		f.answered = append(f.answered, fmt.Sprintf("%s %s %d", r.Method, route, rec.code))
		f.mu.Unlock()
	})}
	embedder := &http.Server{Handler: http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		sandbox := ""
		if s := r.URL.Query().Get("sandbox"); s != "" {
			sandbox = fmt.Sprintf(` sandbox="%s"`, s)
		}
		src := f.page
		if r.URL.Query().Get("page") == "simple" {
			src = f.base + "simple"
		}
		fmt.Fprintf(rw, `<!doctype html><title>An app</title><iframe width="1200" height="760" src="%s"%s></iframe>`, src, sandbox)
	})}
	go page.Serve(ln)
	go embedder.Serve(embed)
	t.Cleanup(func() {
		f.w.flushWait = 0
		f.w.Left("the test ended")
		page.Close()
		embedder.Close()
	})
	f.event(events.Run{Event: "run", State: events.RunRunning})
	f.event(events.Design{Event: "design", Looprail: "ship", Steps: []events.DesignStep{{Step: "review", Kind: "human"}}})
	f.event(events.Step{Event: "step", Step: "review", Status: "running"})
	return f
}

// event hands the run's event ev to the page's server.
func (f *framed) event(ev any) {
	raw, _ := json.Marshal(ev)
	if line, err := events.Decode(raw); err == nil {
		f.w.Event(raw, line, nil)
	}
}

func (f *framed) routes() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.asked)
}

// posted are the posts and preflights the page's server answered.
func (f *framed) posted() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, a := range f.answered {
		if !strings.HasPrefix(a, http.MethodGet+" ") {
			out = append(out, a)
		}
	}
	return out
}

// frameTarget waits for the target of the frame that loaded url, which a
// frame of another site gets of its own, and drives it.
func frameTarget(t *testing.T, ctx context.Context, url string) (context.Context, context.CancelFunc) {
	t.Helper()
	var frame target.ID
	waitfor.WaitFor(t, "the frame's own target", func() bool {
		targets, err := chromedp.Targets(ctx)
		for _, tg := range targets {
			if err == nil && tg.Type == "iframe" && tg.URL == url {
				frame = tg.TargetID
			}
		}
		return frame != ""
	})
	return chromedp.NewContext(ctx, chromedp.WithTargetID(frame))
}

// evaluate is the value of the script js, a promise of a string, run in
// the page of ctx.
func evaluate(ctx context.Context, js string) (string, error) {
	return chromedp.Run(ctx, func(ctx context.Context, tg *chromedp.Target) (string, error) {
		res, err := cdp.Call(ctx, tg, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: js, AwaitPromise: new(true), ReturnByValue: new(true)})
		if err != nil {
			return "", err
		}
		if res.ExceptionDetails != nil {
			return "", errors.New(res.ExceptionDetails.Text + " " + res.ExceptionDetails.Exception.Description)
		}
		var s string
		return s, json.Unmarshal(res.Result.Value, &s)
	})
}

// followers is how many pages follow the run's events.
func (f *framed) followers() int {
	f.w.mu.Lock()
	defer f.w.mu.Unlock()
	return len(f.w.clients)
}

// answerInFrame waits in the framed Expert page for the question ID to
// show, types an answer and sends it with the page's own button, and
// answers with the page's origin once the page says it was sent.
const answerInFrame = `(async () => {
  const until = (what, f) => new Promise((ok, fail) => {
    const end = Date.now() + 30000;
    const tick = () => { const v = f(); if (v) ok(v); else if (Date.now() > end) fail(new Error('no ' + what)); else setTimeout(tick, 20); };
    tick();
  });
  // The question opens on its own, or from its row when it does not.
  const box = await until('answer box', () => {
    const ov = document.querySelector('.lrc-ov');
    if (ov && !ov.hidden) return document.querySelector('.lrc-sheet textarea');
    document.querySelector('#requests .lrq-qrow[data-lrq-req="ID"]')?.click();
    return null;
  });
  box.value = 'ship it';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  (await until('send button', () => [...document.querySelectorAll('.lrc-sheet button')].find((b) => b.textContent.trim() === 'Send the answer' && !b.disabled))).click();
  await until('sent toast', () => (document.querySelector('.lm-toast')?.textContent ?? '').includes('Sent'));
  return self.origin;
})()`

// opaqueInFrame answers, as JSON, the framed page's origin, how its own
// events and view streams end, how a post to reply and to upload ends, what
// local storage does, and whether the page shows the run's step: the
// Expert page's card, or any of the Simple page's text.
const opaqueInFrame = `(async () => {
  const out = { origin: self.origin };
  const stream = (path) => new Promise((ok) => { const s = new EventSource(path); s.onopen = () => { s.close(); ok('open'); }; s.onerror = () => { s.close(); ok('error'); }; });
  out.events = await stream('events');
  out.view = await stream('view');
  const post = async (path, type, body) => { try { return String((await fetch(path, { method: 'POST', headers: { 'Content-Type': type }, body })).status); } catch (e) { return e.name; } };
  out.reply = await post('reply', 'application/json', '{"reply":"answer","id":"q0","text":"no"}');
  out.upload = await post('upload?id=q0&name=a.txt', 'application/octet-stream', 'x');
  try { localStorage.length; out.storage = 'ok'; } catch (e) { out.storage = e.name; }
  out.card = !!document.querySelector('article.card[data-path="review"]');
  out.run = document.body.innerText.includes('review');
  return JSON.stringify(out);
})()`

// A page of the one origin web.frame_ancestors names shows the Expert page
// in a frame with no sandbox, or a sandbox that keeps allow-same-origin: the
// frame keeps the page's own origin, follows the run live and answers its
// question under the rule every post follows, as a page of the run's own.
// A sandbox of allow-scripts alone leaves the frame unable to follow or
// answer the run. A page of any other origin gets an empty frame, whose
// page never runs.
func TestOnlyTheNamedOriginShowsThePageInAFrame(t *testing.T) {
	browsertest.Chromium(t)
	f := serveFramed(t)
	for i, sandbox := range []string{"", "allow-scripts allow-same-origin"} {
		id := fmt.Sprintf("q%d", i+1)
		browsertest.Drive(t, time.Minute, func(ctx context.Context) error {
			before := f.followers()
			if err := chromedp.Do(ctx, chromedp.Navigate(f.allowed+"/?sandbox="+strings.ReplaceAll(sandbox, " ", "+"))); err != nil {
				return err
			}
			// The question comes once the frame follows the run, so the
			// page shows it live, from its events.
			waitfor.WaitFor(t, "the framed page to follow the run", func() bool { return f.followers() > before })
			f.event(events.Question{Event: "question", ID: id, Step: "review", Ask: "Ship it?"})
			fctx, cancel := frameTarget(t, ctx, f.page)
			defer cancel()
			origin, err := evaluate(fctx, strings.ReplaceAll(answerInFrame, "ID", id))
			if err != nil {
				return fmt.Errorf("sandbox %q: %w", sandbox, err)
			}
			if want, _ := strings.CutSuffix(f.page, "/tok/expert"); origin != want {
				t.Errorf("sandbox %q: the framed page's origin is %q, not the page's own %q", sandbox, origin, want)
			}
			return nil
		})
		select {
		case r := <-f.replies:
			if r["answer"] != id || r["text"] != "ship it" {
				t.Errorf("sandbox %q: the run got %v", sandbox, r)
			}
		default:
			t.Errorf("sandbox %q: the run got no answer", sandbox)
		}
	}

	// A sandbox of allow-scripts alone gives the frame an opaque origin: the
	// browser refuses events and view for want of CORS headers, so the
	// Expert page draws none of the run while the Simple page shows it as
	// the server drew it; each post fails its preflight, which the server
	// answers 405, so none reaches it; and local storage is refused.
	for _, pg := range []string{"expert", "simple"} {
		browsertest.Drive(t, time.Minute, func(ctx context.Context) error {
			posted := len(f.posted())
			if err := chromedp.Do(ctx, chromedp.Navigate(f.allowed+"/?sandbox=allow-scripts&page="+pg)); err != nil {
				return err
			}
			fctx, cancel := frameTarget(t, ctx, f.base+pg)
			defer cancel()
			out, err := evaluate(fctx, opaqueInFrame)
			if err != nil {
				return fmt.Errorf("the %s page under allow-scripts: %w", pg, err)
			}
			var got struct {
				Origin, Events, View, Reply, Upload, Storage string
				Card, Run                                    bool
			}
			if err := json.Unmarshal([]byte(out), &got); err != nil {
				return err
			}
			if got.Origin != "null" || got.Events != "error" || got.View != "error" || got.Reply != "TypeError" || got.Upload != "TypeError" || got.Storage != "SecurityError" {
				t.Errorf("the %s page under allow-scripts: %s", pg, out)
			}
			if pg == "expert" && got.Card || pg == "simple" && !got.Run {
				t.Errorf("the %s page under allow-scripts draws the run %v, its step card %v", pg, got.Run, got.Card)
			}
			if p := f.posted()[posted:]; !slices.Equal(p, []string{"OPTIONS reply 405", "OPTIONS upload 405"}) {
				t.Errorf("the %s page under allow-scripts sent %v, not the two preflights", pg, p)
			}
			return nil
		})
	}

	// A frame of another origin is refused by the page's policy, so the
	// page's scripts never run: it asks for no events and no view.
	browsertest.Drive(t, time.Minute, func(ctx context.Context) error {
		var mu sync.Mutex
		var refused bool
		if err := chromedp.Listen(ctx, func(ev any) {
			if e, ok := ev.(*cdplog.EventEntryAdded); ok && strings.Contains(e.Entry.Text, `violates the following Content Security Policy directive: "frame-ancestors `+f.allowed+`"`) {
				mu.Lock()
				refused = true
				mu.Unlock()
			}
		}); err != nil {
			return err
		}
		asked := len(f.routes())
		if err := chromedp.Do(ctx, func(ctx context.Context, tg *chromedp.Target) (chromedp.Void, error) {
			_, err := cdp.Call(ctx, tg, cdplog.Enable, cdp.Empty{})
			return chromedp.Void{}, err
		}, chromedp.Navigate(f.other+"/")); err != nil {
			return err
		}
		waitfor.WaitFor(t, "the browser to refuse the frame", func() bool {
			mu.Lock()
			defer mu.Unlock()
			return refused
		})
		if got := f.routes()[asked:]; !slices.Equal(got, []string{"expert"}) {
			t.Errorf("a frame of another origin asked for %v, not the page alone", got)
		}
		return nil
	})
}
