package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/jq"
	"github.com/SkyG-Org/Looprail/looprail/internal/scripting"
)

// jqError is a filter that does not compile or a run that fails. Text is
// the error's Error(), which every caller of package jq shows.
type jqError struct {
	// Kind is compile for a *jq.Error, count for a *jq.CountError,
	// cancelled or deadline for a run its context ended, and error for
	// any other.
	Kind string `json:"kind"`
	Text text   `json:"text"`
	// Line, Column and Message are those of a *jq.Error.
	Line    int  `json:"line"`
	Column  int  `json:"column"`
	Message text `json:"message"`
	// N is the count of a *jq.CountError.
	N int `json:"n"`
}

func jqErrorOf(err error) *jqError {
	out := &jqError{Kind: "error", Text: text(err.Error()), Message: text{}}
	var ce *jq.Error
	var count *jq.CountError
	switch {
	case errors.As(err, &ce):
		out.Kind, out.Line, out.Column, out.Message = "compile", ce.Line, ce.Col, text(ce.Msg)
	case errors.As(err, &count):
		out.Kind, out.N = "count", count.N
	case errors.Is(err, context.Canceled):
		out.Kind = "cancelled"
	case errors.Is(err, context.DeadlineExceeded):
		out.Kind = "deadline"
	}
	return out
}

type jqCompiled struct {
	Error *jqError `json:"error,omitempty"`
}

type jqRan struct {
	Value *text    `json:"value,omitempty"`
	Error *jqError `json:"error,omitempty"`
}

// jqCompile is jq.Compile.
func jqCompile(filter []byte) jqCompiled {
	if _, err := jq.Compile(string(filter)); err != nil {
		return jqCompiled{Error: jqErrorOf(err)}
	}
	return jqCompiled{}
}

// jqRun is jq.Compile, then Filter.Run on input. A filter that does not
// compile gives the error of kind compile.
func jqRun(ctx context.Context, filter, input []byte) jqRan {
	f, err := jq.Compile(string(filter))
	if err != nil {
		return jqRan{Error: jqErrorOf(err)}
	}
	out, err := f.Run(ctx, input)
	if err != nil {
		return jqRan{Error: jqErrorOf(err)}
	}
	value := text(out)
	return jqRan{Value: &value}
}

// position is a scripting.Position.
type position struct {
	File text `json:"file"`
	Line int  `json:"line"`
	Col  int  `json:"col"`
}

func positionOf(p scripting.Position) position {
	return position{File: text(p.File), Line: p.Line, Col: p.Col}
}

type frame struct {
	Func text     `json:"func"`
	Pos  position `json:"pos"`
}

type diagnostic struct {
	Pos  position `json:"pos"`
	Code string   `json:"code"`
	Msg  text     `json:"msg"`
}

// starError is a *scripting.Error, each field as Go holds it, beside the
// texts of Error() and Backtrace(). An error that is no *scripting.Error,
// which scripting never gives, has only Text.
type starError struct {
	Kind        string       `json:"kind"`
	Script      text         `json:"script"`
	Msg         text         `json:"msg"`
	Pos         position     `json:"pos"`
	Frames      []frame      `json:"frames"`
	Diagnostics []diagnostic `json:"diagnostics"`
	Limit       string       `json:"limit"`
	Path        text         `json:"path"`
	// Cause is the text of Err, the error the Error wraps, or null.
	Cause *text `json:"cause"`
	// CauseIs is canceled or deadline when Err is, or holds,
	// context.Canceled or context.DeadlineExceeded, and "" otherwise.
	CauseIs   string `json:"cause_is"`
	Text      text   `json:"text"`
	Backtrace text   `json:"backtrace"`
}

func starErrorOf(err error) *starError {
	out := &starError{Text: text(err.Error()), Backtrace: text(err.Error()), Frames: []frame{}, Diagnostics: []diagnostic{}, Script: text{}, Msg: text{}, Path: text{}}
	out.Pos.File = text{}
	var se *scripting.Error
	if !errors.As(err, &se) {
		return out
	}
	out.Kind = se.Kind.String()
	out.Script, out.Msg, out.Pos = text(se.Script), text(se.Msg), positionOf(se.Pos)
	for _, f := range se.Frames {
		out.Frames = append(out.Frames, frame{Func: text(f.Func), Pos: positionOf(f.Pos)})
	}
	for _, d := range se.Diagnostics {
		out.Diagnostics = append(out.Diagnostics, diagnostic{Pos: positionOf(d.Pos), Code: d.Code, Msg: text(d.Msg)})
	}
	out.Limit, out.Path = se.Limit, text(se.Path)
	if se.Err != nil {
		cause := text(se.Err.Error())
		out.Cause = &cause
	}
	switch {
	case errors.Is(se.Err, context.Canceled):
		out.CauseIs = "canceled"
	case errors.Is(se.Err, context.DeadlineExceeded):
		out.CauseIs = "deadline"
	}
	out.Backtrace = text(se.Backtrace())
	return out
}

type starChecked struct {
	Error *starError `json:"error,omitempty"`
}

// starlarkValidate is scripting.Validate.
func starlarkValidate(name, source []byte) starChecked {
	if err := scripting.Validate(string(name), source); err != nil {
		return starChecked{Error: starErrorOf(err)}
	}
	return starChecked{}
}

// starlarkCompile is scripting.Compile.
func starlarkCompile(name, source []byte) starChecked {
	if _, err := scripting.Compile(string(name), source); err != nil {
		return starChecked{Error: starErrorOf(err)}
	}
	return starChecked{}
}

// starRan is a run that passed: Value is Result.JSON(), Typed is the
// JSON of Result.Value with its Go types, as a text so the response nests
// no deeper than JSON-RPC readers take, Prints and Steps are Result's.
type starRan struct {
	Value  text   `json:"value"`
	Typed  text   `json:"typed"`
	Prints []text `json:"prints"`
	Steps  u64    `json:"steps"`
}

// starFailed is a run that failed: Stage is compile when Compile failed and
// run when the run did.
type starFailed struct {
	Error *starError `json:"error"`
	Stage string     `json:"stage"`
}

// options are the scripting options a request's limits and prints ask for.
func options(l *limits, onPrint func(string)) []scripting.Option {
	var opts []scripting.Option
	if l != nil {
		if l.TimeoutNs != nil {
			opts = append(opts, scripting.WithTimeout(time.Duration(*l.TimeoutNs)))
		}
		if l.MaxSteps != nil {
			opts = append(opts, scripting.WithMaxSteps(uint64(*l.MaxSteps)))
		}
		if l.MaxOutputBytes != nil {
			opts = append(opts, scripting.WithMaxOutputBytes(int(*l.MaxOutputBytes)))
		}
		if l.MaxPrintBytes != nil {
			opts = append(opts, scripting.WithMaxPrintBytes(int(*l.MaxPrintBytes)))
		}
	}
	if onPrint != nil {
		opts = append(opts, scripting.WithPrints(onPrint))
	}
	return opts
}

// starlarkRun is scripting.Compile, then Script.RunJSON on input: a
// starRan or a starFailed.
func starlarkRun(ctx context.Context, name, source, input []byte, opts []scripting.Option) (any, error) {
	script, err := scripting.Compile(string(name), source)
	if err != nil {
		return starFailed{Error: starErrorOf(err), Stage: "compile"}, nil
	}
	res, err := script.RunJSON(ctx, json.RawMessage(input), opts...)
	if err != nil {
		return starFailed{Error: starErrorOf(err), Stage: "run"}, nil
	}
	enc, err := res.JSON()
	if err != nil {
		return nil, err
	}
	var b bytes.Buffer
	if err := typed(&b, res.Value); err != nil {
		return nil, err
	}
	prints := make([]text, len(res.Prints))
	for i, p := range res.Prints {
		prints[i] = text(p)
	}
	return starRan{Value: text(enc), Typed: text(b.Bytes()), Prints: prints, Steps: u64(res.Steps)}, nil
}
