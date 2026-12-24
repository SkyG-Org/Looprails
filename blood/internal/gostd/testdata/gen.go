// Command gen writes the cases the Blood tests of internal/gostd read: each
// function's inputs, edge cases first and then generated ones, with Go's
// answer for each, one JSON object a line in <dir>/<function>.jsonl. A text
// that may not be UTF-8 is written as hex in "in_hex".
//
// Run from blood/: go run internal/gostd/testdata/gen.go -n 200 internal/gostd/testdata
//
// A larger -n, and another -seed, give a differential of any size.
package main

import (
	"bufio"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"math/rand"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

// Pieces that text inputs are made of: every white space Go's
// unicode.IsSpace finds, characters on either side of it, quotes,
// escapes, characters strconv.IsPrint refuses, and URL delimiters.
var textPieces = []string{
	"", "a", "Z", "0", "\u00e9", "\u65e5\u672c", " ", "  ", "\t", "\n", "\v", "\f", "\r",
	"\u0085", "\u00a0", "\u1680", "\u2000", "\u2005", "\u200a", "\u200b",
	"\u2028", "\u2029", "\u202f", "\u205f", "\u3000", "\ufeff", "\u180e",
	"\"", "\\", "'", "`", "\x00", "\x01", "\x07", "\x08", "\x1b", "\x1f",
	"\x7f", "\u0080", "\u009b", "\u00ad", "\u0378", "\u061c", "\u2060",
	"\ue000", "\ufffd", "\uffff", "\U0001f600", "\U0001d173", "\U000e0001",
	"\U0010ffff", "\U0001f1e6", "~", "-", "_", ".", "/", "%", "$", "&", "+",
	",", ":", ";", "=", "?", "@", "!", "*", "(", ")", "#", "[", "]", "<", ">",
	"{", "}", "|", "^",
}

// Pieces that path inputs are made of.
var pathPieces = []string{
	"", "/", "//", ".", "..", "a", "b", "\u00e9", "x.y", ".hidden", "tar.gz.",
	"a.b.c", " ", "...", "./", "../", "c d", "\t",
}

// Bytes that are no UTF-8, or cut UTF-8, for the quote of bytes.
var badPieces = []string{
	"\x80", "\xbf", "\xc0\x80", "\xc3", "\xe2\x82", "\xed\xa0\x80",
	"\xf4\x90\x80\x80", "\xf0\x9f\x98", "\xff", "\xfe",
}

var textEdges = []string{
	"", " ", "\t\n\v\f\r ", "a", " a ", "\u00a0a\u00a0", "\u0085", "a\u3000b",
	"\u2028 a b\t\u3000", " \u0085 ", "\u00e9", "\u2003a\u0085b\u00e9  c\n", " \t ",
	"\u200ba\u200b", "\ufeffa", "\"\\'", "\x00\x07\x7f", "\u00ad\u0378",
	"\U0001f600", "\U0010ffff", "a b", "a  b", " a b ", "line\nline", "%",
}

var pathEdges = []string{
	"", ".", "..", "/", "//", "///", "a", "a/", "a//", "/a", "/a/", "a/b",
	"a//b", "a/./b", "a/../b", "../a", "/../a", "./a", "a/b/", ".hidden",
	"a/.hidden", "a.b", "a.b/", "a.b/c", "a.", "/a.b.c", "a/b.c/", "..a",
	"a..", "x/..", "/x/..", "\u00e9/\u00fc.txt", "a b/c d.e",
}

func main() {
	n := flag.Int("n", 200, "generated cases for each function, past its edge cases")
	seed := flag.Int64("seed", 1, "the seed of the generated cases")
	flag.Parse()
	if flag.NArg() != 1 {
		fmt.Fprintln(os.Stderr, "usage: gen [-n N] [-seed S] <dir>")
		os.Exit(2)
	}
	// The table of filepath.Abs moves the working directory, so the tables
	// after it are written to dir made absolute first.
	dir, err := filepath.Abs(flag.Arg(0))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	r := rand.New(rand.NewSource(*seed))

	texts := append([]string{}, textEdges...)
	for i := 0; i < *n; i++ {
		texts = append(texts, compose(r, textPieces, 1+r.Intn(8), true))
	}
	paths := append([]string{}, pathEdges...)
	for i := 0; i < *n; i++ {
		paths = append(paths, compose(r, pathPieces, 1+r.Intn(7), false))
	}
	raw := append([]string{}, texts...)
	raw = append(raw, badPieces...)
	for i := 0; i < *n; i++ {
		raw = append(raw, compose(r, append(append([]string{}, textPieces...), badPieces...), 1+r.Intn(8), false))
	}

	write(dir, "trim_space", texts, func(s string) map[string]any {
		return map[string]any{"in": s, "out": strings.TrimSpace(s)}
	})
	write(dir, "fields", texts, func(s string) map[string]any {
		f := strings.Fields(s)
		if f == nil {
			f = []string{}
		}
		return map[string]any{"in": s, "out": f}
	})
	write(dir, "quote", texts, func(s string) map[string]any {
		return map[string]any{"in": s, "out": strconv.Quote(s)}
	})
	write(dir, "quote_bytes", raw, func(s string) map[string]any {
		return map[string]any{"in_hex": hex.EncodeToString([]byte(s)), "out": strconv.Quote(s)}
	})
	write(dir, "quote_rune", runes(r, *n), func(s string) map[string]any {
		c, _ := strconv.Atoi(s)
		return map[string]any{"in": c, "out": strconv.QuoteRune(rune(c))}
	})
	write(dir, "is_print", runes(r, *n), func(s string) map[string]any {
		c, _ := strconv.Atoi(s)
		return map[string]any{"in": c, "out": strconv.IsPrint(rune(c))}
	})
	write(dir, "path_escape", texts, func(s string) map[string]any {
		return map[string]any{"in": s, "out": url.PathEscape(s)}
	})
	write(dir, "dir_of", paths, func(s string) map[string]any {
		return map[string]any{"in": s, "out": filepath.Dir(s)}
	})
	write(dir, "base_of", paths, func(s string) map[string]any {
		return map[string]any{"in": s, "out": filepath.Base(s)}
	})
	write(dir, "ext", paths, func(s string) map[string]any {
		return map[string]any{"in": s, "out": filepath.Ext(s)}
	})
	pairs := []string{}
	for _, a := range pathEdges {
		pairs = append(pairs, a+"\x00"+pathEdges[r.Intn(len(pathEdges))])
	}
	for i := 0; i < *n; i++ {
		pairs = append(pairs, compose(r, pathPieces, r.Intn(5), false)+"\x00"+compose(r, pathPieces, r.Intn(5), false))
	}
	write(dir, "join", pairs, func(s string) map[string]any {
		a, b, _ := strings.Cut(s, "\x00")
		return map[string]any{"a": a, "b": b, "out": filepath.Join(a, b)}
	})
	// Durations, signals and text from a source of their own, so the
	// tables above stay as they were.
	r3 := rand.New(rand.NewSource(*seed + 3))
	nanos := []string{"0", "1", "-1", "999", "1000", "1500", "999999", "1000000", "300000000", "1000000000", "1500000000", "59999999999", "60000000000",
		"3599999999999", "3600000000000", "3723000000000", "9223372036854775807", "-9223372036854775808", "-1500000000"}
	for i := 0; i < *n; i++ {
		d := r3.Int63n(1 << uint(1+r3.Intn(62)))
		if r3.Intn(4) == 0 {
			d = -d
		}
		nanos = append(nanos, strconv.FormatInt(d, 10))
	}
	write(dir, "duration_text", nanos, func(s string) map[string]any {
		d, _ := strconv.ParseInt(s, 10, 64)
		return map[string]any{"in": s, "out": time.Duration(d).String()}
	})
	signals := []string{}
	for i := 0; i <= 70; i++ {
		signals = append(signals, strconv.Itoa(i))
	}
	write(dir, "signal_name", signals, func(s string) map[string]any {
		n, _ := strconv.Atoi(s)
		return map[string]any{"in": s, "out": syscall.Signal(n).String()}
	})
	write(dir, "go_text", raw, func(s string) map[string]any {
		var b strings.Builder
		for _, c := range s {
			b.WriteRune(c)
		}
		return map[string]any{"in_hex": hex.EncodeToString([]byte(s)), "out": b.String()}
	})
	unescapes(dir, rand.New(rand.NewSource(*seed+2)), *n, raw)
	more(dir, rand.New(rand.NewSource(*seed+1)), *n, texts, raw, pairs)
	cutsets(dir, rand.New(rand.NewSource(*seed+3)), *n, texts)
	durations(dir, rand.New(rand.NewSource(*seed+4)), *n)
}

// Sets of characters strings.Trim, TrimRight and LastIndexAny take.
var cutsetPieces = []string{"", " ", "\n", " \n", ",;:-", " .!?:;", "é", "日本", "a", "ab", "😀", "\t\r"}

// cutsets writes the tables of strings.Trim, TrimRight and LastIndexAny,
// from a source of their own, so the tables before stay as they were: each
// text against a set of characters, joined by a NUL.
func cutsets(dir string, r *rand.Rand, n int, texts []string) {
	var ins []string
	for _, set := range cutsetPieces {
		for _, s := range []string{"", " a ", "a,;", ",a,", "\n a \n", "éaé", "日x本", ".!?x:;", "x😀"} {
			ins = append(ins, s+"\x00"+set)
		}
	}
	for i := 0; i < n; i++ {
		ins = append(ins, texts[r.Intn(len(texts))]+compose(r, textPieces, r.Intn(4), true)+"\x00"+cutsetPieces[r.Intn(len(cutsetPieces))])
	}
	write(dir, "trim", ins, func(s string) map[string]any {
		a, set, _ := strings.Cut(s, "\x00")
		return map[string]any{"a": a, "b": set, "out": strings.Trim(a, set)}
	})
	write(dir, "trim_right", ins, func(s string) map[string]any {
		a, set, _ := strings.Cut(s, "\x00")
		return map[string]any{"a": a, "b": set, "out": strings.TrimRight(a, set)}
	})
	write(dir, "last_index_any", ins, func(s string) map[string]any {
		a, set, _ := strings.Cut(s, "\x00")
		return map[string]any{"a": a, "b": set, "out": strings.LastIndexAny(a, set)}
	})
}

// Pieces of the texts time.ParseDuration reads.
var durationPieces = []string{"0", "1", "5", "12", "007", "9223372036854775807", "9223372036854775808", "18446744073709551616", ".", ".5", "5.", "1.5",
	"0.333333333333333333333", "1.0000000000000000000001", "ns", "us", "µs", "μs", "ms", "s", "m", "h", "x", " ", "+", "-", "e3", "2562047", "2562048"}

var durationEdges = []string{"", "0", "-0", "+0", "1", "ms", ".5s", "5.s", "1e3s", "3µs", "3μs", "2us", "100ns", "9223372036854775807ns",
	"9223372036854775808ns", "-9223372036854775808ns", "-9223372036854775809ns", "2562047h", "2562048h", "-2562047h", "1.0000000000000000000001s",
	"0.333333333333333333333h", "1h2m3s4ms5us6ns", "5 m", "-5m", "+5m", "1.m", ".", "-", "+", "1x", "1h-1m", "5m", "4m30s", "1.5h", "15m", "30m", "20s",
	"9223372036.854775807s", "9223372036.854775808s", "153722867m280s", "106751d", "0.9999999999999999999h", "00000000000000000000001s"}

// durations writes the table of time.ParseDuration, from a source of its
// own: edge cases, then texts of durationPieces. ok is false where Go
// fails.
func durations(dir string, r *rand.Rand, n int) {
	ins := append([]string{}, durationEdges...)
	for i := 0; i < n; i++ {
		ins = append(ins, compose(r, durationPieces, 1+r.Intn(6), false))
	}
	write(dir, "parse_duration", ins, func(s string) map[string]any {
		d, err := time.ParseDuration(s)
		return map[string]any{"in": s, "ok": err == nil, "out": int64(d)}
	})
}

// Pieces of the texts url.PathUnescape reads: escapes whole, cut and
// wrong, escapes of bytes that are no UTF-8, and plain text.
var escapePieces = []string{
	"%", "%2", "%2F", "%2f", "%25", "%20", "%zz", "%g0", "%C3%A9", "%c3%a9", "%C3", "%A9",
	"%E2%82%AC", "%E2%82", "%ff", "%FE", "%00", "%7F", "a", "Z", "0", "+", "/", " ", "\u00e9", "~",
}

// unescapes writes the table of url.PathUnescape, from a source of its own,
// so the tables before stay as they were: the escaped form of each raw
// text, and texts of escapePieces. ok is false where Go fails, or answers
// bytes that are no UTF-8.
func unescapes(dir string, r *rand.Rand, n int, raw []string) {
	ins := append([]string{}, escapePieces...)
	for _, s := range raw {
		ins = append(ins, url.PathEscape(s))
	}
	for i := 0; i < n; i++ {
		ins = append(ins, compose(r, escapePieces, 1+r.Intn(8), false))
	}
	write(dir, "path_unescape", ins, func(s string) map[string]any {
		out, err := url.PathUnescape(s)
		ok := err == nil && utf8.ValidString(out)
		if !ok {
			out = ""
		}
		return map[string]any{"in": s, "ok": ok, "out": out}
	})
}

// more writes the tables added after the first ones, from a source of its
// own, so the first tables stay as they were.
func more(dir string, r *rand.Rand, n int, texts, raw, pairs []string) {
	bits := floatBits(r, n)
	write(dir, "format_g", bits, func(s string) map[string]any {
		f := math.Float64frombits(mustBits(s))
		return map[string]any{"bits": s, "out": strconv.FormatFloat(f, 'g', -1, 64)}
	})
	write(dir, "format_f", bits, func(s string) map[string]any {
		f := math.Float64frombits(mustBits(s))
		return map[string]any{"bits": s, "out": strconv.FormatFloat(f, 'f', -1, 64)}
	})
	finite := []string{}
	for _, s := range bits {
		f := math.Float64frombits(mustBits(s))
		if !math.IsNaN(f) && !math.IsInf(f, 0) {
			finite = append(finite, s)
		}
	}
	write(dir, "format_json_float", finite, func(s string) map[string]any {
		b, err := json.Marshal(math.Float64frombits(mustBits(s)))
		if err != nil {
			panic(err)
		}
		return map[string]any{"bits": s, "out": string(b)}
	})
	write(dir, "decimal_of", finite, func(s string) map[string]any {
		// Go's shortest digits are those of its 'e' form: d.ddde±x.
		f := math.Float64frombits(mustBits(s))
		e := strconv.FormatFloat(math.Abs(f), 'e', -1, 64)
		mant, exp, _ := strings.Cut(e, "e")
		x, _ := strconv.Atoi(exp)
		digits := strings.TrimRight(strings.Replace(mant, ".", "", 1), "0")
		dp := x + 1
		if digits == "" {
			dp = 0
		}
		return map[string]any{"bits": s, "neg": math.Signbit(f), "digits": digits, "dp": dp}
	})
	write(dir, "json_string", texts, func(s string) map[string]any {
		b, err := json.Marshal(s)
		if err != nil {
			panic(err)
		}
		return map[string]any{"in": s, "out": string(b)}
	})
	folds := []string{}
	names := []string{"", "k", "s", "K", "S", "id", "Kind", "keys", "mask", "SKU", "a_b", "x1", "name"}
	foldPieces := []string{"k", "K", "\u212a", "s", "S", "\u017f", "i", "I", "\u0130", "\u0131", "d", "D", "e", "\u00e9", "_", "1", "a", "A", "m", "M", "n", "N", "u", "U", "x"}
	for _, nm := range names {
		folds = append(folds, nm+"\x00"+nm, nm+"\x00"+strings.ToUpper(nm), nm+"\x00"+strings.ToLower(nm))
	}
	for i := 0; i < n; i++ {
		nm := names[r.Intn(len(names))]
		key := ""
		for _, c := range nm {
			switch r.Intn(4) {
			case 0:
				key += strings.ToUpper(string(c))
			case 1:
				key += foldPieces[r.Intn(len(foldPieces))]
			default:
				key += string(c)
			}
		}
		if r.Intn(5) == 0 {
			key += foldPieces[r.Intn(len(foldPieces))]
		}
		folds = append(folds, key+"\x00"+nm)
	}
	write(dir, "equal_fold", folds, func(s string) map[string]any {
		a, b, _ := strings.Cut(s, "\x00")
		return map[string]any{"a": a, "b": b, "out": strings.EqualFold(a, b)}
	})
	nonEmpty := []string{}
	for _, s := range raw {
		if s != "" {
			nonEmpty = append(nonEmpty, s)
		}
	}
	write(dir, "decode_rune", nonEmpty, func(s string) map[string]any {
		c, size := utf8.DecodeRuneInString(s)
		return map[string]any{"in_hex": hex.EncodeToString([]byte(s)), "c": c, "len": size, "ok": !(c == utf8.RuneError && size == 1)}
	})
	write(dir, "quote_first_rune", nonEmpty, func(s string) map[string]any {
		return map[string]any{"in_hex": hex.EncodeToString([]byte(s)), "out": jsonwireQuoteRune([]byte(s))}
	})
	write(dir, "rel", pairs, func(s string) map[string]any {
		a, b, _ := strings.Cut(s, "\x00")
		out, err := filepath.Rel(a, b)
		msg := ""
		if err != nil {
			msg = err.Error()
		}
		return map[string]any{"a": a, "b": b, "out": out, "err": msg}
	})
	envs := envCases(r, n)
	write(dir, "dedup_env", envs, func(s string) map[string]any {
		env := strings.Split(s, "\x01")
		if s == "" {
			env = []string{}
		}
		cmd := exec.Command("/nonexistent/looprail-gen")
		cmd.Env = env
		out := cmd.Environ()
		msg := ""
		if strings.Contains(s, "\x00") {
			// Environ drops the error; Start gives it before it starts anything.
			msg = cmd.Start().Error()
			out = []string{}
		}
		if out == nil {
			out = []string{}
		}
		return map[string]any{"env": env, "out": out, "err": msg}
	})
	execNames := []string{"", "a", "prog", "a b", "\"q\"", "\u00e9", "\x00", "x\ty", ".", ".."}
	execs := []string{}
	for _, nm := range execNames {
		execs = append(execs, nm+"\x00nf", nm+"\x00dot")
	}
	write(dir, "exec_error", execs, func(s string) map[string]any {
		nm, which, _ := strings.Cut(s, "\x00")
		err := exec.ErrNotFound
		if which == "dot" {
			err = exec.ErrDot
		}
		return map[string]any{"name": nm, "why": err.Error(), "out": (&exec.Error{Name: nm, Err: err}).Error()}
	})
	abs := []string{}
	for _, cwd := range []string{"/", "/tmp"} {
		for _, p := range pathEdges {
			abs = append(abs, cwd+"\x00"+p)
		}
		for i := 0; i < n/2; i++ {
			abs = append(abs, cwd+"\x00"+compose(r, pathPieces, 1+r.Intn(5), false))
		}
	}
	write(dir, "abs_in", abs, func(s string) map[string]any {
		cwd, p, _ := strings.Cut(s, "\x00")
		if err := os.Chdir(cwd); err != nil {
			panic(err)
		}
		os.Setenv("PWD", cwd)
		out, err := filepath.Abs(p)
		if err != nil {
			panic(err)
		}
		return map[string]any{"cwd": cwd, "dir": p, "out": out}
	})
}

// jsonwireQuoteRune is QuoteRune of encoding/json/internal/jsonwire, which
// no program outside the standard library may import, as go1.27.5 has it.
func jsonwireQuoteRune(b []byte) string {
	r, n := utf8.DecodeRune(b)
	if r == utf8.RuneError && n == 1 {
		return `'\x` + strconv.FormatUint(uint64(b[0]), 16) + `'`
	}
	return strconv.QuoteRune(r)
}

// floatBits are the bits of the floats the float functions are asked about,
// as decimal text: the edges of each form, then random bits and random
// short decimals.
func floatBits(r *rand.Rand, n int) []string {
	edges := []float64{0, math.Copysign(0, -1), 1, -1, 0.1, 0.5, 1.5, 100, 1e5, 123456, 999999, 1e6, 1234567, 1e-4, 1e-5, 0.0001234,
		1e-6, 9.99e-7, 1e-7, 1e20, 1e21, 9.999e20, 1.5e21, 1e22, 1e100, 1e-100, 1e308, math.MaxFloat64, math.SmallestNonzeroFloat64,
		2.2250738585072014e-308, 5e-324, 1 << 53, 1<<53 + 2, 1 << 63, 0.3, 2.5, 1.0 / 3, 2.0 / 3, -123.456, 1e15, 1e16, 1e17,
		math.NaN(), math.Inf(1), math.Inf(-1), 0.000123, 123456789, -1e-100, -math.MaxFloat64, 412, 3.25}
	out := []string{}
	for _, f := range edges {
		out = append(out, strconv.FormatUint(math.Float64bits(f), 10))
	}
	for i := 0; i < n; i++ {
		out = append(out, strconv.FormatUint(r.Uint64(), 10))
		digits := strconv.FormatInt(r.Int63n(1_000_000_000), 10)
		f, _ := strconv.ParseFloat(digits+"e"+strconv.Itoa(r.Intn(60)-30), 64)
		if r.Intn(2) == 0 {
			f = -f
		}
		out = append(out, strconv.FormatUint(math.Float64bits(f), 10))
	}
	return out
}

func mustBits(s string) uint64 {
	b, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		panic(err)
	}
	return b
}

// envCases are environments, each joined with \x01: repeated keys, keys
// that start with =, entries with no =, empty entries and a NUL now and then.
func envCases(r *rand.Rand, n int) []string {
	pieces := []string{"A=1", "A=2", "B=x", "a=3", "=C=1", "=C=2", "=", "==", "NOEQ", "", "PATH=/bin", "A=", "B=y=z", "K=\u00e9", "\x00=1", "N=\x00"}
	out := []string{"", "A=1", "A=1\x01A=2", "=C=1\x01=C=2", "NOEQ\x01NOEQ", "\x01", "A=1\x01N=\x00"}
	for i := 0; i < n; i++ {
		k := r.Intn(7)
		parts := []string{}
		for j := 0; j < k; j++ {
			parts = append(parts, pieces[r.Intn(len(pieces))])
		}
		out = append(out, strings.Join(parts, "\x01"))
	}
	return out
}

// compose joins k pieces picked at random, with a random character among
// them now and then when wild says so.
func compose(r *rand.Rand, pieces []string, k int, wild bool) string {
	var b strings.Builder
	for i := 0; i < k; i++ {
		if wild && r.Intn(6) == 0 {
			b.WriteRune(randomRune(r))
			continue
		}
		b.WriteString(pieces[r.Intn(len(pieces))])
	}
	return b.String()
}

// randomRune is a scalar value, most often below U+3100, where the
// printable and white space ranges are densest.
func randomRune(r *rand.Rand) rune {
	for {
		var c rune
		switch r.Intn(3) {
		case 0:
			c = rune(r.Intn(0x100))
		case 1:
			c = rune(r.Intn(0x3100))
		default:
			c = rune(r.Intn(0x110000))
		}
		if utf8.ValidRune(c) {
			return c
		}
	}
}

// runes are the scalar values the rune functions are asked about, as
// decimal text: the edges of Go's tables and generated ones.
func runes(r *rand.Rand, n int) []string {
	edges := []rune{0, 7, 8, 9, 10, 11, 12, 13, 0x1f, ' ', '"', '\'', '\\', 0x7e, 0x7f, 0x80, 0x9f, 0xa0, 0xa1, 0xac, 0xad, 0xae, 0x377, 0x378, 0x37f, 0x1680, 0x2000, 0x200b, 0x2028, 0x3000, 0xd7ff, 0xe000, 0xfeff, 0xfffd, 0xfffe, 0xffff, 0x10000, 0x1000c, 0x1d173, 0x1f600, 0xe0001, 0xe01ef, 0xe01f0, 0x10fffd, 0x10ffff}
	out := []string{}
	for _, c := range edges {
		out = append(out, strconv.Itoa(int(c)))
	}
	for i := 0; i < n; i++ {
		out = append(out, strconv.Itoa(int(randomRune(r))))
	}
	return out
}

func write(dir, name string, inputs []string, answer func(string) map[string]any) {
	f, err := os.Create(filepath.Join(dir, name+".jsonl"))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	w := bufio.NewWriter(f)
	seen := map[string]bool{}
	for _, in := range inputs {
		if seen[in] {
			continue
		}
		seen[in] = true
		line, err := json.Marshal(answer(in))
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		w.Write(line)
		w.WriteByte('\n')
	}
	if err := w.Flush(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	f.Close()
}
