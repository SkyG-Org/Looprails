//go:build gengolden

// This file writes the cases the Blood test "every case gives Go's answers"
// of internal/front/gen reads, with Go's answer to each: one JSON object a
// line. It is a test of Go's package gen, put into it by go test -overlay,
// so it calls the package as it ships. Run it from blood/:
//
//	d=$(cd .. && pwd); printf '{"Replace":{"%s/looprail/internal/front/gen/zz_golden_test.go":"%s/blood/internal/front/gen/testdata/gen.go"}}' "$d" "$d" > "$TMPDIR/gen-overlay.json"
//	LOOPRAIL_GEN_OUT="$d/blood/internal/front/gen/testdata/golden.jsonl" go -C ../looprail test -count=1 -tags gengolden -overlay "$TMPDIR/gen-overlay.json" -run '^TestWriteGenGolden$' ./internal/front/gen/
//
// LOOPRAIL_GEN_RUNS (20) is how many runs it makes up, LOOPRAIL_GEN_SEED
// (1) seeds them, LOOPRAIL_GEN_EVERY (100) reads the recorded streams
// after every so many events, LOOPRAIL_GEN_REPORTS (3) is how many reports
// each reading checks, LOOPRAIL_GEN_LATER (4) reads one in so many of them
// a second time, later, and LOOPRAIL_GEN_ACTIVITIES (30) is how many logs
// of an agent step it makes up. LOOPRAIL_GEN_REFS (10) and
// LOOPRAIL_GEN_OUTLINES (1) bound the references each reading looks up and
// the outlines it writes. A reading keeps only the cases that show the dump
// something it has not seen, as out.novel says; LOOPRAIL_GEN_ALL=1 keeps
// every case. The defaults write the checkout's golden.jsonl; larger
// values with LOOPRAIL_GEN_ALL=1, written outside the checkout and named by
// the test's LOOPRAIL_GEN_GOLDEN, make a differential of any size.
package gen

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/design"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/progress"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// genBase is when the waits of every reading start, each event one second
// after the one before.
var genBase = time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)

// kv is one member of an object written in order.
type kv struct {
	k string
	v any
}

// obj is an object whose members keep their order.
type obj []kv

func (o obj) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, m := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, _ := json.Marshal(m.k)
		b.Write(k)
		b.WriteByte(':')
		v, err := json.Marshal(m.v)
		if err != nil {
			return nil, err
		}
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// ns is a time as nanoseconds since 1970, nil for the zero time.
func ns(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UnixNano()
}

func nsp(t *time.Time) any {
	if t == nil {
		return nil
	}
	return ns(*t)
}

func strs(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func envInt(name string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(name)); err == nil {
		return v
	}
	return def
}

// out writes each line of the dump. Unless LOOPRAIL_GEN_ALL is 1, a
// reading keeps only the references, fills and checks that show the dump
// something it has not seen, by what novel says of each, and a stream is
// written only when a reading of it is kept: the defaults read a large
// corpus and keep a small dump of it.
type out struct {
	w       *bytes.Buffer
	lines   int
	all     bool
	seen    map[string]bool
	pending any
}

// novel says one of keys is new to the dump, and notes each as seen. Every
// key is seen when the dump keeps all.
func (o *out) novel(keys ...string) bool {
	fresh := o.all
	for _, k := range keys {
		if !o.seen[k] {
			o.seen[k] = true
			fresh = true
		}
	}
	return fresh
}

// stream holds a stream's line until a reading of it is kept.
func (o *out) stream(v any) {
	if o.all {
		o.put(v)
		return
	}
	o.pending = v
}

// snap writes a reading, after its stream's line when that waits.
func (o *out) snap(v any) {
	if o.pending != nil {
		o.put(o.pending)
		o.pending = nil
	}
	o.put(v)
}

// vocabulary are the words of the package's own string literals, which
// every message it writes is made of, past what it quotes.
var vocabulary = func() map[string]bool {
	words := map[string]bool{}
	files, _ := filepath.Glob("*.go")
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, _ := os.ReadFile(f)
		for _, lit := range literal.FindAllString(string(b), -1) {
			for _, w := range wordText.FindAllString(lit, -1) {
				words[w] = true
			}
		}
	}
	return words
}()

var (
	literal  = regexp.MustCompile("\"(?:[^\"\\\\\\n]|\\\\.)*\"|`[^`]*`")
	wordText = regexp.MustCompile(`[a-z]+`)
	piece    = regexp.MustCompile(`[a-z]+|[^a-z]+`)
	quoted   = regexp.MustCompile(`"(?:[^"\\]|\\.)*"`)
)

// shapeOfText is a message with what it quotes, and each word that is not
// one of the package's literals' words, made one, so a message counts once
// whatever step, text or number it names.
func shapeOfText(s string) string {
	var out []string
	for _, w := range strings.Fields(quoted.ReplaceAllString(s, "_")) {
		bare := strings.TrimRight(w, ",.;:()")
		if !(vocabulary[bare] || strings.Trim(w, ",.;:()") == "") {
			w = "_" + w[len(bare):]
		}
		if n := len(out); n > 0 && out[n-1] == "_" && w == "_" {
			continue
		}
		out = append(out, w)
	}
	return strings.Join(out, " ")
}

// ruleOf is the rule a message of check names: the part of the report it
// is on, past its fields and indices, and the shape of what it says.
func ruleOf(m string) string {
	at, rest, ok := strings.Cut(m, ": ")
	if !ok {
		return shapeOfText(m)
	}
	if i := strings.IndexAny(at, ".[ "); i >= 0 {
		at = at[:i]
	}
	return at + ": " + shapeOfText(rest)
}

// outlineKeys are what an outline holds: the members of its steps and
// items, and their states, at each depth.
func outlineKeys(o Outline) []string {
	keys := each("outline", o.Description != "", len(o.Inputs) > 0, len(o.Outputs) > 0, len(o.StateKeys) > 0, len(o.Requests) > 0)
	var walk func(steps []OutlineStep, depth int)
	walk = func(steps []OutlineStep, depth int) {
		for _, s := range steps {
			keys = append(keys, fmt.Sprint("ostep", depth, s.Kind, s.Status, s.Round > 0, s.SentBack > 0, s.SendsBackTo != "", s.Items != nil, s.Looprail != "", s.Folded != "", len(s.Steps) > 0))
			if it := s.Items; it != nil {
				keys = append(keys, fmt.Sprint("oitems", depth, it.Known, it.Passed > 0, it.Unlisted > 0, len(it.List) > 0))
				for _, x := range it.List {
					keys = append(keys, fmt.Sprint("oitem", depth, x.Status, len(x.Steps) > 0))
					walk(x.Steps, depth+1)
				}
			}
			walk(s.Steps, depth+1)
		}
	}
	walk(o.Steps, 0)
	return keys
}

// each is a key for each value of what, one by one: novel counts a case
// for a value no case had, not for a mix of values.
func each(what string, values ...any) []string {
	var out []string
	for i, v := range values {
		out = append(out, fmt.Sprint(what, i, "=", v))
	}
	return out
}

func (o *out) put(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	o.w.Write(b)
	o.w.WriteByte('\n')
	o.lines++
}

func TestWriteGenGolden(t *testing.T) {
	path := os.Getenv("LOOPRAIL_GEN_OUT")
	if path == "" {
		t.Skip("LOOPRAIL_GEN_OUT names no file")
	}
	o := &out{w: &bytes.Buffer{}, all: os.Getenv("LOOPRAIL_GEN_ALL") == "1", seen: map[string]bool{}}
	r := rand.New(rand.NewSource(int64(envInt("LOOPRAIL_GEN_SEED", 1))))
	every := envInt("LOOPRAIL_GEN_EVERY", 100)
	reports := envInt("LOOPRAIL_GEN_REPORTS", 3)
	pure(o, r)
	activities(o, r, envInt("LOOPRAIL_GEN_ACTIVITIES", 30))
	root, _ := filepath.Abs(filepath.Join("..", "..", "..", ".."))
	files, _ := filepath.Glob(filepath.Join(root, "looprail", "internal", "*", "*", "testdata", "*", "events.jsonl"))
	more, _ := filepath.Glob(filepath.Join(root, "looprail", "internal", "*", "*", "testdata", "*.golden.jsonl"))
	cli, _ := filepath.Glob(filepath.Join(root, "looprail", "internal", "*", "testdata", "*", "events.jsonl"))
	files = append(append(files, more...), cli...)
	sort.Strings(files)
	id := 0
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		var lines []string
		for _, l := range strings.Split(string(b), "\n") {
			if strings.TrimSpace(l) != "" {
				lines = append(lines, l)
			}
		}
		rel, _ := filepath.Rel(filepath.Join(root, "looprail"), f)
		id++
		o.stream(obj{{"kind", "stream"}, {"id", id}, {"file", filepath.ToSlash(rel)}})
		stream(o, r, id, lines, every, reports)
	}
	var designs []string
	for _, d := range fixedDesigns() {
		designs = append(designs, d)
	}
	looprails, _ := filepath.Glob(filepath.Join(root, ".agents", "looprails", "*.toml"))
	sort.Strings(looprails)
	for _, l := range looprails {
		f, err := spec.Load(l)
		if err != nil {
			continue
		}
		d := design.Of(f, filepath.Dir(l))
		d.Path = ""
		b, _ := json.Marshal(d)
		// A design names its files by their path: keep it relative to the
		// checkout, so every checkout writes the same bytes.
		designs = append(designs, strings.ReplaceAll(string(b), root+string(filepath.Separator), ""))
	}
	runs := envInt("LOOPRAIL_GEN_RUNS", 20)
	for i := 0; i < runs; i++ {
		var d string
		if i%3 == 2 || len(designs) == 0 {
			d = randomDesign(r)
		} else {
			d = designs[i%len(designs)]
		}
		lines := randomRun(r, d)
		id++
		o.stream(obj{{"kind", "stream"}, {"id", id}, {"events", lines}})
		stream(o, r, id, lines, 1+r.Intn(3), reports)
	}
	if err := os.WriteFile(path, o.w.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Logf("%d lines", o.lines)
}

// stream reads lines into a model, observing the waits after each, and
// dumps a reading after every every events and after the last.
func stream(o *out, r *rand.Rand, id int, lines []string, every, reports int) {
	run := model.New()
	w := progress.NewWaits(genBase)
	last := genBase
	for k, l := range lines {
		ln, err := events.Decode([]byte(l))
		if err == nil && ln.Direction == events.DirEvent {
			run.Apply(ln.Value)
		}
		clock := genBase.Add(time.Duration(k+1) * time.Second)
		w.Observe(run, clock)
		if t := lastTime(run); t.After(last) {
			last = t
		}
		if (k+1)%every != 0 && k != len(lines)-1 {
			continue
		}
		for i, d := range []time.Duration{time.Minute, 7*time.Minute + 3*time.Second} {
			if i > 0 && r.Intn(envInt("LOOPRAIL_GEN_LATER", 4)) != 0 {
				continue
			}
			now := last.Add(d)
			snapshot(o, r, id, k+1, run.Clone(), w.Clone(), now, reports)
		}
	}
}

// lastTime is the latest time a step of run holds.
func lastTime(run *model.Run) time.Time {
	var t time.Time
	for _, list := range [][]*model.Step{run.Steps, run.Earlier} {
		for _, s := range list {
			for _, x := range []*time.Time{s.Started, s.Finished} {
				if x != nil && x.After(t) {
					t = *x
				}
			}
		}
	}
	return t
}

// snapshot dumps what each function of the package gives for run read at
// now: the tree front/progress builds, references found, frames, the live
// agent steps, outlines, filled tokens and checked reports.
func snapshot(o *out, r *rand.Rand, id, after int, run *model.Run, w *progress.Waits, now time.Time, reports int) {
	snap := progress.New(run, w, now, progress.Options{})
	refs := refsOf(r, snap)
	logs := map[string][]Sign{}
	acts := map[string]*Activity{}
	var keys []string
	for _, l := range snap.Tree.Leaves {
		k := l.Node.D.Kind
		if (k == spec.KindAgent || k == spec.KindAgentGate) && r.Intn(4) > 0 {
			signs := randomSigns(r, now)
			logs[l.Node.Key] = signs
			a := &Activity{}
			for _, s := range signs {
				a.Add(1, s)
			}
			acts[l.Node.Key] = a
			keys = append(keys, l.Node.Key)
		}
	}
	sort.Strings(keys)
	var logList []any
	for _, k := range keys {
		logList = append(logList, obj{{"key", k}, {"signs", signsJSON(logs[k])}})
	}
	logFn := func(key string) *Activity { return acts[key] }
	f := NewFinder(snap)
	var finds []any
	for _, ref := range refs {
		ts, ok := f.Find(ref)
		var tj []any
		for _, t := range ts {
			start, end := t.Span()
			d, of := t.Count()
			var ran []string
			for _, n := range t.Ran() {
				ran = append(ran, n.Key)
			}
			holds := []bool{}
			for _, l := range snap.Tree.Leaves {
				holds = append(holds, t.Holds(l))
			}
			tj = append(tj, obj{{"key", t.Key()}, {"state", t.State()}, {"start", nsp(start)}, {"end", nsp(end)}, {"done", d}, {"of", of},
				{"loop", t.Loop()}, {"rounds", t.Rounds()}, {"ran", strs(ran)}, {"holds", holds}})
		}
		live := ""
		if l := f.Live(ts); l != nil {
			live = l.Node.Key
		}
		fr := obj{{"ok", false}}
		if frame, chain, ok := f.Frame(ref); ok {
			fr = obj{{"ok", true}, {"prefix", frame.Prefix}, {"loop", frame.Loop}, {"design", frame.Design}, {"chain", chainJSON(chain)}, {"nodes", len(frame.Nodes)}}
		}
		agent := ""
		if l, ok := AgentOf(snap, ref); ok {
			agent = l.Node.Key
		}
		keys := append(each("find", ok, len(ts) > 1, live != "", agent != "", fr[0].v, len(fr) > 1 && fr[3].v == true), fmt.Sprint("find", ok, fr[0].v, live != "", agent != ""))
		for _, t := range ts {
			start, end := t.Span()
			d, of := t.Count()
			keys = append(keys, each("target", t.State(), t.Rounds() > 1, d > 0, of > 0, start == nil, end == nil, len(t.Ran()) > 0)...)
			keys = append(keys, fmt.Sprint("target", t.State(), t.Rounds() > 1))
		}
		if o.novel(keys...) {
			finds = append(finds, obj{{"ref", ref}, {"ok", ok}, {"targets", orEmpty(tj)}, {"live", live}, {"frame", fr}, {"agent_of", agent},
				{"design_key", DesignKey(ref)}})
		}
	}
	var live []string
	for _, l := range LiveAgents(snap) {
		live = append(live, l.Node.Key)
	}
	var outlines []any
	opens := [][]string{nil, pick(r, refs, 3)}
	for i, open := range opens {
		for _, all := range []bool{false, true} {
			if i > 0 && all || len(outlines) >= envInt("LOOPRAIL_GEN_OUTLINES", 1) {
				continue
			}
			ol := OutlineOf(snap, open, all)
			b, _ := json.Marshal(ol)
			if o.novel(outlineKeys(ol)...) {
				outlines = append(outlines, obj{{"open", strs(open)}, {"all", all}, {"json", string(b)}})
			}
		}
	}
	values := &Values{Find: f, Run: run, Now: now, Logs: logFn, Waits: snap.Waits}
	var fills []any
	for _, s := range tokenTexts(r, refs, run) {
		var parts []any
		for _, p := range values.Fill(s) {
			parts = append(parts, obj{{"text", p.Text}, {"token", p.Token}, {"since", ns(p.Since)}})
		}
		keys := []string{"fill"}
		for _, p := range values.Fill(s) {
			keys = append(keys, fmt.Sprint("part ", p.Token, p.Since.IsZero(), " ", shapeOfText(p.Text)))
		}
		if o.novel(keys...) {
			fills = append(fills, obj{{"text", s}, {"parts", orEmpty(parts)}, {"plain", Plain(values.Fill(s))}})
		}
	}
	var checks []any
	var pictures []Focus
	var lastReport *Report
	for i := 0; i < reports; i++ {
		raw := randomReport(r, snap, refs)
		opts := Options{Refuse: r.Intn(2) == 0, Last: lastReport, Pictures: pictures, QuietOK: time.Duration(r.Intn(3)) * time.Minute}
		if r.Intn(3) > 0 {
			opts.Logs = logFn
		}
		if r.Intn(4) == 0 {
			opts.Now = now.Add(time.Duration(r.Intn(20)) * time.Minute)
		}
		res, err := Check([]byte(raw), snap, opts)
		lastRaw := ""
		if lastReport != nil {
			b, _ := json.Marshal(lastReport)
			lastRaw = string(b)
		}
		c := obj{{"raw", raw}, {"refuse", opts.Refuse}, {"last", lastRaw}, {"pictures", picturesJSON(pictures)}, {"logs", opts.Logs != nil},
			{"now", ns(opts.Now)}, {"quiet_ok", int64(opts.QuietOK)}}
		if err != nil {
			c = append(c, kv{"err", err.Error()})
			if o.novel("err " + shapeOfText(err.Error())) {
				checks = append(checks, c)
			}
			continue
		}
		rep := res.Report
		b, _ := json.Marshal(rep)
		agent := ""
		if l, ok := AgentOf(snap, rep.AgentRef()); ok {
			agent = l.Node.Key
		}
		var draws []bool
		for _, l := range snap.Tree.Leaves {
			draws = append(draws, rep.Draws(l.Node.Key, agent))
		}
		var off []string
		for _, l := range rep.OffPicture(snap) {
			off = append(off, l.Node.Key)
		}
		same, redraws := false, false
		if lastReport != nil {
			same, redraws = rep.Same(*lastReport), rep.Redraws(*lastReport)
		}
		// Carry changes the agent it points at, which rep shares: carry a
		// copy.
		carried := rep
		if rep.Agent != nil {
			a := *rep.Agent
			carried.Agent = &a
		}
		carried.Carry(lastReport)
		cb, _ := json.Marshal(carried)
		parsed, perr := Parse(b)
		pb, _ := json.Marshal(parsed)
		c = append(c, kv{"report", string(b)}, kv{"cleared", rep.Cleared}, kv{"drops", strs(res.Drops)}, kv{"warnings", strs(res.Warnings)},
			kv{"refusals", strs(res.Refusals)}, kv{"agent", agent}, kv{"draws", draws}, kv{"off", strs(off)}, kv{"carried", string(cb)},
			kv{"parsed", string(pb)}, kv{"parse_ok", perr == nil}, kv{"same", same}, kv{"redraws", redraws}, kv{"picture", pictureJSON(snap, rep.Focus)})
		var notes []bool
		for _, n := range append(rep.Attention, Note{Ref: "request:nowhere"}) {
			notes = append(notes, rep.NoteOn(n.Ref) != nil)
		}
		c = append(c, kv{"note_on", notes})
		keys := each("check", rep.Cleared, same, redraws, perr == nil, len(off) > 0, opts.Logs != nil, opts.Refuse)
		for _, m := range res.Drops {
			keys = append(keys, "rule "+ruleOf(m))
		}
		for _, m := range res.Warnings {
			keys = append(keys, "warn "+ruleOf(m))
		}
		for _, m := range res.Refusals {
			keys = append(keys, "rule "+ruleOf(m))
		}
		if f := rep.Focus; f != nil {
			keys = append(keys, each("focus "+f.Shape, f.Name() != "", len(f.Places), len(f.Each), f.Lanes != nil, f.Pieces != nil)...)
		}
		if a := rep.Agent; a != nil {
			keys = append(keys, each("agent", a.Ref != "", a.As != "", a.Doing != "", a.Next != "", a.Pin != nil, a.QuietOK != "", len(a.Parts) > 0, a.At > 0, agent != "")...)
		}
		for _, n := range rep.Attention {
			keys = append(keys, each("note", strings.SplitN(n.Ref, ":", 2)[0], n.Crux != "", n.Lean != "", n.Sure, n.Why != "")...)
		}
		if o.novel(keys...) {
			checks = append(checks, c)
		}
		rep = carried
		if rep.Focus != nil {
			pictures = append(pictures, *rep.Focus)
		}
		saved := rep
		lastReport = &saved
	}
	var leafKeys []string
	for _, l := range snap.Tree.Leaves {
		n := l.Node
		leafKeys = append(leafKeys, each("node", n.D.Kind+" "+n.St, n.Q != nil, n.W != nil, n.Hatch, n.Frame != nil, n.More, n.Rej > 0, len(n.Items) > 0, len(l.Chain), SendsBack(n))...)
		for _, it := range n.Items {
			leafKeys = append(leafKeys, each("item", it.St, it.Cut, it.It != nil, it.Q != nil, it.W != nil, it.Frame != nil)...)
		}
	}
	// And each mix of what a node and an item hold, of every frame.
	var walk func(f *progress.Frame)
	walk = func(f *progress.Frame) {
		for _, n := range f.Nodes {
			leafKeys = append(leafKeys, fmt.Sprint("node", n.St, n.Q != nil, n.W != nil, n.Hatch, n.Frame != nil, len(n.Items) > 0, SendsBack(n)))
			for _, it := range n.Items {
				leafKeys = append(leafKeys, fmt.Sprint("item", it.St, it.Cut, it.It != nil, it.Q != nil, it.W != nil, it.Frame != nil))
				if it.Frame != nil && it.Frame != n.Frame {
					walk(it.Frame)
				}
			}
			if n.Frame != nil {
				walk(n.Frame)
			}
		}
	}
	walk(snap.Root)
	tree := o.novel(leafKeys...)
	if !tree && len(finds)+len(fills)+len(checks) == 0 {
		return
	}
	line := obj{{"kind", "snap"}, {"stream", id}, {"after", after}, {"now", now.UnixNano()}, {"logs", orEmpty(logList)}}
	if tree || o.all {
		line = append(line, kv{"tree", treeJSON(snap)})
	} else {
		outlines = nil
	}
	o.snap(append(line, kv{"finds", orEmpty(finds)}, kv{"live", strs(live)}, kv{"outlines", orEmpty(outlines)}, kv{"fills", orEmpty(fills)},
		kv{"checks", orEmpty(checks)}))
}

// pictureJSON is what a picture's methods give: its name, key and refs,
// which leaves it shows, and as a scene its keys and each leaf's place.
func pictureJSON(snap *progress.Snapshot, f *Focus) any {
	if f == nil {
		return nil
	}
	shows := []bool{}
	for _, l := range snap.Tree.Leaves {
		shows = append(shows, f.Shows(l.Node.Key))
	}
	out := obj{{"name", f.Name()}, {"key", f.Key()}, {"refs", strs(f.Refs())}, {"shows", shows}}
	if sc := f.Scene(); sc != nil {
		var places []int
		in, scShows := []bool{}, []bool{}
		for _, l := range snap.Tree.Leaves {
			k := DesignKey(l.Node.Key)
			places = append(places, sc.PlaceOf(k))
			in = append(in, sc.InFrame(l.Node.Key))
			scShows = append(scShows, sc.Shows(l.Node.Key))
		}
		out = append(out, kv{"frame_key", sc.FrameKey()}, kv{"piece_key", sc.PieceKey()}, kv{"place_of", places}, kv{"in_frame", in}, kv{"scene_shows", scShows})
	}
	return out
}

func orEmpty(v []any) []any {
	if v == nil {
		return []any{}
	}
	return v
}

func chainJSON(chain []progress.Link) []any {
	out := []any{}
	for _, k := range chain {
		item := -1
		if k.Item != nil {
			item = k.Item.Index
		}
		out = append(out, obj{{"node", k.Node.Key}, {"item", item}})
	}
	return out
}

// treeJSON is the tree of snap in Go's order: each frame's steps, each
// step's items, and the frames under them, after it.
func treeJSON(snap *progress.Snapshot) any {
	var nodes []any
	var walk func(f *progress.Frame)
	walk = func(f *progress.Frame) {
		for _, n := range f.Nodes {
			var items []any
			for _, it := range n.Items {
				items = append(items, obj{{"index", it.Index}, {"label", it.Label}, {"name", it.Name}, {"raw", it.Raw}, {"cut", it.Cut}, {"st", it.St},
					{"loop", it.Loop}, {"it", it.It != nil}, {"q", it.Q != nil}, {"w", it.W != nil}, {"frame", it.Frame != nil}})
			}
			started := progress.Started(n)
			nodes = append(nodes, obj{{"frame", f.Prefix}, {"floop", f.Loop}, {"key", n.Key}, {"name", n.Name}, {"loop", n.Loop}, {"st", n.St},
				{"s", n.S != nil}, {"q", n.Q != nil}, {"w", n.W != nil}, {"rej", n.Rej}, {"more", n.More}, {"max", n.Max}, {"hatch", n.Hatch},
				{"src", n.Src}, {"items", orEmpty(items)}, {"own", n.Frame != nil}, {"started", ns(started)}, {"sends_back", SendsBack(n)}})
			if n.Frame != nil {
				walk(n.Frame)
			}
			for _, it := range n.Items {
				if it.Frame != nil && it.Frame != n.Frame {
					walk(it.Frame)
				}
			}
		}
	}
	walk(snap.Root)
	var leaves []any
	for _, l := range snap.Tree.Leaves {
		leaves = append(leaves, obj{{"node", l.Node.Key}, {"chain", chainJSON(l.Chain)}})
	}
	var waits []any
	for _, q := range snap.Run.Requests {
		waits = append(waits, obj{{"id", q.ID}, {"since", ns(snap.Waits.OpenSince(q.ID, q.Step))}})
	}
	return obj{{"nodes", orEmpty(nodes)}, {"leaves", orEmpty(leaves)}, {"open_since", orEmpty(waits)},
		{"passed", progress.PassedCount(snap.Root.Nodes)}}
}

func picturesJSON(ps []Focus) []string {
	out := []string{}
	for _, p := range ps {
		b, _ := json.Marshal(p)
		out = append(out, string(b))
	}
	return out
}

func signsJSON(signs []Sign) []any {
	out := []any{}
	for _, s := range signs {
		out = append(out, obj{{"seq", s.Seq}, {"at", ns(s.At)}, {"kind", s.Kind}, {"block", s.Block}, {"text", s.Text}, {"tool", s.Tool},
			{"path", s.Path}, {"edited", s.Edited}})
	}
	return out
}

func pick(r *rand.Rand, list []string, n int) []string {
	var out []string
	for i := 0; i < n && len(list) > 0; i++ {
		out = append(out, list[r.Intn(len(list))])
	}
	return out
}

// refsOf are the references a reading probes: each design step, each
// leaf's key, items and rounds of them, and some that name nothing.
func refsOf(r *rand.Rand, snap *progress.Snapshot) []string {
	seen := map[string]bool{}
	var out []string
	add := func(s string) {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	if d := snap.Run.Design; d != nil {
		for _, st := range d.Steps {
			add(st.Step)
			if r.Intn(3) == 0 {
				add(st.Step + "@" + strconv.Itoa(1+r.Intn(3)))
			}
			if st.ForEach != "" {
				add(st.Step + "[" + strconv.Itoa(r.Intn(3)) + "]")
			}
		}
	}
	for _, l := range snap.Tree.Leaves {
		add(l.Node.Key)
	}
	for _, s := range []string{"", "nowhere", "a/b/c", "x@0", "x[1]@1/y", ":", "request:q1", "a\nb", "été[0]", "x[99999999999999999999]"} {
		add(s)
	}
	if most := envInt("LOOPRAIL_GEN_REFS", 10); len(out) > most {
		r.Shuffle(len(out), func(i, j int) { out[i], out[j] = out[j], out[i] })
		out = out[:most]
	}
	return out
}

// tokenTexts are texts of tokens on the run's parts.
func tokenTexts(r *rand.Rand, refs []string, run *model.Run) []string {
	var out []string
	for i := 0; i < 8; i++ {
		ref := ""
		if len(refs) > 0 {
			ref = refs[r.Intn(len(refs))]
		}
		kind := Tokens[r.Intn(len(Tokens))]
		if kind == TokenWaited && len(run.Requests) > 0 && r.Intn(2) == 0 {
			ref = run.Requests[r.Intn(len(run.Requests))].ID
			if r.Intn(2) == 0 {
				ref = RefRequest + ref
			}
		}
		tok := "{" + kind + ":" + ref + "}"
		if kind == TokenCount && r.Intn(3) == 0 {
			tok = "{count:" + ref + ":running}"
		}
		out = append(out, []string{tok, "x " + tok + " y", tok + tok, "{nope:" + ref + "}", "a {" + kind + ":" + ref}[r.Intn(5)])
	}
	return out
}

// words are pieces the generated texts are made of: plain words, digits,
// tokens, addresses, spelled counts, states, clocks, and characters Go and
// Blood read alike.
var words = []string{"Parts", "wait", "on", "one", "answer", "The", "run", "moves", "Making", "the", "change", "Review", "x", "it",
	"Two", "three", "first", "last round", "twice", "round 3", "5 min", "10:30", "passed", "in progress", "3 of 4", "50%", "2 steps",
	"#12", "#12b", "`v2.go`", "LRP-0046", "http://x.y", "www.site", "javascript:alert", "data:x", "ftp://h", "e.g.", "Done.", "Why?", "Now!",
	"été", "日本", "\U0001F600", "café", "\"quoted\"", "a\tb", "new\nline", "<b>", "&amp;", " ", "  ", "-",
	"{clock:", "}", "{x:y}", "{waited:q1}", "{silence:", "Kelvin\u212a", "\u017fs", "\u00e9www.site", "\u00e9two", "x_two", "\u2167", "\u01c5a",
	"\u03a3igma", "\u0663\u0664", "a\u00a0b", "a\u2003b", "\u00c9t\u00e9", "\ud7ff", "\u2029", "\u0085x", "ROUND 3", "Passed", "3\u00a0min"}

// hostile are reports written by hand, in forms a map cannot make: case
// and repeated member names, deep values, odd numbers and times.
var hostile = []string{
	`{"v":3,"now":"Waiting","focus":{"shape":"flow","places":[{"LABEL":"Alpha","Refs":["%s"]},{"label":"Beta","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"flow","places":[{"label":"Alpha","refs":["%s"],"label":"Gamma"},{"label":"Beta","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"SEQ":1,"Because":"Why."}}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"seq":18446744073709551615,"because":"Why."}}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"seq":18446744073709551616,"because":"Why."}}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","at":1.0,"plan":["a","b"]}}`,
	`{"v":3.0,"now":"Waiting"}`,
	`{"v":-0,"now":"Waiting"}`,
	`{"v":3,"v":3,"now":"First","now":"Second"}`,
	`{"v":3,"now":"Lone \ud800 surrogate"}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","places":[{"label":"Stage","refs":["%s"],"show":{"LAST":true}}],"pieces":{"OF":"%s"}}}`,
	`  {"v":3,"now":"Spaced"}  `,
	`{"v":3,"now":"Waiting"}]`,
	`{"v":3,"now":"\u00e9www.example"}`,
	`{"v":3,"now":"Caf\u00e9 two \u00e9two"}`,
	`{"v":3,"now":"Waiting","more":null,"attention":null,"agent":null,"focus":null}`,
	`{"v":3,"now":"Waiting","attention":[null,{"ref":"request:%s","crux":"Pick"}]}`,
	`{"v":3,"now":"Waiting","focus":{"shape":" none ","why":"x"}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"items","of":"%s","noun":"part","each":null}}`,
	`{"v":3,"now":"Waiting","agent":{"plan":null,"at":null,"quiet_ok":null}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"seq":"x","seq":3,"because":"Why."}}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"flow","places":[{"label":"Alpha","refs":7,"refs":["%s"]},{"label":"Beta","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","places":[{"label":"Stage","refs":["%s"],"show":{"last":"x","last":true}}]}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","pieces":{"of":7,"of":"%s"},"places":[{"label":"Stage","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"Seq":2,"seq":3,"because":"Why."}}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"flow","places":[{"label":"Alpha","refs":["%s"]},{"label":"Beta","refs":["%s"]}]},"focus":7}`,
	`{"v":3,"now":"Waiting","because":"one. two. three"}`,
	`{"v":3,"now":"ſix ſeconds aſix 5 K"}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","why":"Stages.","places":[{"label":"Took 12 ſs","refs":["%s"]},{"label":"Kelvin 3 KK","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting aſix steps","because":"x ſix y, and ſeven","matters":"ſecond round"}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","why":"Stages.","places":[{"label":"a ſix","refs":["%s"]},{"label":"aſucceeded b","refs":["%s"]}]}}`,
	`{"v":3,"now":"Waiting","agent":{"ref":"%s","pin":{"seq":5,"seq":null,"because":"Why."}}}`,
	`{"v":3,"now":"Waiting","focus":{"shape":"scene","places":[{"label":"Stage","refs":["%s"],"ſhow":{"last":true}}],"pieceſ":{"of":"%s"}}}`,
}

// deep is a report with a value nested past std.json's default depth.
func deep(n int) string {
	return `{"v":3,"now":"Deep","focus":` + strings.Repeat("[", n) + strings.Repeat("]", n) + `}`
}

func sentence(r *rand.Rand, refs []string, n int) string {
	var b []string
	for i := 0; i < n; i++ {
		if r.Intn(5) == 0 && len(refs) > 0 {
			b = append(b, "{"+Tokens[r.Intn(len(Tokens))]+":"+refs[r.Intn(len(refs))]+"}")
			continue
		}
		b = append(b, words[r.Intn(len(words))])
	}
	return strings.Join(b, " ")
}

// value is a JSON value of a field, mostly a string, at times another
// kind, so the checks of each kind run.
func value(r *rand.Rand, s string) any {
	switch r.Intn(20) {
	case 0:
		return nil
	case 1:
		return 7
	case 2:
		return []any{s}
	case 3:
		return map[string]any{"x": s}
	case 4:
		return true
	}
	return s
}

func refOrJunk(r *rand.Rand, refs []string) any {
	if len(refs) == 0 || r.Intn(6) == 0 {
		return value(r, []string{"nowhere", "", "x@1", "a/b"}[r.Intn(4)])
	}
	return value(r, refs[r.Intn(len(refs))])
}

// randomReport is a report of version 3 for the run snap reads, of every
// shape, valid in part.
func randomReport(r *rand.Rand, snap *progress.Snapshot, refs []string) string {
	if r.Intn(6) == 0 {
		if r.Intn(8) == 0 {
			return deep([]int{100, 200, 3000}[r.Intn(3)])
		}
		h := hostile[r.Intn(len(hostile))]
		var args []any
		for i := 0; i < strings.Count(h, "%s"); i++ {
			ref := "q1"
			if len(refs) > 0 {
				ref = refs[r.Intn(len(refs))]
			}
			args = append(args, strings.ReplaceAll(strings.ReplaceAll(ref, `"`, ""), `\`, ""))
		}
		return fmt.Sprintf(h, args...)
	}
	m := map[string]any{"v": 3}
	switch r.Intn(30) {
	case 0:
		m["v"] = 2
	case 1:
		m["v"] = "3"
	case 2:
		return "[]"
	case 3:
		return `{"v": 3, "now": "x"} trailing`
	case 4:
		return `{"v": 3, "now": "Waiting"} }`
	}
	if r.Intn(8) > 0 {
		m["now"] = value(r, sentence(r, refs, 1+r.Intn(8)))
	}
	if r.Intn(2) == 0 {
		m["matters"] = value(r, sentence(r, refs, 1+r.Intn(30)))
	}
	if r.Intn(3) == 0 {
		m["because"] = value(r, sentence(r, refs, 1+r.Intn(12)))
	}
	if r.Intn(6) == 0 {
		m[[]string{"title", "why", "scene", "marks", "lens", "Now", "body"}[r.Intn(7)]] = "x"
	}
	if r.Intn(3) > 0 {
		m["focus"] = randomFocus(r, refs)
	}
	if r.Intn(2) == 0 {
		a := map[string]any{}
		if r.Intn(4) > 0 {
			a["ref"] = refOrJunk(r, refs)
		}
		for _, k := range []string{"as", "doing", "next"} {
			if r.Intn(2) == 0 {
				a[k] = value(r, sentence(r, refs, 1+r.Intn(5)))
			}
		}
		if r.Intn(3) == 0 {
			a["quiet_ok"] = value(r, []string{"5m", "4m30s", "30m", "20s", "1h", "x", "15m", "1m", "0", "1.5m", "+3m", "-3m"}[r.Intn(12)])
		}
		if r.Intn(3) == 0 {
			var parts []any
			for i := 0; i < r.Intn(10); i++ {
				parts = append(parts, value(r, sentence(r, nil, 1+r.Intn(3))))
			}
			a["plan"] = parts
		}
		if r.Intn(3) == 0 {
			a["at"] = []any{0, 1, 2, -1, 1.5, "1", nil}[r.Intn(7)]
		}
		if r.Intn(3) == 0 {
			p := map[string]any{"seq": []any{1, 2, 3, 5, 8, 13, -1, "x", 2.5}[r.Intn(9)]}
			if r.Intn(2) == 0 {
				p["because"] = value(r, sentence(r, nil, 3))
			}
			if r.Intn(3) == 0 {
				p["ref"] = refOrJunk(r, refs)
			}
			a["pin"] = p
		}
		m["agent"] = a
	}
	if r.Intn(3) == 0 {
		var notes []any
		for i := 0; i < 1+r.Intn(3); i++ {
			n := map[string]any{}
			ref := refOrJunk(r, refs)
			switch r.Intn(4) {
			case 0:
				if len(snap.Run.Requests) > 0 {
					ref = RefRequest + snap.Run.Requests[r.Intn(len(snap.Run.Requests))].ID
				}
			case 1:
				if s, ok := ref.(string); ok {
					ref = RefStall + s
				}
			case 2:
				if s, ok := ref.(string); ok {
					ref = RefFault + s
				}
			}
			n["ref"] = ref
			if r.Intn(3) > 0 {
				n["crux"] = value(r, sentence(r, refs, 3))
			}
			if r.Intn(2) == 0 {
				lean := "left"
				if len(snap.Run.Requests) > 0 {
					q := snap.Run.Requests[r.Intn(len(snap.Run.Requests))]
					var opts []string
					for _, op := range q.Options {
						opts = append(opts, op.ID)
					}
					opts = append(opts, q.Choices...)
					if len(opts) > 0 {
						lean = opts[r.Intn(len(opts))]
					}
				}
				n["lean"] = value(r, lean)
				n["sure"] = value(r, []string{"low", "some", "high", "very"}[r.Intn(4)])
				if r.Intn(2) == 0 {
					n["why"] = value(r, sentence(r, nil, 3))
				}
			}
			notes = append(notes, n)
		}
		m["attention"] = notes
	}
	if r.Intn(4) == 0 {
		m["more"] = []any{"items:" + fmt.Sprint(refOrJunk(r, refs)), "fact:" + fmt.Sprint(refOrJunk(r, refs)), "scene:", "flow:x"}[:1+r.Intn(3)]
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func place(r *rand.Rand, refs []string, scene bool) map[string]any {
	p := map[string]any{}
	if r.Intn(8) > 0 {
		p["label"] = value(r, sentence(r, nil, 1+r.Intn(4)))
	}
	var rs []any
	for i := 0; i < r.Intn(4); i++ {
		rs = append(rs, refOrJunk(r, refs))
	}
	p["refs"] = rs
	if scene {
		if r.Intn(2) == 0 {
			p["icon"] = value(r, []string{"agent", "shell", "nope", "looprail", ""}[r.Intn(5)])
		}
		if r.Intn(2) == 0 {
			s := map[string]any{}
			switch r.Intn(5) {
			case 0:
				s["last"] = true
			case 1:
				s["round"] = true
			case 2:
				s["value"] = value(r, []string{"state:seen", "output:x", "output:" + fmt.Sprint(refOrJunk(r, refs)) + "/o", "input:parts", "nowhere"}[r.Intn(5)])
				s["label"] = value(r, sentence(r, nil, 2))
			case 3:
				s["last"], s["round"] = true, true
			default:
				s["last"] = "yes"
			}
			p["show"] = s
		}
	}
	return p
}

func randomFocus(r *rand.Rand, refs []string) any {
	shape := []string{"fact", "flow", "items", "loop", "fork", "scene", "none", "map", "scene", "scene"}[r.Intn(10)]
	f := map[string]any{"shape": value(r, shape)}
	if r.Intn(4) > 0 {
		f["why"] = value(r, sentence(r, nil, 1+r.Intn(6)))
	}
	if r.Intn(10) == 0 {
		return []any{f}
	}
	for _, k := range []string{"ref", "work", "judge", "of"} {
		if r.Intn(2) == 0 {
			f[k] = refOrJunk(r, refs)
		}
	}
	if r.Intn(2) == 0 {
		f["value"] = value(r, []string{"{clock:" + fmt.Sprint(refOrJunk(r, refs)) + "}", "about {clock:x}", "7"}[r.Intn(3)])
	}
	for _, k := range []string{"label", "noun", "pass", "fail"} {
		if r.Intn(2) == 0 {
			f[k] = value(r, sentence(r, nil, 1+r.Intn(4)))
		}
	}
	if r.Intn(2) == 0 {
		var ps []any
		for i := 0; i < r.Intn(9); i++ {
			ps = append(ps, place(r, refs, shape == "scene"))
		}
		f["places"] = ps
	}
	if r.Intn(3) == 0 {
		var ps []any
		for i := 0; i < r.Intn(6); i++ {
			ps = append(ps, place(r, refs, false))
		}
		f["each"] = ps
	}
	if shape == "scene" {
		if r.Intn(2) == 0 {
			f["frame"] = refOrJunk(r, refs)
		}
		for _, k := range []string{"pieces", "lanes"} {
			if r.Intn(2) == 0 {
				g := map[string]any{"of": refOrJunk(r, refs)}
				if r.Intn(2) == 0 {
					g["noun"] = value(r, sentence(r, nil, 1))
				}
				if r.Intn(2) == 0 {
					g["label"] = value(r, []string{"$.name", "$[0]", "$.a.b", "name", "$.x y"}[r.Intn(5)])
				}
				f[k] = g
			}
		}
	}
	return f
}

// randomSigns are an agent step's records up to now.
func randomSigns(r *rand.Rand, now time.Time) []Sign {
	var out []Sign
	at := now.Add(-time.Duration(r.Intn(900)) * time.Second)
	for i := 0; i < r.Intn(12); i++ {
		at = at.Add(time.Duration(r.Intn(120)) * time.Second)
		kind := []string{SignThought, SignMessage, SignCall, SignResult, SignFile, SignThought}[r.Intn(6)]
		block := strconv.Itoa(1 + r.Intn(5))
		s := Sign{Seq: uint64(i + 1), At: at, Kind: kind, Block: block}
		switch kind {
		case SignThought, SignMessage:
			s.Text = []string{"Reading the parser.", "{\"a\":1}", "and then", "I will split it.", "`go test` passes", "“Quoted”", "Été vient"}[r.Intn(7)]
		case SignCall:
			s.Tool = []string{"Bash", "Edit", "Read"}[r.Intn(3)]
		case SignFile:
			s.Path, s.Edited = []string{"a.go", "b.go", ""}[r.Intn(3)], r.Intn(3) > 0
		}
		out = append(out, s)
	}
	return out
}

// activities dumps Activity's answers for made up logs, of two loops.
func activities(o *out, r *rand.Rand, n int) {
	for i := 0; i < n; i++ {
		now := genBase.Add(time.Hour)
		signs := randomSigns(r, now)
		loops := make([]int, len(signs))
		for j := range loops {
			loops[j] = 1
			if j > len(signs)/2 && i%3 == 0 {
				loops[j] = 2
			}
		}
		if i%5 == 0 {
			for j := range signs {
				signs[j].At = time.Time{}
			}
		}
		a := &Activity{}
		var steps []any
		var keys []string
		for j, s := range signs {
			a.Add(loops[j], s)
			steps = append(steps, activityJSON(a, now))
			keys = append(keys, fmt.Sprint("activity", s.Kind, s.At.IsZero(), loops[j], len(a.Quotes), a.Calls > 0, len(a.Open), len(a.Files) > 0, len(a.Edits) > 0, a.Notes > 0, a.Before > 0,
				a.OpenCall() != nil, a.Since(now.Add(-10*time.Minute))))
		}
		if o.novel(keys...) {
			o.put(obj{{"kind", "activity"}, {"signs", signsJSON(signs)}, {"loops", loops}, {"steps", orEmpty(steps)}})
		}
	}
}

func activityJSON(a *Activity, now time.Time) any {
	var quotes []any
	for _, q := range a.Quotes {
		quotes = append(quotes, obj{{"seqs", append([]uint64(nil), q.Seqs...)}, {"at", ns(q.At)}, {"kind", q.Kind}, {"text", q.Text}})
	}
	var open []any
	for _, c := range a.Open {
		open = append(open, obj{{"block", c.Block}, {"tool", c.Tool}, {"at", ns(c.At)}})
	}
	var edits, signs []any
	for _, t := range a.Edits {
		edits = append(edits, ns(t))
	}
	for _, t := range a.Signs {
		signs = append(signs, ns(t))
	}
	started := now.Add(-20 * time.Minute)
	newest := -1
	if q := a.Newest(); q != nil {
		newest = int(q.Seq())
	}
	finds := []bool{}
	for seq := uint64(0); seq < 8; seq++ {
		finds = append(finds, a.Find(seq) != nil)
	}
	return obj{{"loop", a.Loop}, {"quotes", orEmpty(quotes)}, {"calls", a.Calls}, {"open", orEmpty(open)}, {"files", strs(append([]string(nil), a.Files...))},
		{"edits", orEmpty(edits)}, {"signs", orEmpty(signs)}, {"last", ns(a.Last)}, {"before", int64(a.Before)}, {"notes", a.Notes},
		{"quiet", int64(a.Quiet(now, started))}, {"quiet_zero", int64(a.Quiet(now, time.Time{}))}, {"silent", int64(a.Silent(now, started))},
		{"amber", int64(a.Amber(started))}, {"amber_zero", int64(a.Amber(time.Time{}))}, {"newest", newest}, {"since", a.Since(now.Add(-10 * time.Minute))},
		{"open_call", a.OpenCall() != nil}, {"finds", finds}}
}

// pure dumps the functions that read no run.
func pure(o *out, r *rand.Rand) {
	texts := []string{"", "One. Two three four.", "one two three four", "short", "A sentence. Another one! A third? Yes.", "no end here at all, really none",
		"été été été été.", "x.y.z", "end.", "Trailing, words; cut: here - now", "  spaced  out  ", "line\nbreak. here", "...", "a.b c"}
	for i := 0; i < 60; i++ {
		texts = append(texts, sentence(r, nil, 1+r.Intn(20)))
	}
	for _, s := range texts {
		var cuts []string
		for _, most := range []int{1, 2, 5, 12, 20, 40} {
			cuts = append(cuts, Cut(s, most))
		}
		o.put(obj{{"kind", "pure"}, {"fn", "text"}, {"in", s}, {"cut", cuts}, {"quotable", Quotable(s)}, {"one_token", OneToken(s)}})
	}
	refs := []string{"", "a", "a/b", "a[1]/b", "a[1]/b@2", "a@2/b", "a[x]", "a[1][2]", "a@0", "a@01", "a[007]", "a/b/c[3]@4", ":", "a:b", "a//b", "/a", "a/",
		"a\nb", "é[0]", "a[99999999999999999999]", "a@99999999999999999999", "[1]", "@1", "a[]", "a@", "a[1]@", "\U0001F600@2", "a b[1]", "a]1[", "a[1]x"}
	for _, a := range refs {
		var within []bool
		for _, b := range refs {
			within = append(within, Within(a, b))
		}
		step, out, ok := StepOutput(a)
		o.put(obj{{"kind", "pure"}, {"fn", "ref"}, {"in", a}, {"design_key", DesignKey(a)}, {"within", within}, {"step", step}, {"output", out}, {"ok", ok}})
	}
	durations := []time.Duration{-time.Second, 0, 499 * time.Millisecond, 500 * time.Millisecond, 59*time.Second + 499*time.Millisecond, 59*time.Second + 500*time.Millisecond,
		60 * time.Second, 7*time.Minute + 5*time.Second, 9*time.Minute + 59*time.Second, 10 * time.Minute, 12*time.Minute + 29*time.Second, 12*time.Minute + 30*time.Second,
		59*time.Minute + 30*time.Second, time.Hour, time.Hour + 5*time.Minute, 100 * time.Hour, 1<<63 - 1, -1 << 63}
	for i := 0; i < 40; i++ {
		durations = append(durations, time.Duration(r.Int63n(int64(5*time.Hour))))
	}
	var ws []any
	for _, d := range durations {
		ws = append(ws, obj{{"d", int64(d)}, {"words", Words(d)}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "words"}, {"cases", ws}})
	states := []string{progress.Pending, progress.Running, progress.Asking, progress.Failed, progress.Sent, progress.Stopped, progress.Passed, progress.Skipped,
		progress.Again, progress.Open, progress.Waiting, "", "x"}
	var ss []any
	for _, s := range states {
		ss = append(ss, obj{{"st", s}, {"live", Live(s)}, {"done", Done(s)}, {"rank", ItemRank(s)}})
	}
	var joints []any
	for i := 0; i < 60; i++ {
		var list []string
		for j := 0; j < r.Intn(4); j++ {
			list = append(list, states[r.Intn(len(states))])
		}
		joints = append(joints, obj{{"in", strs(list)}, {"joint", Joint(list)}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "states"}, {"cases", ss}, {"joints", joints}})
	var plive, gates []any
	for _, st := range states {
		plive = append(plive, obj{{"st", st}, {"live", progress.Live(st)}})
	}
	yes, no := true, false
	for _, k := range kinds {
		for _, acc := range []*bool{nil, &yes, &no} {
			var a any
			if acc != nil {
				a = *acc
			}
			gates = append(gates, obj{{"kind", k}, {"accepted", a}, {"gate", progress.Gate(k, &model.Step{Accepted: acc})}})
		}
	}
	var recs []any
	for i := 0; i < 12; i++ {
		var spans []progress.Span
		var sj, opens []any
		for j := 0; j < r.Intn(5); j++ {
			sp := progress.Span{ID: "q" + strconv.Itoa(r.Intn(3)), Step: []string{"a", "b", ""}[r.Intn(3)], From: genBase.Add(time.Duration(r.Intn(100)) * time.Second), Wait: r.Intn(2) == 0}
			var to any
			if r.Intn(2) == 0 {
				sp.To = sp.From.Add(time.Minute)
				to = sp.To.UnixNano()
			}
			spans = append(spans, sp)
			sj = append(sj, obj{{"id", sp.ID}, {"step", sp.Step}, {"from", sp.From.UnixNano()}, {"to", to}, {"wait", sp.Wait}})
		}
		w := progress.Recorded(spans, nil, time.Time{})
		for _, id := range []string{"q0", "q1", "q2"} {
			for _, step := range []string{"a", "b", ""} {
				opens = append(opens, obj{{"id", id}, {"step", step}, {"since", ns(w.OpenSince(id, step))}})
			}
		}
		recs = append(recs, obj{{"spans", orEmpty(sj)}, {"opens", opens}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "surface"}, {"live", plive}, {"gate", gates}, {"recorded", recs}})
	var qs []any
	for _, q := range []string{"", "5m", "4m30s", "1h", "1.5h", "0", "-0", "+0", "1", "ms", ".5s", "5.s", "1e3s", "3µs", "3μs", "2us", "100ns", "9223372036854775807ns",
		"9223372036854775808ns", "-9223372036854775808ns", "2562047h", "2562048h", "1.0000000000000000000001s", "0.333333333333333333333h", "1h2m3s4ms5us6ns", "5 m",
		"-5m", "+5m", "1.m", ".", "-", "1x", "1h-1m"} {
		a := &Agent{QuietOK: q}
		qs = append(qs, obj{{"in", q}, {"quiet_for", int64(a.QuietFor())}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "quiet_for"}, {"cases", qs}})
	var signs []any
	for _, c := range []struct{ source, kind, text, data string }{
		{"agent", "thought", "x", ""}, {"runner", "thought", "x", ""}, {"agent", "call", "Bash ls -la", `{"name":"Edit"}`}, {"agent", "call", "Bash ls", ""},
		{"agent", "call", "Bash", `{"name":5}`}, {"agent", "call", "Read file", `{"Name":"N"}`}, {"agent", "call", "", `[1]`}, {"agent", "file", "  a.go ", `{"edited":true}`},
		{"agent", "file", "b.go", `{"edited":"yes","x":1}`}, {"agent", "file", "c.go", `null`}, {"agent", "result", "ok", ""}, {"agent", "message", "m", ""},
		{"agent", "other", "x", ""}, {"agent", "call", "two  spaces", `{"name":""}`}, {"agent", "file", "d.go", `{"EDITED":true}`}, {"agent", "call", "Grep x", `{"name":"Glob","name":5}`},
		{"agent", "call", "Grep x", `{"name":5,"name":"Glob"}`}, {"agent", "file", "e.go", `{"edited":true,"edited":"no"}`},
	} {
		var data json.RawMessage
		if c.data != "" {
			data = json.RawMessage(c.data)
		}
		s, ok := SignOf(7, genBase, c.source, c.kind, "b", c.text, data)
		signs = append(signs, obj{{"source", c.source}, {"kind", c.kind}, {"text", c.text}, {"data", c.data}, {"ok", ok}, {"tool", s.Tool},
			{"path", s.Path}, {"edited", s.Edited}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "sign_of"}, {"cases", signs}})
	var parses []any
	for _, raw := range []string{`{"v":3,"now":"x"}`, `{"v":1,"title":"T","why":"W"}`, `{"v":2,"title":"T","scene":{"frame":"f","places":[{"label":"L","refs":["a"]}]}}`,
		`{"v":2,"marks":[{"ref":"request:q","tag":"do","why":"w"},{"ref":"request:q","tag":"do","why":"again"}]}`, `{"v":9}`, `[]`, `null`, `{"v":"3"}`,
		`{"v":3,"now":5}`, `{"v":3,"posted":"2026-01-01T00:00:00Z","drawn":null}`, `{"v":3,"posted":"yesterday"}`, `{"V":3,"NOW":"case"}`,
		`{"v":3,"focus":{"shape":"scene","places":[{"label":"a","refs":null}]}}`, `{"v":3,"agent":{"ref":"a","plan":["x","y"],"at":1,"pin":{"ref":"a","seq":3}}}`,
		`{"v":3,"notes":2,"earlier":[{"now":"n","at":"2026-01-01T00:00:00Z"}],"shelf":[{"shape":"fact","ref":"x"}]}`, `{"v":3,"agent":{"pin":{"seq":-1}}}`,
		`{"v":2,"scene":null}`, `{"v":1,"scene":{"frame":"f"}}`, `{"v":3,"more":["a"],"attention":[{"ref":"x","crux":"c"}]}`, `{"v":3} x`,
		// Go's decoder fills what an earlier member of a name left, and
		// checks it; folds ſ and the Kelvin sign; takes T and Z in upper
		// case only.
		`{"v":3,"focus":{"shape":"fact","why":"w"},"focus":{"ref":"x"}}`, `{"v":3,"focus":{"places":[{"label":"a","icon":"x"}]},"focus":{"places":[{"label":"b"}]}}`,
		`{"v":3,"focus":7,"focus":{"shape":"fact"}}`, `{"v":3,"agent":{"pin":{"seq":5}},"agent":{"pin":{"seq":null,"because":"b"}}}`, `{"v":3,"now":"a","now":null}`,
		`{"v":3,"more":["a","b"],"more":[null]}`, `{"v":3,"more":["a"],"more":null}`, `{"v":3,"ſaid":"s","notes":1,"noteſ":null,"worK":"x","foc\u212aus":{}}`,
		`{"v":3,"focus":{"ſhape":"scene","pla\u212aes":1}}`, `{"v":2,"marKſ":[{"ref":"request:q","tag":"do","why":"w"}]}`, `{"v":2,"marks":[{"tag":"do","tag":7}]}`,
		`{"v":3,"posted":"2026-01-01T00:00:00z"}`, `{"v":3,"posted":"2026-01-01t00:00:00Z"}`, `{"v":3,"posted":"0001-01-01T00:00:00Z","earlier":[{"now":"n","at":"0001-01-01T00:00:00Z"}]}`,
		`{"v":2,"v":null,"title":"T"}`, `{"V":3,"v":null}`} {
		rep, err := Parse([]byte(raw))
		b, _ := json.Marshal(rep)
		parses = append(parses, obj{{"raw", raw}, {"ok", err == nil}, {"report", string(b)}})
	}
	o.put(obj{{"kind", "pure"}, {"fn", "parse"}, {"cases", parses}})
}

// fixedDesigns are the designs of the package's own tests.
func fixedDesigns() []string {
	var out []string
	for _, d := range []*events.Design{
		{Event: "design", Looprail: "demo", Description: "Does the work.", State: []events.DesignState{{Name: "seen", Description: "What it saw."}}, Steps: []events.DesignStep{
			{Step: "prepare", Kind: "shell", Description: "Gets ready."},
			{Step: "work", Kind: "looprail", ForEach: "{{ inputs.parts }}", Needs: []string{"prepare"}, Runs: &events.DesignRuns{Looprail: "one-part", Description: "Works on a part."}},
			{Step: "work/do", Kind: "agent", Description: "Does it."},
			{Step: "work/verify", Kind: "shell", Needs: []string{"work/do"}},
			{Step: "gate", Kind: "shell-gate", Needs: []string{"work"}, OnFail: "prepare"},
		}},
		{Event: "design", Looprail: "handbook", Steps: []events.DesignStep{
			{Step: "plan", Kind: "agent"},
			{Step: "edition", Kind: "looprail", Needs: []string{"plan"}, Runs: &events.DesignRuns{Looprail: "edition"}},
			{Step: "edition/collect", Kind: "shell"},
			{Step: "edition/langs", Kind: "looprail", ForEach: "{{ inputs.langs }}", Needs: []string{"edition/collect"}, Runs: &events.DesignRuns{Looprail: "one-language"}},
			{Step: "edition/langs/parts", Kind: "looprail", ForEach: "{{ inputs.parts }}", Runs: &events.DesignRuns{Looprail: "one-part"}},
			{Step: "edition/langs/parts/write", Kind: "agent", Description: "Writes the part."},
			{Step: "edition/langs/parts/check", Kind: "agent-gate", Needs: []string{"edition/langs/parts/write"}, OnFail: "edition/langs/parts/write"},
			{Step: "edition/langs/parts/set", Kind: "shell", Needs: []string{"edition/langs/parts/check"}},
			{Step: "edition/langs/bind", Kind: "shell", Needs: []string{"edition/langs/parts"}},
			{Step: "publish", Kind: "shell", Needs: []string{"edition"}},
		}},
		{Event: "design", Looprail: "essay", Steps: []events.DesignStep{
			{Step: "outline", Kind: "agent"},
			{Step: "write", Kind: "agent", Needs: []string{"outline"}},
			{Step: "critic", Kind: "agent-gate", Needs: []string{"write"}, OnFail: "write", MaxLoops: 3},
			{Step: "publish", Kind: "shell", Needs: []string{"critic"}},
		}},
	} {
		b, _ := json.Marshal(d)
		out = append(out, string(b))
	}
	return out
}

var kinds = []string{"shell", "agent", "shell-gate", "agent-gate", "decision-model", "human", "api", "mcp", "wait", "script", "script-gate"}

// names are step names, short, long, and of other scripts.
var names = []string{"build", "test", "fetch", "write", "check", "set", "plan", "do", "verify", "review", "ship", "sélection", "步骤",
	"a-very-long-step-name-that-goes-on-and-on-past-any-label-limit", "x_y", "Build"}

// randomDesign is a design of up to three levels of looprail steps, some
// per item, with gates that send the run back.
func randomDesign(r *rand.Rand) string {
	d := events.Design{Event: "design", Looprail: "made-up", Description: "Made up.", Steps: []events.DesignStep{}}
	if r.Intn(2) == 0 {
		d.State = []events.DesignState{{Name: "seen"}, {Name: "count"}}
	}
	var add func(prefix string, depth int)
	add = func(prefix string, depth int) {
		n := 1 + r.Intn(4)
		var made []string
		for i := 0; i < n; i++ {
			name := names[r.Intn(len(names))]
			if strings.Contains(strings.Join(made, ","), name) {
				name += strconv.Itoa(i)
			}
			made = append(made, name)
			st := events.DesignStep{Step: prefix + name, Kind: kinds[r.Intn(len(kinds))]}
			if r.Intn(3) == 0 {
				st.Description = []string{"Builds it.", "Does it.", name, "Checks the " + name + "."}[r.Intn(4)]
			}
			if depth < 3 && r.Intn(3) == 0 {
				st.Kind = "looprail"
				st.Runs = &events.DesignRuns{Looprail: "inner-" + name, Description: "Runs " + name + "."}
			}
			if r.Intn(3) == 0 {
				st.ForEach = "{{ inputs." + []string{"parts", "langs", "missing"}[r.Intn(3)] + " }}"
			}
			if i > 0 && strings.HasSuffix(st.Kind, "gate") && r.Intn(2) == 0 {
				st.OnFail = prefix + made[r.Intn(i)]
				if r.Intn(2) == 0 {
					st.MaxLoops = 1 + r.Intn(4)
				}
			}
			if i > 0 {
				st.Needs = []string{prefix + made[i-1]}
			}
			d.Steps = append(d.Steps, st)
			if st.Kind == "looprail" {
				add(prefix+name+"/", depth+1)
			}
		}
	}
	add("", 0)
	b, _ := json.Marshal(d)
	return string(b)
}

// randomRun is the events of a run of the design text d: its steps start,
// run, ask, wait, pass, fail and loop, in the design's order, with items.
func randomRun(r *rand.Rand, d string) []string {
	var des events.Design
	_ = json.Unmarshal([]byte(d), &des)
	lines := []string{d}
	put := func(v any) {
		b, _ := json.Marshal(v)
		lines = append(lines, string(b))
	}
	inputs := map[string]any{}
	if r.Intn(4) > 0 {
		inputs["parts"] = []any{"a", "b", "c"}[:1+r.Intn(3)]
	}
	if r.Intn(4) > 0 {
		inputs["langs"] = []any{map[string]any{"code": "en"}, map[string]any{"code": "fr"}}
	}
	if r.Intn(5) == 0 {
		inputs["parts"] = "a,b"
	}
	put(map[string]any{"event": "run", "state": "running", "operator": true, "inputs": map[string]any{"": inputs}})
	clock := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)
	tick := func() string {
		clock = clock.Add(time.Duration(1+r.Intn(90)) * time.Second)
		return clock.Format(time.RFC3339)
	}
	kids := map[string][]events.DesignStep{}
	for _, st := range des.Steps {
		parent := ""
		if i := strings.LastIndex(st.Step, "/"); i >= 0 {
			parent = st.Step[:i]
		}
		kids[parent] = append(kids[parent], st)
	}
	qn := 0
	var walk func(parent, prefix, loop string)
	walk = func(parent, prefix, loop string) {
		for _, st := range kids[parent] {
			if r.Intn(6) == 0 {
				return
			}
			name := st.Step[strings.LastIndex(st.Step, "/")+1:]
			key := name
			lp := name
			if prefix != "" {
				key = prefix + "/" + name
				lp = loop + "/" + name
			}
			ev := map[string]any{"event": "step", "step": key, "status": "running", "loops": 1, "started_at": tick()}
			if prefix != "" {
				ev["loop_path"] = lp
			}
			put(ev)
			items := 0
			if st.ForEach != "" {
				items = r.Intn(4)
			}
			for i := 0; i < items; i++ {
				iv := map[string]any{"event": "step", "step": key, "status": "running", "loops": 1, "started_at": tick(), "item": i}
				if prefix != "" {
					iv["loop_path"] = lp
				}
				if r.Intn(3) == 0 {
					iv["title"] = []string{"First part", "été", "x"}[r.Intn(3)]
				}
				put(iv)
				if st.Kind == "looprail" {
					walk(st.Step, key+"["+strconv.Itoa(i)+"]", lp+"@1["+strconv.Itoa(i)+"]")
				}
				if r.Intn(3) > 0 {
					iv2 := map[string]any{"event": "step", "step": key, "status": []string{"passed", "failed", "skipped", "passed"}[r.Intn(4)], "loops": 1, "item": i,
						"started_at": clock.Format(time.RFC3339), "finished_at": tick()}
					if prefix != "" {
						iv2["loop_path"] = lp
					}
					put(iv2)
				}
			}
			if st.Kind == "looprail" && st.ForEach == "" {
				walk(st.Step, key, lp+"@1")
			}
			switch r.Intn(7) {
			case 0:
				qn++
				q := map[string]any{"event": "question", "id": "q" + strconv.Itoa(qn), "step": key, "ask": "Which way?", "choices": []string{"left", "right"}}
				if r.Intn(2) == 0 {
					q["options"] = []map[string]any{{"id": "yes"}, {"id": "no"}}
				}
				if items > 0 && r.Intn(2) == 0 {
					q["item"] = r.Intn(items)
				}
				if r.Intn(4) == 0 {
					q["failure"] = map[string]any{"error": "it broke"}
				}
				put(q)
				return
			case 1:
				qn++
				put(map[string]any{"event": "question", "id": "w" + strconv.Itoa(qn), "step": key, "ask": "", "waiting_on": "wait", "until": "file", "since": clock.Format(time.RFC3339)})
				return
			case 2:
				return
			}
			fin := map[string]any{"event": "step", "step": key, "loops": 1, "started_at": clock.Format(time.RFC3339), "finished_at": tick()}
			if prefix != "" {
				fin["loop_path"] = lp
			}
			switch {
			case strings.HasSuffix(st.Kind, "gate") && st.OnFail != "" && r.Intn(2) == 0:
				fin["status"], fin["outcome"], fin["accepted"] = "failed", "rejected", false
				put(fin)
				loops := 2 + r.Intn(2)
				back := map[string]any{"event": "step", "step": key, "status": "running", "loops": loops, "started_at": tick()}
				if prefix != "" {
					back["loop_path"] = lp
				}
				put(back)
				return
			case r.Intn(6) == 0:
				fin["status"], fin["error"] = "failed", "exit 1"
				put(fin)
				return
			default:
				fin["status"] = "passed"
				if r.Intn(5) == 0 {
					fin["tools"] = r.Intn(9)
				}
				put(fin)
			}
		}
	}
	walk("", "", "")
	if r.Intn(4) == 0 {
		put(map[string]any{"event": "done", "exit": r.Intn(2), "end": "passed"})
	}
	return lines
}
