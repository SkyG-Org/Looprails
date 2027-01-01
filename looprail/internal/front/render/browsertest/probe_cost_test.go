package browsertest

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
	cdpruntime "github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/chromedp"
)

// ProbeCostEnv names the file TestProbeCost writes.
const ProbeCostEnv = "LOOPRAIL_PROBE_COST"

// probeCall is what one kind of the probe's work cost, per call, over n
// calls in a row: Chromium's process group and this process, in CPU, and
// the wall time.
type probeCall struct {
	ChromiumCPU float64 `json:"chromium_cpu_ms"`
	GoCPU       float64 `json:"go_cpu_ms"`
	WallMS      float64 `json:"wall_ms"`
}

// TestProbeCost measures the trace's storage probe alone, on one page of
// floorPages in one tab, so the web baseline can bound what the probe adds
// to a probed sample: the evaluation each load runs, the script each tab
// adds, the script's run in a document over an empty evaluation, and the
// gets and sets its wrappers slow, against the same through the originals. It writes them to the file
// ProbeCostEnv names, and runs only when it names one.
func TestProbeCost(t *testing.T) {
	out := os.Getenv(ProbeCostEnv)
	if out == "" {
		t.Skip(ProbeCostEnv + " names no file for the probe's cost")
	}
	Chromium(t)
	t.Setenv(TraceEnv, filepath.Join(t.TempDir(), "trace"))
	t.Setenv(ProbeEnv, "1")
	const n = 1000
	pg := floorPages(t)[0]
	w, h := parseSize(t, pg.size)
	b, err := launch(false)
	if err != nil {
		t.Fatal(err)
	}
	defer b.stop()
	p, err := b.newProfile()
	if err != nil {
		t.Fatal(err)
	}
	o, err := b.newTab(p.id, w, h)
	if err != nil {
		t.Fatal(err)
	}
	defer o.close()
	if _, err := o.load(w, h, 10*time.Second, pg.url, tab{}, false); err != nil {
		t.Fatal(err)
	}
	evaluate := func(expr string) func(ctx context.Context, tg *chromedp.Target) error {
		return func(ctx context.Context, tg *chromedp.Target) error {
			_, err := cdp.Call(ctx, tg, cdpruntime.Evaluate, cdpruntime.EvaluateParams{Expression: expr, ReturnByValue: new(true)})
			return err
		}
	}
	calls := map[string]probeCall{}
	measure := func(name string, call func(ctx context.Context, tg *chromedp.Target) error) {
		t.Helper()
		_, err := chromedp.Run(o.ctx, func(ctx context.Context, tg *chromedp.Target) (struct{}, error) {
			chromium, self, begun := groupCPU(b.proc.Pid), selfCPU(), time.Now()
			for range n {
				if err := call(ctx, tg); err != nil {
					return struct{}{}, err
				}
			}
			calls[name] = probeCall{
				ChromiumCPU: (groupCPU(b.proc.Pid) - chromium) / n,
				GoCPU:       (selfCPU() - self) / n,
				WallMS:      float64(time.Since(begun).Microseconds()) / 1e3 / n,
			}
			return struct{}{}, nil
		})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	// The evaluation a load runs first, on the lists the page's own load
	// left, as the gets and sets below lengthen them.
	measure("probed", evaluate(probed))
	measure("empty evaluate", evaluate("0"))
	// The wrappers next, before the probe script below wraps them again:
	// a hundred gets or sets an evaluation, through them and through the
	// originals the probe keeps.
	for _, op := range []struct{ name, wrapped, plain string }{
		{"get", "localStorage.getItem('probe-cost')", "self.looprailProbeGet.call(localStorage, 'probe-cost')"},
		{"set", "localStorage.setItem('probe-cost', '1')", "self.looprailProbeSet.call(localStorage, 'probe-cost', '1')"},
	} {
		measure(wrappers+" "+op.name, evaluate("for (let i = 0; i < "+perEvaluation+"; i++) "+op.wrapped))
		measure("plain "+op.name, evaluate("for (let i = 0; i < "+perEvaluation+"; i++) "+op.plain))
	}
	measure("probe script", evaluate(probe))
	measure("add script", func(ctx context.Context, tg *chromedp.Target) error {
		_, err := cdp.Call(ctx, tg, page.AddScriptToEvaluateOnNewDocument, page.AddScriptToEvaluateOnNewDocumentParams{Source: probe})
		return err
	})
	data, err := json.MarshalIndent(map[string]any{"page": pg.name, "n": n, "per_evaluation": perEvaluation, "per_call": calls}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(out, data, 0o644); err != nil {
		t.Fatal(err)
	}
}

// wrappers names the evaluations of perEvaluation gets or sets through the
// probe's wrappers, which TestProbeCost sets beside the same through the
// originals.
const (
	wrappers      = "wrapped"
	perEvaluation = "100"
)
