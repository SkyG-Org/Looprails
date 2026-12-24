package spec

import (
	"strconv"
	"strings"
	"unicode/utf8"
)

// The readers of this file are the one TOML lexer of the code that walks a
// looprail file's text to find where its keys and values are, rather than
// decoding it: spec/migrate, which edits a file in place, and
// front/linemap, which masks its secrets. A fix to how a string, an escape
// or a key is read belongs here, so it reaches both.

// BareKeyChar tells whether c may stand in a bare key of TOML.
func BareKeyChar(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-'
}

// TOMLString reads the TOML string whose opening quote is s[i]: a basic or
// a literal string, on one line or on several. It gives the string's text,
// its escapes read, and the index just past its closing quotes. It gives
// false when the string does not end, or a basic string holds a bad
// escape, with the index it stopped at.
func TOMLString(s string, i int) (string, int, bool) {
	if i >= len(s) || s[i] != '"' && s[i] != '\'' {
		return "", i, false
	}
	q := s[i]
	if strings.HasPrefix(s[i:], strings.Repeat(string(q), 3)) {
		return multiString(s, i+3, q)
	}
	var b strings.Builder
	for i++; i < len(s); {
		switch c := s[i]; {
		case c == q:
			return b.String(), i + 1, true
		case c == '\n':
			return "", i, false
		case c == '\\' && q == '"':
			var ok bool
			if i, ok = tomlEscape(s, i, &b); !ok {
				return "", i, false
			}
		default:
			b.WriteByte(c)
			i++
		}
	}
	return "", i, false
}

// multiString reads a multi-line string from i, just past its opening
// quotes q.
func multiString(s string, i int, q byte) (string, int, bool) {
	switch {
	case strings.HasPrefix(s[i:], "\r\n"):
		i += 2
	case strings.HasPrefix(s[i:], "\n"):
		i++
	}
	triple := strings.Repeat(string(q), 3)
	var b strings.Builder
	for i < len(s) {
		switch c := s[i]; {
		case strings.HasPrefix(s[i:], triple):
			// Up to two more quotes still belong to the text.
			n := 3
			for n < 5 && i+n < len(s) && s[i+n] == q {
				n++
			}
			for range n - 3 {
				b.WriteByte(q)
			}
			return b.String(), i + n, true
		case c == '\\' && q == '"' && lineEnd(s[i+1:]):
			// A backslash that ends its line trims the white space after it.
			i++
			for i < len(s) && strings.IndexByte(" \t\r\n", s[i]) >= 0 {
				i++
			}
		case c == '\\' && q == '"':
			var ok bool
			if i, ok = tomlEscape(s, i, &b); !ok {
				return "", i, false
			}
		default:
			b.WriteByte(c)
			i++
		}
	}
	return "", i, false
}

// lineEnd tells whether rest holds only white space up to its next newline.
func lineEnd(rest string) bool {
	end := strings.IndexByte(rest, '\n')
	return end >= 0 && strings.TrimRight(rest[:end], " \t\r") == ""
}

// tomlEscape reads the escape at s[i], its backslash, into b.
func tomlEscape(s string, i int, b *strings.Builder) (int, bool) {
	if i+1 >= len(s) {
		return i, false
	}
	c := s[i+1]
	i += 2
	simple := map[byte]string{'b': "\b", 't': "\t", 'n': "\n", 'f': "\f", 'r': "\r", '"': `"`, '\\': `\`, 'e': "\x1b"}
	if e, ok := simple[c]; ok {
		b.WriteString(e)
		return i, true
	}
	digits := map[byte]int{'x': 2, 'u': 4, 'U': 8}[c]
	if digits == 0 || i+digits > len(s) {
		return i, false
	}
	n, err := strconv.ParseUint(s[i:i+digits], 16, 32)
	if err != nil || !utf8.ValidRune(rune(n)) {
		return i, false
	}
	b.WriteRune(rune(n))
	return i + digits, true
}

// TOMLKeyPart is one part of a dotted TOML key: its name, and the bytes of
// s its token takes.
type TOMLKeyPart struct {
	Name     string
	From, To int
}

// TOMLKey reads the dotted key that starts at s[i], or at the spaces
// before it, with the spaces around its dots and after it. It gives its
// parts, at least one, and the index past those spaces. It gives false
// when a part is empty or is a string that does not end.
func TOMLKey(s string, i int) ([]TOMLKeyPart, int, bool) {
	var parts []TOMLKeyPart
	for {
		i = skipBlanks(s, i)
		from := i
		var name string
		ok := true
		switch {
		case i >= len(s):
			ok = false
		case s[i] == '"' || s[i] == '\'':
			name, i, ok = TOMLString(s, i)
		default:
			for i < len(s) && BareKeyChar(s[i]) {
				i++
			}
			name, ok = s[from:i], i > from
		}
		parts = append(parts, TOMLKeyPart{Name: name, From: from, To: i})
		if !ok {
			return parts, i, false
		}
		i = skipBlanks(s, i)
		if i >= len(s) || s[i] != '.' {
			return parts, i, true
		}
		i++
	}
}

func skipBlanks(s string, i int) int {
	for i < len(s) && (s[i] == ' ' || s[i] == '\t') {
		i++
	}
	return i
}
