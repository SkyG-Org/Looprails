package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/jq"
	"github.com/SkyG-Org/Looprail/looprail/internal/scripting"
)

// peer is a client of a worker that serves in this process, over pipes.
type peer struct {
	t     *testing.T
	in    *io.PipeWriter
	wmu   sync.Mutex
	mu    sync.Mutex
	lines map[string]chan map[string]json.RawMessage
	hello json.RawMessage
	done  chan error
}

func start(t *testing.T) *peer {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	p := &peer{t: t, in: inW, lines: map[string]chan map[string]json.RawMessage{}, done: make(chan error, 1)}
	go func() {
		err := serve(inR, outW)
		outW.Close()
		p.done <- err
	}()
	r := bufio.NewReader(outR)
	first, err := r.ReadBytes('\n')
	if err != nil {
		t.Fatalf("no hello: %v", err)
	}
	p.hello = first
	go func() {
		for {
			line, err := r.ReadBytes('\n')
			if len(line) > 0 {
				var m map[string]json.RawMessage
				if err := json.Unmarshal(line, &m); err != nil {
					panic(fmt.Sprintf("the worker wrote %q: %v", line, err))
				}
				id := string(m["id"])
				if m["method"] != nil {
					var params struct {
						ID json.RawMessage `json:"id"`
					}
					json.Unmarshal(m["params"], &params)
					id = string(params.ID)
				}
				p.box(id) <- m
			}
			if err != nil {
				return
			}
		}
	}()
	t.Cleanup(func() {
		inW.Close()
		select {
		case <-p.done:
		case <-time.After(10 * time.Second):
			t.Error("the worker did not end with its input")
		}
	})
	return p
}

func (p *peer) box(id string) chan map[string]json.RawMessage {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.lines[id] == nil {
		p.lines[id] = make(chan map[string]json.RawMessage, 1024)
	}
	return p.lines[id]
}

func (p *peer) send(line string) {
	p.wmu.Lock()
	defer p.wmu.Unlock()
	if _, err := io.WriteString(p.in, line+"\n"); err != nil {
		p.t.Fatal(err)
	}
}

// sendJSON sends req as a JSON-RPC message: its op is the method, its id
// the id, and the rest the params, target as cancel's id.
func (p *peer) sendJSON(req map[string]any) {
	params := map[string]any{}
	msg := map[string]any{"jsonrpc": "2.0"}
	for k, v := range req {
		switch k {
		case "op":
			msg["method"] = v
		case "id":
			msg["id"] = v
		case "target":
			params["id"] = v
		default:
			params[k] = v
		}
	}
	msg["params"] = params
	raw, err := json.Marshal(msg)
	if err != nil {
		p.t.Fatal(err)
	}
	p.send(string(raw))
}

// answer is the last line for id, a result or a failure, and the print
// events that came before it.
func (p *peer) answer(id uint64) (map[string]json.RawMessage, []string) {
	var prints []string
	box := p.box(strconv.FormatUint(id, 10))
	for {
		select {
		case m := <-box:
			if string(m["method"]) == `"print"` {
				var params printed
				if err := json.Unmarshal(m["params"], &params); err != nil {
					p.t.Fatal(err)
				}
				prints = append(prints, string(params.Line))
				continue
			}
			return m, prints
		case <-time.After(30 * time.Second):
			p.t.Fatalf("no answer to %d", id)
		}
	}
}

var nextID struct {
	sync.Mutex
	n uint64
}

func newID() uint64 {
	nextID.Lock()
	defer nextID.Unlock()
	nextID.n++
	return nextID.n
}

// call sends req with a fresh id and decodes its result into out. It fails
// the test on a failure.
func (p *peer) call(req map[string]any, out any) []string {
	p.t.Helper()
	id := newID()
	req["id"] = id
	p.sendJSON(req)
	m, prints := p.answer(id)
	if m["error"] != nil {
		p.t.Fatalf("%v failed: %s", req["op"], m["error"])
	}
	if err := json.Unmarshal(m["result"], out); err != nil {
		p.t.Fatalf("%v: %s: %v", req["op"], m["result"], err)
	}
	return prints
}

func TestHelloNamesTheProtocolAndThePackagesDefaults(t *testing.T) {
	p := start(t)
	var h struct {
		JSONRPC string    `json:"jsonrpc"`
		Method  string    `json:"method"`
		Hello   helloBody `json:"params"`
	}
	if err := json.Unmarshal(p.hello, &h); err != nil || h.JSONRPC != "2.0" || h.Method != "hello" {
		t.Fatalf("hello %s: %v", p.hello, err)
	}
	if h.Hello.Build == "" || h.Hello.Build != buildID() {
		t.Errorf("build = %q, want %q", h.Hello.Build, buildID())
	}
	build = "stamped"
	t.Cleanup(func() { build = "" })
	if buildID() != "stamped" {
		t.Errorf("a stamped build names itself %q", buildID())
	}
	h.Hello.Build = ""
	want := helloBody{Protocol: 1, JQRefused: jq.Refused, StarlarkSurface: scripting.Surface(), Limits: helloLimits{
		TimeoutNs: i64(2 * time.Second), MaxSteps: 10_000_000, MaxOutputBytes: 1 << 20, MaxPrintBytes: 64 << 10, MaxSourceBytes: 256 << 10, MaxDepth: 64,
	}}
	if !reflect.DeepEqual(h.Hello, want) {
		t.Errorf("hello = %+v, want %+v", h.Hello, want)
	}
}

// The cases of jq's TestCompile: the worker gives the error the package
// gives, its text, line, column and message.
func TestJQCompileGivesThePackagesErrors(t *testing.T) {
	p := start(t)
	for _, filter := range []string{
		"{ titles: [.issues[] | select(.state == \"open\" | .title] }",
		".a |\n  .b |\n  (",
		`import "x" as x; .`,
		`include "x"; .`,
		"env.HOME",
		"$ENV.HOME",
		"{$ENV}",
		"input",
		"[inputs]",
		"now",
		`"at \(now)"`,
		"0 | localtime",
		`0 | strflocaltime("%H")`,
		"input_filename",
		"def now: 1; now",
		"def f(now): now; f(2)",
		`"2026-01-02T03:04:05Z" | fromdate`,
		`"2020-06-01" | strptime("%Y-%m-%d") | mktime`,
		`"2020-06-01 12:00 JST" | strptime("%Y-%m-%d %H:%M %Z") | todate`,
		`"Mon Jun  1 12:00:00 JST 2020" | strptime("%+")`,
		`"2020 %Z" | strptime("%Y %%Z")`,
		`def strptime(f): 1; strptime("%Z")`,
		`_looprail_builtin_strptime("%Z")`,
		"ä | (",
	} {
		var got jqCompiled
		p.call(map[string]any{"op": "jq.compile", "filter": filter}, &got)
		_, err := jq.Compile(filter)
		if err == nil {
			if got.Error != nil {
				t.Errorf("%q: the worker gave %+v, the package compiles it", filter, got.Error)
			}
			continue
		}
		var e *jq.Error
		if !errors.As(err, &e) {
			t.Fatalf("%q: %T", filter, err)
		}
		want := &jqError{Kind: "compile", Text: text(err.Error()), Line: e.Line, Column: e.Col, Message: text(e.Msg)}
		if !reflect.DeepEqual(got.Error, want) {
			t.Errorf("%q: the worker gave %+v, want %+v", filter, got.Error, want)
		}
	}
}

// The cases of jq's TestRun: the worker gives the value or the error text
// the package gives.
func TestJQRunGivesThePackagesResults(t *testing.T) {
	p := start(t)
	issues := `{"issues": [{"title": "a", "state": "open"}, {"title": "b", "state": "closed"}], "big": 12345678901234567890}`
	for _, c := range []struct{ text, kind string }{
		{`{ titles: [.issues[] | select(.state == "open") | .title] }`, ""},
		{".big", ""},
		{"[(.issues | length), .big + 1]", ""},
		{`"2026-01-02T03:04:05Z" | fromdate`, ""},
		{"1, halt", ""},
		{".issues[]", "count"},
		{"empty", "count"},
		{`error("no")`, "error"},
		{"(def now: 1; now) as $x | now", "error"},
		{`"2020-06-01" | strptime("%Y-%m-%d") | mktime`, ""},
		{`"%Z" as $z | "2020 JST" | strptime("%Y " + $z)`, "error"},
		{`"%Y" as $y | "2020" | strptime($y) | mktime`, ""},
		{`{"a": 1.5, "b": 1e400, "c": [null, true]}`, ""},
		{"halt_error", "error"},
		{"now", "compile"},
	} {
		var got jqRan
		p.call(map[string]any{"op": "jq.run", "filter": c.text, "input": issues}, &got)
		f, err := jq.Compile(c.text)
		var out []byte
		if err == nil {
			out, err = f.Run(context.Background(), []byte(issues))
		}
		if c.kind == "" {
			if err != nil || got.Error != nil || got.Value == nil || string(*got.Value) != string(out) {
				t.Errorf("%q: the worker gave %+v, the package %s, %v", c.text, got, out, err)
			}
			continue
		}
		if err == nil || got.Error == nil || got.Value != nil || string(got.Error.Text) != err.Error() || got.Error.Kind != c.kind {
			t.Errorf("%q: the worker gave %+v, the package %v; want kind %s", c.text, got.Error, err, c.kind)
			continue
		}
		var count *jq.CountError
		if errors.As(err, &count) && got.Error.N != count.N {
			t.Errorf("%q: n = %d, want %d", c.text, got.Error.N, count.N)
		}
	}
	var bad jqRan
	p.call(map[string]any{"op": "jq.run", "filter": ".", "input": `{"a":`}, &bad)
	if bad.Error == nil || !strings.HasPrefix(string(bad.Error.Text), "input: ") {
		t.Errorf("a bad input gave %+v", bad)
	}
}

// As jq's TestRunStopsWithItsContext, with the request's deadline.
func TestJQRunStopsAtItsDeadline(t *testing.T) {
	p := start(t)
	var got jqRan
	p.call(map[string]any{"op": "jq.run", "filter": "[range(1e12)] | length", "input": "null", "deadline_ns": strconv.Itoa(int(50 * time.Millisecond))}, &got)
	if got.Error == nil || got.Error.Kind != "deadline" || string(got.Error.Text) != context.DeadlineExceeded.Error() {
		t.Errorf("got %+v, want the deadline", got.Error)
	}
}

// A cancel ends a run as its context's cancel does.
func TestJQRunStopsWhenCancelled(t *testing.T) {
	p := start(t)
	id := newID()
	p.sendJSON(map[string]any{"id": id, "op": "jq.run", "filter": "[range(1e12)] | length", "input": "null"})
	// The worker registers a request before it reads the next line, so
	// the cancel finds it, whether or not the run has begun.
	p.sendJSON(map[string]any{"op": "cancel", "target": id})
	m, _ := p.answer(id)
	var got jqRan
	if err := json.Unmarshal(m["result"], &got); err != nil {
		t.Fatal(err)
	}
	if got.Error == nil || got.Error.Kind != "cancelled" || string(got.Error.Text) != context.Canceled.Error() {
		t.Errorf("got %s, want it cancelled", m["result"])
	}
}

// As jq's TestStrptimeReadsNoTimeZone: the worker's time zone changes no
// date strptime reads.
func TestJQStrptimeReadsNoTimeZone(t *testing.T) {
	p := start(t)
	local := time.Local
	t.Cleanup(func() { time.Local = local })
	for _, zone := range []*time.Location{time.UTC, time.FixedZone("JST", 9*60*60)} {
		time.Local = zone
		var got jqRan
		p.call(map[string]any{"op": "jq.run", "filter": `"2020-06-01 12:00" | strptime("%Y-%m-%d %H:%M") | todate`, "input": "null"}, &got)
		if got.Value == nil || string(*got.Value) != `"2020-06-01T12:00:00Z"` {
			t.Errorf("in %s: %+v; want 2020-06-01T12:00:00Z", zone, got)
		}
	}
}

// As jq's TestAFilterCompilesOnceAndRunsSideBySide: runs side by side each
// keep their own input.
func TestJQRunsSideBySide(t *testing.T) {
	p := start(t)
	ids := map[uint64]int{}
	for i := range 8 {
		id := newID()
		ids[id] = i
		p.sendJSON(map[string]any{"id": id, "op": "jq.run", "filter": ".n * 2 | . + 1", "input": `{"n":` + strconv.Itoa(i) + `}`})
	}
	for id, i := range ids {
		m, _ := p.answer(id)
		var got jqRan
		if err := json.Unmarshal(m["result"], &got); err != nil || got.Value == nil || string(*got.Value) != strconv.Itoa(i*2+1) {
			t.Errorf("run of %d gave %s", i, m["result"])
		}
	}
}

// wantStar is a *scripting.Error as the worker writes it, from the error
// itself.
func wantStar(t *testing.T, err error) *starError {
	t.Helper()
	var se *scripting.Error
	if !errors.As(err, &se) {
		t.Fatalf("%v is %T", err, err)
	}
	out := &starError{Kind: se.Kind.String(), Script: text(se.Script), Msg: text(se.Msg), Pos: positionOf(se.Pos), Frames: []frame{}, Diagnostics: []diagnostic{},
		Limit: se.Limit, Path: text(se.Path), Text: text(se.Error()), Backtrace: text(se.Backtrace())}
	for _, f := range se.Frames {
		out.Frames = append(out.Frames, frame{Func: text(f.Func), Pos: positionOf(f.Pos)})
	}
	for _, d := range se.Diagnostics {
		out.Diagnostics = append(out.Diagnostics, diagnostic{Pos: positionOf(d.Pos), Code: d.Code, Msg: text(d.Msg)})
	}
	if se.Err != nil {
		cause := text(se.Err.Error())
		out.Cause = &cause
	}
	if errors.Is(se, context.Canceled) {
		out.CauseIs = "canceled"
	} else if errors.Is(se, context.DeadlineExceeded) {
		out.CauseIs = "deadline"
	}
	return out
}

func (p *peer) validate(name string, src []byte) *starError {
	var got starChecked
	p.call(map[string]any{"op": "starlark.validate", "name": text(name), "source": text(src)}, &got)
	return got.Error
}

// The cases of scripting's validate and surface tests: the worker gives
// the error Validate gives, each diagnostic with its place, code and
// message.
func TestStarlarkValidateGivesThePackagesDiagnostics(t *testing.T) {
	p := start(t)
	paths, err := filepath.Glob("../../internal/scripting/testdata/validate/*.star")
	if err != nil || len(paths) == 0 {
		t.Fatalf("no testdata: %v", err)
	}
	var sources [][2]string
	for _, path := range paths {
		src, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		sources = append(sources, [2]string{path, string(src)}, [2]string{"rules/x.star", string(src)})
	}
	sources = append(sources,
		[2]string{"big.star", strings.Repeat("x", scripting.MaxSourceBytes+1)},
		[2]string{"rules/t.star", "def main(input):\n    return [1,\n"},
		[2]string{"t.star", "def main(input):\n    return \"\xff\"\n"},
		[2]string{"t\xff.star", "def run(input):\n    return input\n"},
	)
	for _, module := range []string{"other.star", "@stdlib//json.star", "time", "os", ""} {
		sources = append(sources, [2]string{"t.star", fmt.Sprintf("load(%q, \"x\")\n\n\ndef main(input):\n    return x\n", module)})
	}
	for _, name := range []string{"open", "file", "time", "json", "struct", "__import__", "env", "len"} {
		sources = append(sources, [2]string{"t.star", "def main(input):\n    return " + name + "\n"})
	}
	for _, c := range sources {
		got := p.validate(c[0], []byte(c[1]))
		err := scripting.Validate(c[0], []byte(c[1]))
		if err == nil {
			if got != nil {
				t.Errorf("%s: the worker gave %+v, the package none", c[0], got)
			}
			continue
		}
		if want := wantStar(t, err); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: the worker gave\n%+v\nwant\n%+v", c[0], got, want)
		}
	}
	var compiled starChecked
	p.call(map[string]any{"op": "starlark.compile", "name": "t.star", "source": "def run(input):\n    return input\n"}, &compiled)
	_, err = scripting.Compile("t.star", []byte("def run(input):\n    return input\n"))
	if !reflect.DeepEqual(compiled.Error, wantStar(t, err)) {
		t.Errorf("compile gave %+v", compiled.Error)
	}
}

// run runs src on input through the worker and directly, and fails the
// test when the two differ. It gives the worker's answer.
func (p *peer) run(src, input string, lim map[string]any, opts ...scripting.Option) (map[string]json.RawMessage, []string) {
	p.t.Helper()
	id := newID()
	req := map[string]any{"id": id, "op": "starlark.run", "name": "rules/t.star", "source": src, "input": input, "prints": true}
	if lim != nil {
		req["limits"] = lim
	}
	p.sendJSON(req)
	m, prints := p.answer(id)
	if m["error"] != nil {
		p.t.Fatalf("failed: %s", m["error"])
	}
	script, err := scripting.Compile("rules/t.star", []byte(src))
	var res *scripting.Result
	stage := "compile"
	if err == nil {
		stage = "run"
		res, err = script.RunJSON(context.Background(), json.RawMessage(input), opts...)
	}
	if err != nil {
		var got starFailed
		if e := json.Unmarshal(m["result"], &got); e != nil {
			p.t.Fatal(e)
		}
		want := starFailed{Error: wantStar(p.t, err), Stage: stage}
		if got.Error != nil && (want.Error.Limit == scripting.LimitTimeout || want.Error.Limit == scripting.LimitSteps) {
			// Two runs of one endless loop stop at other points.
			got.Error.Frames, want.Error.Frames = nil, nil
			got.Error.Pos, want.Error.Pos = position{}, position{}
			got.Error.Backtrace, want.Error.Backtrace, got.Error.Text, want.Error.Text = nil, nil, nil, nil
		}
		if !reflect.DeepEqual(got, want) {
			p.t.Errorf("%q: the worker gave\n%+v\nwant\n%+v", src, got.Error, want.Error)
		}
		return m, prints
	}
	var got starRan
	if e := json.Unmarshal(m["result"], &got); e != nil {
		p.t.Fatalf("%s: %v", m["result"], e)
	}
	enc, _ := res.JSON()
	var b bytes.Buffer
	if e := typed(&b, res.Value); e != nil {
		p.t.Fatal(e)
	}
	wantPrints := make([]text, len(res.Prints))
	for i, l := range res.Prints {
		wantPrints[i] = text(l)
	}
	if string(got.Value) != string(enc) || string(got.Typed) != b.String() || !reflect.DeepEqual(got.Prints, wantPrints) || uint64(got.Steps) != res.Steps {
		p.t.Errorf("%q: the worker gave %s, want %s %s %q %d steps", src, m["result"], enc, b.String(), res.Prints, res.Steps)
	}
	return m, prints
}

// The cases of scripting's run tests: the worker gives the value, prints
// and steps Run gives, or its error, field by field.
func TestStarlarkRunGivesThePackagesResults(t *testing.T) {
	p := start(t)
	main := func(body string) string { return "def main(input):\n" + body }
	m, _ := p.run(main("    fail(\"boom\")\n"), "null", nil)
	var failed starFailed
	if err := json.Unmarshal(m["result"], &failed); err != nil || failed.Error.Kind != "runtime" || failed.Error.Pos.Line != 2 ||
		len(failed.Error.Frames) == 0 || string(failed.Error.Frames[0].Func) != "main" || !strings.Contains(string(failed.Error.Backtrace), "Traceback (most recent call last):") {
		t.Errorf("fail(boom) gave %s", m["result"])
	}
	p.run("def rec(n):\n    return rec(n)\n\n\ndef main(input):\n    return rec(input)\n", "1", nil)
	p.run(main("    input[\"a\"] = 1\n    return input\n"), `{"a": 0}`, nil)
	p.run(main("    return \"x\" * 1000\n"), "null", map[string]any{"max_output_bytes": "32"}, scripting.WithMaxOutputBytes(32))
	p.run(main("    return \"x\" * (1 << 20)\n"), "null", nil)
	p.run(main("    print(\"one\")\n    print(\"two\")\n    return None\n"), "null", nil)
	p.run(main("    print(\"aaaaaa\")\n    print(\"bbbbbb\")\n    return None\n"), "null", map[string]any{"max_print_bytes": "8"}, scripting.WithMaxPrintBytes(8))
	p.run(main("    for i in range(1000):\n        print(\"line\")\n    return None\n"), "null", map[string]any{"max_print_bytes": "8"}, scripting.WithMaxPrintBytes(8))
	p.run(main("    for i in range(100):\n        print(\"x\" * 1024)\n    return None\n"), "null", nil)
	for range 3 {
		p.run("COUNTS = {}\n\n\ndef main(input):\n    COUNTS[\"n\"] = COUNTS.get(\"n\", 0) + 1\n    return COUNTS[\"n\"]\n", "null", nil)
	}
	m, _ = p.run(main("    return input\n"), `{"n": 9007199254740993}`, nil)
	var ran starRan
	if err := json.Unmarshal(m["result"], &ran); err != nil || string(ran.Value) != `{"n":9007199254740993}` {
		t.Errorf("the exact integer came back as %s", m["result"])
	}
	for _, doc := range []string{`{"a":1} {}`, `1 x`, ``, `{"a":`} {
		p.run(main("    return input\n"), doc, nil)
	}
	p.run("def run(input):\n    return input\n", "null", nil)
	p.run(main("    total = 0\n    for i in range(10):\n        total += i\n    return total\n"), "null", nil)
	p.run("def main(input):\n    return len(input)\n", `"abcd"`, nil)
	p.run(main("    return [x for x in input]\n"), `[[[[[[[[[[1]]]]]]]]]]`, nil)
	p.run(main("    return {\"\\u00e9\": 1.0, \"a\": (1, 2), \"b\": 1 << 70, \"c\": -(1 << 63)}\n"), "null", nil)
	p.run(main("    return float(\"nan\")\n"), "null", nil)
	p.run(main("    return {1: 2}\n"), "null", nil)
	p.run(main("    return b\"\\xff\"\n"), "null", nil)
}

// The cases of scripting's limits tests, with the limits as the request
// sets them.
func TestStarlarkLimits(t *testing.T) {
	p := start(t)
	const longLoop = "def main(input):\n    n = 0\n    for i in range(1 << 40):\n        n += i\n    return n\n"
	m, _ := p.run(longLoop, "null", map[string]any{"max_steps": "1000", "timeout_ns": strconv.Itoa(int(time.Minute))}, scripting.WithMaxSteps(1000), scripting.WithTimeout(time.Minute))
	if !strings.Contains(string(m["result"]), `"limit":"steps"`) {
		t.Errorf("steps: %s", m["result"])
	}
	// Which default limit an endless loop reaches first depends on the
	// machine, so this run is not held to one of the package's own.
	var endless starFailed
	p.call(map[string]any{"op": "starlark.run", "name": "t.star", "source": longLoop, "input": "null"}, &endless)
	if e := endless.Error; e == nil || e.Kind != "limit" || (e.Limit != "steps" && e.Limit != "timeout") || !strings.Contains(string(e.Text), e.Limit) {
		t.Errorf("the endless loop gave %+v", endless.Error)
	}
	p.run("def main(input):\n    n = 0\n    for i in range(50000):\n        n += 1\n    return n\n", "null", map[string]any{"max_steps": "0"}, scripting.WithMaxSteps(0))
	m, _ = p.run(longLoop, "null", map[string]any{"timeout_ns": strconv.Itoa(int(50 * time.Millisecond)), "max_steps": "0"},
		scripting.WithTimeout(50*time.Millisecond), scripting.WithMaxSteps(0))
	if !strings.Contains(string(m["result"]), `"limit":"timeout"`) || !strings.Contains(string(m["result"]), `"cause_is":"deadline"`) {
		t.Errorf("timeout: %s", m["result"])
	}
	// As TestCallerDeadlineBeatsTheDefaultTimeout, with deadline_ns.
	var dead starFailed
	p.call(map[string]any{"op": "starlark.run", "name": "t.star", "source": longLoop, "input": "null", "deadline_ns": strconv.Itoa(int(30 * time.Millisecond)),
		"limits": map[string]any{"timeout_ns": strconv.Itoa(int(time.Hour)), "max_steps": "0"}}, &dead)
	if dead.Error == nil || dead.Error.Kind != "limit" || dead.Error.Limit != "timeout" || dead.Error.CauseIs != "deadline" {
		t.Errorf("the caller's deadline gave %+v", dead.Error)
	}
}

// As TestCallerCancel, with a cancel line.
func TestStarlarkRunStopsWhenCancelled(t *testing.T) {
	p := start(t)
	id := newID()
	p.sendJSON(map[string]any{"id": id, "op": "starlark.run", "name": "t.star", "input": "null", "limits": map[string]any{"max_steps": "0", "timeout_ns": "0"},
		"source": "def main(input):\n    n = 0\n    for i in range(1 << 40):\n        n += i\n    return n\n"})
	p.sendJSON(map[string]any{"op": "cancel", "target": id})
	m, _ := p.answer(id)
	var got starFailed
	if err := json.Unmarshal(m["result"], &got); err != nil || got.Error.Kind != "cancelled" || got.Error.CauseIs != "canceled" || got.Stage != "run" {
		t.Errorf("got %s, want it cancelled", m["result"])
	}
}

// As TestConcurrentRunsKeepTheirOwnResult and
// TestConcurrentRunsDoNotShareGlobals, over one worker.
func TestStarlarkRunsSideBySide(t *testing.T) {
	p := start(t)
	type sent struct{ in, want string }
	ids := map[uint64]sent{}
	for g := range 16 {
		for i := range 10 {
			id := newID()
			in := strconv.Itoa(g*1000 + i)
			ids[id] = sent{in, strconv.Itoa((g*1000 + i) * 2)}
			p.sendJSON(map[string]any{"id": id, "op": "starlark.run", "name": "t.star", "source": "def main(input):\n    return input * 2\n", "input": in})
			id = newID()
			ids[id] = sent{"null", "1"}
			p.sendJSON(map[string]any{"id": id, "op": "starlark.run", "name": "t.star", "input": "null",
				"source": "COUNTS = {}\n\n\ndef main(input):\n    COUNTS[\"n\"] = COUNTS.get(\"n\", 0) + 1\n    return COUNTS[\"n\"]\n"})
		}
	}
	for id, s := range ids {
		m, _ := p.answer(id)
		var got starRan
		if err := json.Unmarshal(m["result"], &got); err != nil || string(got.Value) != s.want {
			t.Errorf("input %s gave %s, want %s", s.in, m["result"], s.want)
		}
	}
}

// As TestWithPrintsSeesTheLinesOfAFailedRun: each print comes as an event
// before the answer, also of a run that fails, and none comes unasked.
func TestStarlarkPrintsStreamBeforeTheResult(t *testing.T) {
	p := start(t)
	src := "def main(input):\n    print(\"a\")\n    print(\"b\")\n    return 1 // 0\n"
	m, prints := p.run(src, "null", nil)
	if strings.Join(prints, ",") != "a,b" || !strings.Contains(string(m["result"]), `"kind":"runtime"`) {
		t.Errorf("printed %q, gave %s", prints, m["result"])
	}
	id := newID()
	p.sendJSON(map[string]any{"id": id, "op": "starlark.run", "name": "t.star", "source": src, "input": "null"})
	if _, prints := p.answer(id); len(prints) != 0 {
		t.Errorf("a run that asked for no prints got %q", prints)
	}
}

// typed keeps what Go's types tell apart and JSON does not.
func TestTypedKeepsGoTypes(t *testing.T) {
	huge, _ := new(big.Int).SetString("-1180591620717411303424", 10)
	var b bytes.Buffer
	v := map[string]any{"b": []any{int64(1), 1.0, 1e21, nil, true, "x\xff"}, "a": huge, "": map[string]any{}}
	if err := typed(&b, v); err != nil {
		t.Fatal(err)
	}
	want := `{"map":[["",{"map":[]}],["a",{"int":"-1180591620717411303424"}],["b",[{"int":"1"},{"float":"1"},{"float":"1e+21"},null,true,{"b64":"eP8="}]]]}`
	if b.String() != want {
		t.Errorf("typed = %s, want %s", b.String(), want)
	}
	if err := typed(&b, struct{}{}); err == nil {
		t.Error("a struct was written")
	}
}

// A text that is not UTF-8 crosses as base64 both ways, and an integer
// as a string or a number.
func TestTextsAndIntegersKeepEveryBit(t *testing.T) {
	for _, s := range []string{"", "plain", "é\u2028<>&", "\xff\xfe", "a\x00b"} {
		raw, err := json.Marshal(text(s))
		if err != nil {
			t.Fatal(err)
		}
		var back text
		if err := json.Unmarshal(raw, &back); err != nil || string(back) != s {
			t.Errorf("%q came back as %q via %s: %v", s, back, raw, err)
		}
	}
	var bad text
	for _, raw := range []string{`1`, `{"b64":"!"}`, `{"b64":"AA==","x":1}`, `{}`} {
		if err := json.Unmarshal([]byte(raw), &bad); err == nil {
			t.Errorf("%s read as a text", raw)
		}
	}
	var n u64
	for raw, want := range map[string]uint64{`"18446744073709551615"`: 18446744073709551615, `7`: 7} {
		if err := json.Unmarshal([]byte(raw), &n); err != nil || uint64(n) != want {
			t.Errorf("%s read as %d: %v", raw, n, err)
		}
	}
	var m i64
	for _, raw := range []string{`"-9223372036854775809"`, `1.5`, `"x"`, `true`} {
		if err := json.Unmarshal([]byte(raw), &m); err == nil {
			t.Errorf("%s read as %d", raw, m)
		}
	}
}

// A line the worker cannot serve fails with its JSON-RPC code and its
// word, and the worker reads on.
func TestBadRequestsFail(t *testing.T) {
	p := start(t)
	for _, c := range []struct {
		line, id, word string
		code           int
	}{
		{`{"jsonrpc":"2.0","id":1001,"method":"nope"}`, "1001", failUnknownOp, -32601},
		{`{"jsonrpc":"2.0","id":1002,"method":"jq.run","params":{"filter":"."}}`, "1002", failBadParams, -32602},
		{`{"jsonrpc":"2.0","id":1003,"method":"jq.run","params":{"filter":".","input":"1","extra":1}}`, "1003", failBadParams, -32602},
		{`{"jsonrpc":"2.0","method":"ping"}`, "null", failBadRequest, -32600},
		{`{"jsonrpc":"2.0","id":"x","method":"ping"}`, "null", failBadRequest, -32600},
		{`{"jsonrpc":"2.0","id":null,"method":"ping"}`, "null", failBadRequest, -32600},
		{`[1]`, "null", failBadRequest, -32600},
		{`{"jsonrpc":"1.0","id":1007,"method":"ping"}`, "1007", failBadRequest, -32600},
		{`{"jsonrpc":"2.0","id":1008,"method":"cancel","params":{"id":1}}`, "1008", failBadRequest, -32600},
		{`{"jsonrpc":"2.0","id":1004,"method":"starlark.run","params":{"name":"t","source":"x","input":{"b64":"%"}}}`, "1004", failBadParams, -32602},
		{`{"jsonrpc":"2.0","id":1005,"method":"starlark.run","params":{"name":"t","source":"x","input":"1","limits":{"max_steps":"-1"}}}`, "1005", failBadParams, -32602},
	} {
		p.send(c.line)
		m := <-p.box(c.id)
		var e rpcError
		if err := json.Unmarshal(m["error"], &e); err != nil || e.Data.Code != c.word || e.Code != c.code || e.Message == "" {
			t.Errorf("%s: %s %s, want %s", c.line, m["error"], m["result"], c.word)
		}
	}
	p.send("not json")
	none := <-p.box("null")
	if !strings.Contains(string(none["error"]), failParse) {
		t.Errorf("the line that does not read gave %s", none["error"])
	}
	// A second request under an id that still runs fails; the first runs
	// on.
	long := `{"jsonrpc":"2.0","id":1006,"method":"jq.run","params":{"filter":"[range(1e12)] | length","input":"null"}}`
	p.send(long)
	p.send(long)
	m := <-p.box("1006")
	if !strings.Contains(string(m["error"]), failDuplicateID) {
		t.Errorf("the duplicate gave %s", m["error"])
	}
	p.send(`{"jsonrpc":"2.0","method":"cancel","params":{"id":1006}}`)
	p.send(`{"jsonrpc":"2.0","method":"cancel","params":{"id":99999}}`)
	p.send(`{"jsonrpc":"2.0","method":"cancel"}`)
	if m := <-p.box("1006"); !strings.Contains(string(m["result"]), "cancelled") {
		t.Errorf("the first gave %s", m["result"])
	}
	var pong struct{}
	p.call(map[string]any{"op": "ping"}, &pong)
}

// The end of the input cancels what still runs, which answers, and the
// worker returns.
func TestTheEndOfInputCancelsWhatRuns(t *testing.T) {
	inR, inW := io.Pipe()
	var out bytes.Buffer
	var mu sync.Mutex
	done := make(chan error, 1)
	go func() {
		w := &lockedWriter{mu: &mu, w: &out}
		done <- serve(inR, w)
	}()
	io.WriteString(inW, `{"jsonrpc":"2.0","id":1,"method":"starlark.run","params":{"name":"t","input":"null","limits":{"timeout_ns":"0","max_steps":"0"},"source":"def main(input):\n    n = 0\n    for i in range(1 << 40):\n        n += i\n    return n\n"}}`+"\n")
	// A write to the pipe returns once serve has read the line, and serve
	// starts the request before it reads the end of the input.
	inW.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the worker runs on")
	}
	mu.Lock()
	defer mu.Unlock()
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 || !strings.Contains(lines[1], `"kind":"cancelled"`) {
		t.Errorf("wrote %q", lines)
	}
}

type lockedWriter struct {
	mu *sync.Mutex
	w  io.Writer
}

func (l *lockedWriter) Write(b []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.w.Write(b)
}

// Every op the doc names is one the worker serves, and no other.
func TestTheOpsAreTheDocs(t *testing.T) {
	doc, err := os.ReadFile("../../../docs/contributing/blood-scriptworker.md")
	if err != nil {
		t.Fatal(err)
	}
	var named []string
	for _, line := range strings.Split(string(doc), "\n") {
		if rest, ok := strings.CutPrefix(line, "### `"); ok {
			named = append(named, strings.TrimSuffix(rest, "`"))
		}
	}
	slices.Sort(named)
	want := []string{"cancel", "jq.compile", "jq.run", "ping", "starlark.compile", "starlark.run", "starlark.validate"}
	if !slices.Equal(named, want) {
		t.Errorf("the doc names %v, want %v", named, want)
	}
	s := &server{}
	for _, op := range want {
		if run, problem := s.operation(op, &request{}); op != "cancel" && run == nil {
			t.Errorf("%s: %s", op, problem)
		}
	}
}

// A request whose serving panics fails with the panic's word, and the
// worker serves the next one.
func TestAPanicFailsOnlyItsRequest(t *testing.T) {
	s := &server{}
	result, failed := s.served(context.Background(), 1, func(context.Context, uint64) (any, error) { panic("boom") })
	if result != nil || failed == nil || failed.code != failPanic || failed.message != "boom" {
		t.Errorf("a panic gave %v, %+v", result, failed)
	}
	result, failed = s.served(context.Background(), 2, func(context.Context, uint64) (any, error) { return struct{}{}, nil })
	if failed != nil || result == nil {
		t.Errorf("the next request gave %v, %+v", result, failed)
	}
}
