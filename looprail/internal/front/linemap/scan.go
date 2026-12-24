package linemap

import (
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// commandVars lists, in order and each once, the variables a shell command
// reads as $NAME or ${NAME…} outside single quotes, but for a name it
// assigns before it reads it: NAME=…, for NAME in, read … NAME, and export
// or local NAME=. It reads the command's text, which the format gives no
// structure, so it is a reading and not a declaration.
func commandVars(cmd string) []string {
	assigned := assignments(cmd)
	var out []string
	inDouble := false
	for i := 0; i < len(cmd); i++ {
		switch cmd[i] {
		case '\\':
			i++
		case '\'':
			if !inDouble {
				if j := strings.IndexByte(cmd[i+1:], '\''); j >= 0 {
					i += j + 1
				} else {
					i = len(cmd)
				}
			}
		case '"':
			inDouble = !inDouble
		case '$':
			name := varAt(cmd[i+1:])
			if name == "" || slices.Contains(out, name) {
				continue
			}
			if at, ok := assigned[name]; ok && at <= i {
				continue
			}
			out = append(out, name)
		}
	}
	return out
}

// varAt is the name of the variable a $ followed by rest reads, or "".
func varAt(rest string) string {
	braced := strings.HasPrefix(rest, "{")
	if braced {
		rest = strings.TrimLeft(rest[1:], "#!")
	}
	end := 0
	for end < len(rest) && isNameByte(rest[end]) {
		end++
	}
	if name := rest[:end]; spec.IsEnvName(name) {
		return name
	}
	return ""
}

// isNameByte says c may be part of a variable's name: an ASCII letter, an
// ASCII digit or _, the bytes spec.EnvNamePattern allows.
func isNameByte(c byte) bool {
	return c == '_' || 'a' <= c && c <= 'z' || 'A' <= c && c <= 'Z' || '0' <= c && c <= '9'
}

// word is one word of a command, outside quotes, and where it ends.
type word struct {
	text string
	end  int
	// first says the word starts a command.
	first bool
}

// words splits a command into its words. Quoted text stays part of its
// word, and ;, &, |, (, ) and a newline end a command.
func words(cmd string) []word {
	var out []word
	var b strings.Builder
	first := true
	flush := func(end int) {
		if b.Len() > 0 {
			out = append(out, word{text: b.String(), end: end, first: first})
			first = false
			b.Reset()
		}
	}
	for i := 0; i < len(cmd); i++ {
		c := cmd[i]
		switch {
		case c == '\'' || c == '"':
			j := i + 1
			for j < len(cmd) && cmd[j] != c {
				if c == '"' && cmd[j] == '\\' {
					j++
				}
				j++
			}
			b.WriteString(cmd[i:min(j+1, len(cmd))])
			i = j
		case c == '\\' && i+1 < len(cmd):
			b.WriteString(cmd[i : i+2])
			i++
		case strings.IndexByte(";&|()\n", c) >= 0:
			flush(i)
			first = true
		case c == ' ' || c == '\t' || c == '<' || c == '>':
			flush(i)
		default:
			b.WriteByte(c)
		}
	}
	flush(len(cmd))
	return out
}

// assignments maps each name the command assigns to where it is first
// assigned: the end of the word that assigns it.
func assignments(cmd string) map[string]int {
	out := map[string]int{}
	set := func(name string, at int) {
		if _, ok := out[name]; !ok && spec.IsEnvName(name) {
			out[name] = at
		}
	}
	ws := words(cmd)
	reading := false
	for i, w := range ws {
		if w.first {
			reading = false
		}
		if name, _, ok := strings.Cut(w.text, "="); ok {
			set(strings.TrimSuffix(name, "+"), w.end)
		}
		switch {
		case w.first && w.text == "read":
			reading = true
		case reading && !strings.HasPrefix(w.text, "-"):
			set(w.text, w.end)
		case w.first && w.text == "for" && i+1 < len(ws):
			set(ws[i+1].text, ws[i+1].end)
		}
	}
	return out
}
