package browsertest

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/chromedp/chromedp"
)

// TraceEnv names a folder where each test binary appends what its browser
// and Node processes did, one JSON object per line in <binary>-<pid>.jsonl:
// the launch, each context, tab and load, the teardown and each Node run,
// with their start, wall time and the protocol calls a load made. A load
// also says which storage keys its pages set and left, as probe records
// them. The binary's last line, "trace cost", is the wall time the trace
// and the probe took in all. The web baseline (nix/dev/web_baseline.py)
// reads it; unset, nothing is written and no probe runs.
const TraceEnv = "LOOPRAIL_WEB_TRACE"

// Span is one line of the trace.
type Span struct {
	Kind   string   `json:"kind"`
	Start  float64  `json:"start"`
	WallMS float64  `json:"wall_ms"`
	Test   string   `json:"test,omitempty"`
	URL    string   `json:"url,omitempty"`
	Width  int64    `json:"width,omitempty"`
	Height int64    `json:"height,omitempty"`
	Again  bool     `json:"again,omitempty"`
	Calls  int64    `json:"calls,omitempty"`
	Suite  string   `json:"suite,omitempty"`
	Files  int      `json:"files,omitempty"`
	UserMS float64  `json:"user_ms,omitempty"`
	SysMS  float64  `json:"sys_ms,omitempty"`
	RSSKiB int64    `json:"rss_kib,omitempty"`
	Failed bool     `json:"failed,omitempty"`
	Probed bool     `json:"probed,omitempty"`
	Left   []string `json:"left,omitempty"`
	Binary string   `json:"binary"`
	PID    int      `json:"pid"`
}

var (
	traceMu   sync.Mutex
	traceFile *os.File
	traceOpen sync.Once
	// traceSpent is the wall time, in nanoseconds, the trace and the probe
	// took in this binary, which traceCost writes once as it ends.
	traceSpent atomic.Int64
	traceEnd   sync.Once
)

func tracing() bool { return os.Getenv(TraceEnv) != "" }

func trace(s Span, start time.Time) {
	if !tracing() {
		return
	}
	defer spent(time.Now())
	traceOpen.Do(func() {
		dir := os.Getenv(TraceEnv)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return
		}
		name := fmt.Sprintf("%s-%d.jsonl", filepath.Base(os.Args[0]), os.Getpid())
		traceFile, _ = os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	})
	if traceFile == nil {
		return
	}
	s.Start = float64(start.UnixMicro()) / 1e6
	s.WallMS = float64(time.Since(start).Microseconds()) / 1e3
	s.Binary = filepath.Base(os.Args[0])
	s.PID = os.Getpid()
	line, err := json.Marshal(s)
	if err != nil {
		return
	}
	traceMu.Lock()
	defer traceMu.Unlock()
	_, _ = traceFile.Write(append(line, '\n'))
}

func spent(begun time.Time) { traceSpent.Add(int64(time.Since(begun))) }

// traceCost writes what the trace and the probe took, once, as the binary
// ends.
func traceCost() {
	if !tracing() {
		return
	}
	traceEnd.Do(func() {
		trace(Span{Kind: "trace cost"}, time.Now().Add(-time.Duration(traceSpent.Load())))
	})
}

// probe is what a traced tab runs in each new document: it notes each key
// a page sets in local or session storage, in the top document's list when
// it may reach it, so the trace says what a load leaves for the next page
// in its context. Pages of other tabs set none of it, though they share
// the storage.
const probe = `(() => {
  let writes;
  try { writes = top.looprailTraceWrites ??= []; } catch (e) { writes = self.looprailTraceWrites ??= []; }
  const kind = (s) => {
    try { if (s === localStorage) return 'local'; } catch (e) {}
    try { if (s === sessionStorage) return 'session'; } catch (e) {}
    return '';
  };
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    const k = kind(this);
    if (k) writes.push([k, String(key)]);
    return set.call(this, key, value);
  };
})()`

// probed is what a traced load evaluates once its page has reported: the
// keys its pages set that are still there, as "local:<key>" or
// "session:<key>".
const probed = `(() => {
  const left = new Set();
  for (const [k, key] of self.looprailTraceWrites ?? []) {
    try {
      if ((k === 'local' ? localStorage : sessionStorage).getItem(key) !== null) left.add(k + ':' + key);
    } catch (e) {}
  }
  return [...left].sort();
})()`

// usage adds what a finished process used to s.
func usage(s *Span, state *os.ProcessState) {
	if state == nil {
		return
	}
	s.UserMS = float64(state.UserTime().Microseconds()) / 1e3
	s.SysMS = float64(state.SystemTime().Microseconds()) / 1e3
	if ru, ok := state.SysUsage().(*syscall.Rusage); ok {
		s.RSSKiB = ru.Maxrss
	}
}

// counted is a tab's session that counts the calls a load sends.
type counted struct {
	*chromedp.Target
	n *int64
}

func (c counted) Call(ctx context.Context, method string, params, result any) error {
	*c.n++
	return c.Target.Call(ctx, method, params, result)
}
