package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/jq"
	"github.com/SkyG-Org/Looprail/looprail/internal/scripting"
)

// server serves the requests of one client. Each request but a cancel runs
// in a goroutine of its own, so a long run never holds up another request
// or the reading of a cancel.
type server struct {
	ctx    context.Context
	cancel context.CancelFunc

	wmu  sync.Mutex
	out  *bufio.Writer
	werr error

	cmu     sync.Mutex
	running map[uint64]context.CancelFunc

	wg sync.WaitGroup
}

// serve writes the hello, then serves each line of in until in ends or a
// write to out fails. It then cancels every request still running, waits
// for each to answer, and returns the write's error, if one failed.
func serve(in io.Reader, out io.Writer) error {
	ctx, cancel := context.WithCancel(context.Background())
	s := &server{ctx: ctx, cancel: cancel, out: bufio.NewWriter(out), running: map[uint64]context.CancelFunc{}}
	defer cancel()
	s.write(notification{JSONRPC: "2.0", Method: "hello", Params: helloBody{
		Protocol:        protocolVersion,
		Build:           buildID(),
		JQRefused:       jq.Refused,
		StarlarkSurface: scripting.Surface(),
		Limits: helloLimits{
			TimeoutNs:      i64(scripting.DefaultTimeout),
			MaxSteps:       u64(scripting.DefaultMaxSteps),
			MaxOutputBytes: scripting.DefaultMaxOutputBytes,
			MaxPrintBytes:  scripting.DefaultMaxPrintBytes,
			MaxSourceBytes: scripting.MaxSourceBytes,
			MaxDepth:       scripting.MaxDepth,
		},
	}})
	r := bufio.NewReader(in)
	for ctx.Err() == nil {
		line, err := r.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			s.handle(line)
		}
		if err != nil {
			break
		}
	}
	cancel()
	s.wg.Wait()
	s.wmu.Lock()
	defer s.wmu.Unlock()
	return s.werr
}

// write sends one line. A write that fails ends the server: the client is
// gone.
func (s *server) write(v any) {
	line, err := json.Marshal(v)
	if err != nil {
		line, _ = json.Marshal(response{JSONRPC: "2.0", Error: &rpcError{Code: rpcCodes[failInternal], Message: err.Error(), Data: errorData{Code: failInternal}}})
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if s.werr != nil {
		return
	}
	s.out.Write(line)
	s.out.WriteByte('\n')
	if err := s.out.Flush(); err != nil {
		s.werr = err
		s.cancel()
	}
}

func (s *server) fail(id *uint64, code, format string, a ...any) {
	s.write(response{JSONRPC: "2.0", ID: id, Error: &rpcError{Code: rpcCodes[code], Message: fmt.Sprintf(format, a...), Data: errorData{Code: code}}})
}

// handle reads one message. A cancel takes effect before the next line is
// read; every request starts in its own goroutine, once its id is
// registered, so a cancel on a later line always finds it.
func (s *server) handle(line []byte) {
	var env envelope
	if err := json.Unmarshal(line, &env); err != nil {
		code := failParse
		if json.Valid(line) {
			code = failBadRequest
		}
		s.fail(nil, code, "the line is no JSON-RPC message: %v", err)
		return
	}
	var reqID *uint64
	if len(env.ID) > 0 {
		// A null id decodes into a uint64 as 0 with no error, so it is
		// refused by name: a request's id is a whole number.
		var n uint64
		if err := json.Unmarshal(env.ID, &n); err != nil || n > 1<<53 || string(bytes.TrimSpace(env.ID)) == "null" {
			s.fail(nil, failBadRequest, "an id is a whole number from 0 to 2^53, not %s", env.ID)
			return
		}
		reqID = &n
	}
	if env.JSONRPC != "2.0" || env.Method == "" {
		s.fail(reqID, failBadRequest, `a message has "jsonrpc": "2.0" and a method`)
		return
	}
	var req request
	if len(env.Params) > 0 {
		dec := json.NewDecoder(bytes.NewReader(env.Params))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&req); err != nil {
			s.fail(reqID, failBadParams, "the params of %s do not read: %v", env.Method, err)
			return
		}
	}
	if env.Method == "cancel" {
		if reqID != nil {
			s.fail(reqID, failBadRequest, "cancel is a notification, with no id")
			return
		}
		if req.Target == nil {
			return
		}
		s.cmu.Lock()
		if cancel := s.running[*req.Target]; cancel != nil {
			cancel()
		}
		s.cmu.Unlock()
		return
	}
	if reqID == nil {
		s.fail(nil, failBadRequest, "%s is a request, with an id", env.Method)
		return
	}
	run, problem := s.operation(env.Method, &req)
	if problem != "" {
		code := failBadParams
		if run == nil {
			code, problem = failUnknownOp, fmt.Sprintf("no method is called %q", env.Method)
		}
		s.fail(reqID, code, "%s", problem)
		return
	}
	id := *reqID
	ctx, cancel := context.WithCancel(s.ctx)
	if req.DeadlineNs != nil {
		ctx, cancel = withDeadline(ctx, cancel, time.Duration(*req.DeadlineNs))
	}
	s.cmu.Lock()
	if s.running[id] != nil {
		s.cmu.Unlock()
		cancel()
		s.fail(reqID, failDuplicateID, "request %d is still running", id)
		return
	}
	s.running[id] = cancel
	s.cmu.Unlock()
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		result, err := s.served(ctx, id, run)
		s.cmu.Lock()
		delete(s.running, id)
		s.cmu.Unlock()
		cancel()
		if err != nil {
			s.fail(&id, err.code, "%s", err.message)
			return
		}
		s.write(response{JSONRPC: "2.0", ID: &id, Result: result})
	}()
}

// withDeadline is ctx with a deadline d from now, which cancel ends too.
func withDeadline(ctx context.Context, cancel context.CancelFunc, d time.Duration) (context.Context, context.CancelFunc) {
	timed, stop := context.WithTimeout(ctx, d)
	return timed, func() { stop(); cancel() }
}

type served struct {
	code, message string
}

// served runs one operation, and turns a panic into a failure.
func (s *server) served(ctx context.Context, id uint64, run func(context.Context, uint64) (any, error)) (result any, failed *served) {
	defer func() {
		if r := recover(); r != nil {
			result, failed = nil, &served{code: failPanic, message: fmt.Sprint(r)}
		}
	}()
	result, err := run(ctx, id)
	if err != nil {
		return nil, &served{code: failInternal, message: err.Error()}
	}
	return result, nil
}

// operation is what serves method with req, or why it cannot be served:
// no function for a method that does not exist.
func (s *server) operation(method string, req *request) (func(context.Context, uint64) (any, error), string) {
	need := func(name string, v *text) string {
		if v == nil {
			return method + " needs " + name
		}
		return ""
	}
	first := func(problems ...string) string {
		for _, p := range problems {
			if p != "" {
				return p
			}
		}
		return ""
	}
	switch method {
	case "ping":
		return func(context.Context, uint64) (any, error) { return struct{}{}, nil }, ""
	case "jq.compile":
		return func(context.Context, uint64) (any, error) { return jqCompile(*req.Filter), nil }, need("filter", req.Filter)
	case "jq.run":
		return func(ctx context.Context, _ uint64) (any, error) {
			return jqRun(ctx, *req.Filter, *req.Input), nil
		}, first(need("filter", req.Filter), need("input", req.Input))
	case "starlark.validate":
		return func(context.Context, uint64) (any, error) {
			return starlarkValidate(*req.Name, *req.Source), nil
		}, first(need("name", req.Name), need("source", req.Source))
	case "starlark.compile":
		return func(context.Context, uint64) (any, error) {
			return starlarkCompile(*req.Name, *req.Source), nil
		}, first(need("name", req.Name), need("source", req.Source))
	case "starlark.run":
		return func(ctx context.Context, id uint64) (any, error) {
			var onPrint func(string)
			if req.Prints {
				onPrint = func(line string) {
					s.write(notification{JSONRPC: "2.0", Method: "print", Params: printed{ID: id, Line: text(line)}})
				}
			}
			return starlarkRun(ctx, *req.Name, *req.Source, *req.Input, options(req.Limits, onPrint))
		}, first(need("name", req.Name), need("source", req.Source), need("input", req.Input))
	}
	return nil, "no such method"
}
