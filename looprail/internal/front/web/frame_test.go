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
// the Expert page.
type framed struct {
	w *Web
	// page is the Expert page's address, allowed the origin of the
	// embedder at http://localhost:<port>, and other the embedder's same
	// server at http://127.0.0.1:<port>, an origin it does not name.
	page, allowed, other string
	// replies are the answers the page posted, as the run got them.
	replies chan map[string]any

	mu sync.Mutex
	// asked are the routes the page's server was asked for, in order.
	asked []string
}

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
	f := &framed{w: New(ln.Addr().String(), "tok", nil), page: "http://" + ln.Addr().String() + "/tok/expert",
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
		f.mu.Lock()
		f.asked = append(f.asked, strings.TrimPrefix(r.URL.Path, "/tok/"))
		f.mu.Unlock()
		f.w.Handler().ServeHTTP(rw, r)
	})}
	embedder := &http.Server{Handler: http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		sandbox := ""
		if s := r.URL.Query().Get("sandbox"); s != "" {
			sandbox = fmt.Sprintf(` sandbox="%s"`, s)
		}
		fmt.Fprintf(rw, `<!doctype html><title>An app</title><iframe width="1200" height="760" src="%s"%s></iframe>`, f.page, sandbox)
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

// A page of the one origin web.frame_ancestors names shows the Expert page
// in a frame with no sandbox, or a sandbox that keeps allow-same-origin: the
// frame keeps the page's own origin, follows the run live and answers its
// question under the rule every post follows, as a page of the run's own.
// A page of any other origin gets an empty frame, whose page never runs.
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
			var frame target.ID
			waitfor.WaitFor(t, "the frame's own target", func() bool {
				targets, err := chromedp.Targets(ctx)
				for _, tg := range targets {
					if err == nil && tg.Type == "iframe" && tg.URL == f.page {
						frame = tg.TargetID
					}
				}
				return frame != ""
			})
			fctx, cancel := chromedp.NewContext(ctx, chromedp.WithTargetID(frame))
			defer cancel()
			origin, err := chromedp.Run(fctx, func(ctx context.Context, tg *chromedp.Target) (string, error) {
				res, err := cdp.Call(ctx, tg, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: strings.ReplaceAll(answerInFrame, "ID", id), AwaitPromise: new(true), ReturnByValue: new(true)})
				if err != nil {
					return "", err
				}
				if res.ExceptionDetails != nil {
					return "", errors.New(res.ExceptionDetails.Text + " " + res.ExceptionDetails.Exception.Description)
				}
				var s string
				return s, json.Unmarshal(res.Result.Value, &s)
			})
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
