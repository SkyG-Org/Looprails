package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"slices"
	"strconv"
	"unicode/utf8"
)

// protocolVersion is the version of the protocol the worker speaks, which
// its first line names. A change a client of an older version would
// misread raises it.
const protocolVersion = 1

// text is bytes on the wire: a JSON string when they are UTF-8, and
// {"b64": "<standard base64>"} when they are not, so no byte is lost.
type text []byte

func (t text) MarshalJSON() ([]byte, error) {
	if utf8.Valid(t) {
		return json.Marshal(string(t))
	}
	return json.Marshal(struct {
		B64 string `json:"b64"`
	}{base64.StdEncoding.EncodeToString(t)})
}

func (t *text) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err == nil {
		*t = text(s)
		return nil
	}
	var o struct {
		B64 *string `json:"b64"`
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&o); err != nil || o.B64 == nil {
		return errors.New(`a text is a string or {"b64": "<base64>"}`)
	}
	raw, err := base64.StdEncoding.DecodeString(*o.B64)
	if err != nil {
		return errors.New("a text's b64 is not standard base64: " + err.Error())
	}
	*t = raw
	return nil
}

// i64 is a signed 64-bit integer on the wire, as a decimal string, so a
// client whose numbers are doubles loses no digit. A JSON number is read too.
type i64 int64

func (n i64) MarshalJSON() ([]byte, error) {
	return json.Marshal(strconv.FormatInt(int64(n), 10))
}

func (n *i64) UnmarshalJSON(b []byte) error {
	s, err := digits(b)
	if err != nil {
		return err
	}
	v, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return errors.New("not a signed 64-bit integer: " + s)
	}
	*n = i64(v)
	return nil
}

// u64 is an unsigned 64-bit integer on the wire, as i64 is.
type u64 uint64

func (n u64) MarshalJSON() ([]byte, error) {
	return json.Marshal(strconv.FormatUint(uint64(n), 10))
}

func (n *u64) UnmarshalJSON(b []byte) error {
	s, err := digits(b)
	if err != nil {
		return err
	}
	v, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		return errors.New("not an unsigned 64-bit integer: " + s)
	}
	*n = u64(v)
	return nil
}

// digits is the text of a JSON string or number.
func digits(b []byte) (string, error) {
	var s string
	if err := json.Unmarshal(b, &s); err == nil {
		return s, nil
	}
	var n json.Number
	if err := json.Unmarshal(b, &n); err != nil {
		return "", errors.New("an integer is a decimal string or a JSON number")
	}
	return n.String(), nil
}

// typed writes v, a value of scripting.Result.Value, with the Go type of
// each part kept: null, true and false, a string as a text, a list as an
// array, and an object of one member for the rest, {"int": "<decimal>"} for
// an int64 or a *big.Int, {"float": "<shortest decimal>"} for a float64, and
// {"map": [[<key text>, <value>], ...]} for a map, its keys sorted. The value
// nests at most scripting.MaxDepth levels, so writing it recurses.
func typed(b *bytes.Buffer, v any) error {
	switch v := v.(type) {
	case nil:
		b.WriteString("null")
	case bool:
		b.WriteString(strconv.FormatBool(v))
	case string:
		return writeJSON(b, text(v))
	case int64:
		b.WriteString(`{"int":"` + strconv.FormatInt(v, 10) + `"}`)
	case *big.Int:
		b.WriteString(`{"int":"` + v.String() + `"}`)
	case float64:
		b.WriteString(`{"float":"` + strconv.FormatFloat(v, 'g', -1, 64) + `"}`)
	case []any:
		b.WriteByte('[')
		for i, e := range v {
			if i > 0 {
				b.WriteByte(',')
			}
			if err := typed(b, e); err != nil {
				return err
			}
		}
		b.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		b.WriteString(`{"map":[`)
		for i, k := range keys {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteByte('[')
			if err := writeJSON(b, text(k)); err != nil {
				return err
			}
			b.WriteByte(',')
			if err := typed(b, v[k]); err != nil {
				return err
			}
			b.WriteByte(']')
		}
		b.WriteString("]}")
	default:
		return errors.New("a result holds a value of no JSON kind")
	}
	return nil
}

func writeJSON(b *bytes.Buffer, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	b.Write(raw)
	return nil
}

// envelope is one JSON-RPC 2.0 message from the client: a request, with
// an id, or a notification, with none. ID is kept raw, so an id of null
// is told from one left out.
type envelope struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

// request is the params of a request or of the cancel notification.
// Which fields apply depends on the method, and a field no method knows
// fails the request.
type request struct {
	// Target is the id of the request a cancel cancels.
	Target *uint64 `json:"id"`
	// Filter is a jq filter's text.
	Filter *text `json:"filter"`
	// Input is the JSON document a filter or script runs on.
	Input *text `json:"input"`
	// Name and Source are a Starlark script's name and text.
	Name   *text `json:"name"`
	Source *text `json:"source"`
	// DeadlineNs ends the run's context that many nanoseconds after the
	// worker reads the request, as a caller's context.WithTimeout does.
	DeadlineNs *i64 `json:"deadline_ns"`
	// Limits changes a Starlark run's limits: each one set is passed to
	// its scripting.With option, and one left out keeps its default.
	Limits *limits `json:"limits"`
	// Prints streams each line a Starlark run prints, as WithPrints does.
	Prints bool `json:"prints"`
}

type limits struct {
	TimeoutNs      *i64 `json:"timeout_ns"`
	MaxSteps       *u64 `json:"max_steps"`
	MaxOutputBytes *i64 `json:"max_output_bytes"`
	MaxPrintBytes  *i64 `json:"max_print_bytes"`
}

// response is the JSON-RPC 2.0 response to a request: its result, or an
// error the worker could not serve it with.
type response struct {
	JSONRPC string    `json:"jsonrpc"`
	ID      *uint64   `json:"id"`
	Result  any       `json:"result,omitempty"`
	Error   *rpcError `json:"error,omitempty"`
}

// notification is a JSON-RPC 2.0 notification of the worker: the hello,
// or a line a run printed.
type notification struct {
	JSONRPC string `json:"jsonrpc"`
	Method  string `json:"method"`
	Params  any    `json:"params"`
}

// printed is the params of a print notification.
type printed struct {
	ID   uint64 `json:"id"`
	Line text   `json:"line"`
}

// rpcError is a request the worker could not serve: one it could not read,
// or one whose handling panicked. A filter or script that fails is a
// result, not an error. Data.Code says why in a word.
type rpcError struct {
	Code    int       `json:"code"`
	Message string    `json:"message"`
	Data    errorData `json:"data"`
}

type errorData struct {
	Code string `json:"code"`
}

// The words of an rpcError's data, each with its JSON-RPC code.
const (
	failParse       = "parse-error"
	failBadRequest  = "bad-request"
	failBadParams   = "bad-params"
	failUnknownOp   = "unknown-method"
	failDuplicateID = "duplicate-id"
	failPanic       = "panic"
	failInternal    = "internal"
)

var rpcCodes = map[string]int{
	failParse:       -32700,
	failBadRequest:  -32600,
	failDuplicateID: -32600,
	failUnknownOp:   -32601,
	failBadParams:   -32602,
	failPanic:       -32603,
	failInternal:    -32603,
}

// helloBody is the params of the hello, the worker's first line.
type helloBody struct {
	Protocol int `json:"protocol"`
	// Build names the build of the worker, so a client can tell a stale
	// copy from the one its own build carries: see buildID.
	Build string `json:"build"`
	// JQRefused is jq.Refused.
	JQRefused []string `json:"jq_refused"`
	// StarlarkSurface is scripting.Surface().
	StarlarkSurface []string    `json:"starlark_surface"`
	Limits          helloLimits `json:"limits"`
}

// helloLimits are scripting's defaults and bounds.
type helloLimits struct {
	TimeoutNs      i64 `json:"timeout_ns"`
	MaxSteps       u64 `json:"max_steps"`
	MaxOutputBytes i64 `json:"max_output_bytes"`
	MaxPrintBytes  i64 `json:"max_print_bytes"`
	MaxSourceBytes i64 `json:"max_source_bytes"`
	MaxDepth       i64 `json:"max_depth"`
}
