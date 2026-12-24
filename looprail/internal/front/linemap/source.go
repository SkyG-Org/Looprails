package linemap

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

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
	parts, end, ok := spec.TOMLKey(p.s, p.i)
	p.line += strings.Count(p.s[p.i:end], "\n")
	p.i = end
	if !ok {
		return nil, p.fail()
	}
	names := make([]string, len(parts))
	for i, k := range parts {
		names[i] = k.Name
	}
	return names, nil
}

func (p *scanner) tomlValue(n *node) error {
	if p.i >= len(p.s) {
		return p.fail()
	}
	switch p.s[p.i] {
	case '"', '\'':
		n.from = p.i
		text, end, ok := spec.TOMLString(p.s, p.i)
		p.line += strings.Count(p.s[p.i:end], "\n")
		p.i = end
		if !ok {
			return p.fail()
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
