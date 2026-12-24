package linemap

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// node is one key, value or table header of a file's text: a key with its
// whole path, the indexes of arrays left out, and the 1-based lines it
// covers. A string value keeps the byte range of its token and its text,
// unquoted.
type node struct {
	path       []string
	start, end int
	header     bool
	str        bool
	text       string
	from, to   int
}

func hasPrefix(path, prefix []string) bool {
	return len(path) >= len(prefix) && slices.Equal(path[:len(prefix)], prefix)
}

// spanOf is the lines of every node at or under prefix.
func spanOf(nodes []node, prefix []string) (Span, bool) {
	var s Span
	found := false
	for _, n := range nodes {
		if !hasPrefix(n.path, prefix) {
			continue
		}
		if !found || n.start < s.Start {
			s.Start = n.start
		}
		s.End = max(s.End, n.end)
		found = true
	}
	return s, found
}

var errSyntax = errors.New("the walk of the file's text lost its place")

type scanner struct {
	s     string
	i     int
	line  int
	nodes []node
}

func (p *scanner) fail() error {
	return fmt.Errorf("line %d: %w", p.line, errSyntax)
}

func (p *scanner) peek(prefix string) bool {
	return strings.HasPrefix(p.s[p.i:], prefix)
}

// space skips spaces and tabs, and with lines newlines and comments too.
func (p *scanner) space(lines, comments bool) {
	for p.i < len(p.s) {
		switch c := p.s[p.i]; {
		case c == ' ' || c == '\t' || c == '\r':
			p.i++
		case c == '\n' && lines:
			p.i++
			p.line++
		case c == '#' && comments:
			for p.i < len(p.s) && p.s[p.i] != '\n' {
				p.i++
			}
		default:
			return
		}
	}
}

// scanTOML walks a TOML file's text into its nodes.
func scanTOML(s string) ([]node, error) {
	p := &scanner{s: s, line: 1}
	var table []string
	for {
		p.space(true, true)
		if p.i >= len(s) {
			return p.nodes, nil
		}
		if s[p.i] == '[' {
			n := 1
			if p.peek("[[") {
				n = 2
			}
			p.i += n
			p.space(false, false)
			key, err := p.key()
			if err != nil {
				return nil, err
			}
			p.space(false, false)
			if !p.peek(strings.Repeat("]", n)) {
				return nil, p.fail()
			}
			p.i += n
			table = key
			p.nodes = append(p.nodes, node{path: key, start: p.line, end: p.line, header: true})
		} else if err := p.keyValue(table); err != nil {
			return nil, err
		}
		p.space(false, true)
		if p.i < len(s) && s[p.i] != '\n' {
			return nil, p.fail()
		}
	}
}

func (p *scanner) keyValue(prefix []string) error {
	start := p.line
	key, err := p.key()
	if err != nil {
		return err
	}
	p.space(false, false)
	if !p.peek("=") {
		return p.fail()
	}
	p.i++
	p.space(false, false)
	n := node{path: append(slices.Clone(prefix), key...), start: start}
	if err := p.tomlValue(&n); err != nil {
		return err
	}
	n.end = p.line
	p.nodes = append(p.nodes, n)
	return nil
}

func (p *scanner) key() ([]string, error) {
	var parts []string
	for {
		p.space(false, false)
		if p.i >= len(p.s) {
			return nil, p.fail()
		}
		switch p.s[p.i] {
		case '"':
			text, err := p.basic()
			if err != nil {
				return nil, err
			}
			parts = append(parts, text)
		case '\'':
			text, err := p.literal()
			if err != nil {
				return nil, err
			}
			parts = append(parts, text)
		default:
			from := p.i
			for p.i < len(p.s) && spec.BareKeyChar(p.s[p.i]) {
				p.i++
			}
			if p.i == from {
				return nil, p.fail()
			}
			parts = append(parts, p.s[from:p.i])
		}
		p.space(false, false)
		if !p.peek(".") {
			return parts, nil
		}
		p.i++
	}
}

func (p *scanner) tomlValue(n *node) error {
	if p.i >= len(p.s) {
		return p.fail()
	}
	switch p.s[p.i] {
	case '"', '\'':
		n.from = p.i
		var text string
		var err error
		switch {
		case p.peek(`"""`):
			text, err = p.multiBasic()
		case p.peek("'''"):
			text, err = p.multiLiteral()
		case p.s[p.i] == '"':
			text, err = p.basic()
		default:
			text, err = p.literal()
		}
		if err != nil {
			return err
		}
		n.str, n.text, n.to = true, text, p.i
		return nil
	case '[':
		p.i++
		for {
			p.space(true, true)
			if p.peek("]") {
				p.i++
				return nil
			}
			e := node{path: n.path, start: p.line}
			if err := p.tomlValue(&e); err != nil {
				return err
			}
			e.end = p.line
			p.nodes = append(p.nodes, e)
			p.space(true, true)
			switch {
			case p.peek(","):
				p.i++
			case !p.peek("]"):
				return p.fail()
			}
		}
	case '{':
		p.i++
		for {
			p.space(true, true)
			if p.peek("}") {
				p.i++
				return nil
			}
			if err := p.keyValue(n.path); err != nil {
				return err
			}
			p.space(true, true)
			switch {
			case p.peek(","):
				p.i++
			case !p.peek("}"):
				return p.fail()
			}
		}
	}
	from := p.i
	for p.i < len(p.s) && !strings.ContainsRune(",]}#\n", rune(p.s[p.i])) {
		p.i++
	}
	if strings.TrimSpace(p.s[from:p.i]) == "" {
		return p.fail()
	}
	return nil
}

func (p *scanner) basic() (string, error) {
	p.i++
	var b strings.Builder
	for p.i < len(p.s) {
		switch c := p.s[p.i]; c {
		case '"':
			p.i++
			return b.String(), nil
		case '\n':
			return "", p.fail()
		case '\\':
			if err := p.escape(&b); err != nil {
				return "", err
			}
		default:
			b.WriteByte(c)
			p.i++
		}
	}
	return "", p.fail()
}

func (p *scanner) literal() (string, error) {
	p.i++
	from := p.i
	for p.i < len(p.s) {
		switch p.s[p.i] {
		case '\'':
			p.i++
			return p.s[from : p.i-1], nil
		case '\n':
			return "", p.fail()
		}
		p.i++
	}
	return "", p.fail()
}

// skipFirstNewline drops the newline right after the opening quotes of a
// multi-line string, which is no part of its text.
func (p *scanner) skipFirstNewline() {
	switch {
	case p.peek("\r\n"):
		p.i += 2
		p.line++
	case p.peek("\n"):
		p.i++
		p.line++
	}
}

// closing reads the quotes that end a multi-line string, up to two of which
// may still belong to its text.
func (p *scanner) closing(b *strings.Builder, quote byte) {
	n := 0
	for p.i+n < len(p.s) && p.s[p.i+n] == quote && n < 5 {
		n++
	}
	for range n - 3 {
		b.WriteByte(quote)
	}
	p.i += n
}

func (p *scanner) multiBasic() (string, error) {
	p.i += 3
	p.skipFirstNewline()
	var b strings.Builder
	for p.i < len(p.s) {
		switch c := p.s[p.i]; {
		case p.peek(`"""`):
			p.closing(&b, '"')
			return b.String(), nil
		case c == '\\' && p.lineEnd():
			p.i++
			p.space(true, false)
		case c == '\\':
			if err := p.escape(&b); err != nil {
				return "", err
			}
		default:
			if c == '\n' {
				p.line++
			}
			b.WriteByte(c)
			p.i++
		}
	}
	return "", p.fail()
}

// lineEnd tells whether the backslash at the scanner ends its line, with
// only white space after it.
func (p *scanner) lineEnd() bool {
	rest := p.s[p.i+1:]
	end := strings.IndexByte(rest, '\n')
	return end >= 0 && strings.TrimRight(rest[:end], " \t\r") == ""
}

func (p *scanner) multiLiteral() (string, error) {
	p.i += 3
	p.skipFirstNewline()
	var b strings.Builder
	for p.i < len(p.s) {
		if p.peek("'''") {
			p.closing(&b, '\'')
			return b.String(), nil
		}
		if p.s[p.i] == '\n' {
			p.line++
		}
		b.WriteByte(p.s[p.i])
		p.i++
	}
	return "", p.fail()
}

func (p *scanner) escape(b *strings.Builder) error {
	if p.i+1 >= len(p.s) {
		return p.fail()
	}
	c := p.s[p.i+1]
	p.i += 2
	simple := map[byte]string{'b': "\b", 't': "\t", 'n': "\n", 'f': "\f", 'r': "\r", '"': `"`, '\\': `\`, 'e': "\x1b"}
	if s, ok := simple[c]; ok {
		b.WriteString(s)
		return nil
	}
	digits := map[byte]int{'x': 2, 'u': 4, 'U': 8}[c]
	if digits == 0 || p.i+digits > len(p.s) {
		return p.fail()
	}
	n, err := strconv.ParseUint(p.s[p.i:p.i+digits], 16, 32)
	if err != nil || !utf8.ValidRune(rune(n)) {
		return p.fail()
	}
	p.i += digits
	b.WriteRune(rune(n))
	return nil
}

// scanJSON walks a JSON file's text into its nodes.
func scanJSON(s string) ([]node, error) {
	p := &scanner{s: s, line: 1}
	var top node
	if err := p.jsonValue(&top); err != nil {
		return nil, err
	}
	p.space(true, false)
	if p.i < len(s) {
		return nil, p.fail()
	}
	return p.nodes, nil
}

func (p *scanner) jsonValue(n *node) error {
	p.space(true, false)
	if p.i >= len(p.s) {
		return p.fail()
	}
	switch p.s[p.i] {
	case '{':
		return p.jsonList('}', func() error {
			start := p.line
			if !p.peek(`"`) {
				return p.fail()
			}
			key, err := p.jsonString()
			if err != nil {
				return err
			}
			p.space(true, false)
			if !p.peek(":") {
				return p.fail()
			}
			p.i++
			e := node{path: append(slices.Clone(n.path), key), start: start}
			if err := p.jsonValue(&e); err != nil {
				return err
			}
			e.end = p.line
			p.nodes = append(p.nodes, e)
			return nil
		})
	case '[':
		return p.jsonList(']', func() error {
			p.space(true, false)
			e := node{path: n.path, start: p.line}
			if err := p.jsonValue(&e); err != nil {
				return err
			}
			e.end = p.line
			p.nodes = append(p.nodes, e)
			return nil
		})
	case '"':
		n.from = p.i
		text, err := p.jsonString()
		if err != nil {
			return err
		}
		n.str, n.text, n.to = true, text, p.i
		return nil
	}
	from := p.i
	for p.i < len(p.s) && !strings.ContainsRune(",]} \t\r\n", rune(p.s[p.i])) {
		p.i++
	}
	if p.i == from {
		return p.fail()
	}
	return nil
}

func (p *scanner) jsonList(end byte, entry func() error) error {
	p.i++
	for {
		p.space(true, false)
		if p.i < len(p.s) && p.s[p.i] == end {
			p.i++
			return nil
		}
		if err := entry(); err != nil {
			return err
		}
		p.space(true, false)
		switch {
		case p.peek(","):
			p.i++
		case p.i >= len(p.s) || p.s[p.i] != end:
			return p.fail()
		}
	}
}

func (p *scanner) jsonString() (string, error) {
	from := p.i
	p.i++
	for p.i < len(p.s) {
		switch p.s[p.i] {
		case '\\':
			p.i += 2
			continue
		case '"':
			p.i++
			var text string
			if err := json.Unmarshal([]byte(p.s[from:p.i]), &text); err != nil {
				return "", p.fail()
			}
			return text, nil
		case '\n':
			return "", p.fail()
		}
		p.i++
	}
	return "", p.fail()
}
