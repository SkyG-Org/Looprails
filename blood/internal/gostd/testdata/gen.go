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
	"math/rand"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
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
	dir := flag.Arg(0)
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
