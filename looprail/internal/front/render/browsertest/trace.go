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
// the launch, or the connection to a suite's browser and its end, each
// context, tab and load, the teardown and each Node run,
// with their start, wall time and the protocol calls a load made. The
// binary's last line, "trace cost", is the wall time writing the trace
// took, and the probe's apart. The web baseline (nix/dev/web_baseline.py)
// reads it; unset, nothing is written and no probe runs.
const TraceEnv = "LOOPRAIL_WEB_TRACE"

// ProbeEnv, set with TraceEnv, makes each tab run probe: a load line then
// says which storage keys its pages read before they set them, which they
// set and left, and the page's origin.
const ProbeEnv = "LOOPRAIL_WEB_PROBE"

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
	Read   []string `json:"read,omitempty"`
	Sets   int      `json:"sets,omitempty"`
	Gets   int      `json:"gets,omitempty"`
	Origin string   `json:"origin,omitempty"`
	// ProbeMS is the wall time the probe took in the binary, on the
	// "trace cost" line.
	ProbeMS float64 `json:"probe_ms,omitempty"`
	Binary  string  `json:"binary"`
	PID     int     `json:"pid"`
}

var (
	traceMu   sync.Mutex
	traceFile *os.File
	traceOpen sync.Once
	// traceSpent and probeSpent are the wall time, in nanoseconds, writing
	// the trace and running the probe took in this binary, which traceCost
	// writes once as it ends.
	traceSpent atomic.Int64
	probeSpent atomic.Int64
	traceEnd   sync.Once
)

func tracing() bool { return os.Getenv(TraceEnv) != "" }

func probing() bool { return tracing() && os.Getenv(ProbeEnv) != "" }

func trace(s Span, start time.Time) {
	if !tracing() {
		return
	}
	defer func(begun time.Time) { traceSpent.Add(int64(time.Since(begun))) }(time.Now())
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

func probeTook(begun time.Time) { probeSpent.Add(int64(time.Since(begun))) }

// traceCost writes what the trace and the probe took, once, as the binary
// ends: the trace's own writes as the line's wall time, the probe apart.
func traceCost() {
	if !tracing() {
		return
	}
	traceEnd.Do(func() {
		s := Span{Kind: "trace cost", ProbeMS: float64(probeSpent.Load()) / 1e6}
		trace(s, time.Now().Add(-time.Duration(traceSpent.Load())))
	})
}

// probe is what a probed tab runs in each new document. It notes each key
// a page reads in local or session storage before it sets it, and each key
// it sets, in the top document's lists when it may reach them, so the trace
// says what a load needs of the pages before it and leaves for those after.
// Pages of other tabs touch none of it, though they share the storage.
const probe = `(() => {
  let log;
  try { log = top.looprailProbe ??= {sets: [], reads: [], gets: 0}; } catch (e) { log = self.looprailProbe ??= {sets: [], reads: [], gets: 0}; }
  const kind = (s) => {
    try { if (s === localStorage) return 'local'; } catch (e) {}
    try { if (s === sessionStorage) return 'session'; } catch (e) {}
    return '';
  };
  const set = Storage.prototype.setItem, get = Storage.prototype.getItem;
  self.looprailProbeGet = get;
  self.looprailProbeSet = set;
  Storage.prototype.setItem = function (key, value) {
    const k = kind(this);
    if (k) log.sets.push([k, String(key)]);
    return set.call(this, key, value);
  };
  Storage.prototype.getItem = function (key) {
    const k = kind(this);
    log.gets++;
    if (k && !log.sets.some(([sk, skey]) => sk === k && skey === String(key))) log.reads.push([k, String(key)]);
    return get.call(this, key);
  };
})()`

// probed is what a probed load evaluates once its page has reported: the
// keys its pages read before they set them, the keys they set that are
// still there, each as "local:<key>" or "session:<key>", how many sets and
// gets they made, and the page's origin.
const probed = `(() => {
  const log = self.looprailProbe ?? {sets: [], reads: [], gets: 0};
  const get = self.looprailProbeGet ?? Storage.prototype.getItem;
  const name = ([k, key]) => k + ':' + key;
  const left = new Set();
  for (const [k, key] of log.sets) {
    try {
      if (get.call(k === 'local' ? localStorage : sessionStorage, key) !== null) left.add(name([k, key]));
    } catch (e) {}
  }
  return {
    left: [...left].sort(), read: [...new Set(log.reads.map(name))].sort(),
    sets: log.sets.length, gets: log.gets, origin: location.origin,
  };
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
