package ui

import (
	"io"
	"os"
	"strconv"
	"strings"

	"golang.org/x/term"

	"github.com/SkyG-Org/Looprail/looprail/internal/feature"
)

// Out is a writer and how to draw on it.
type Out struct {
	W io.Writer
	// Terminal says W is a person's terminal. Error, Warning and Usage lay a
	// message out to the Width only there, and elsewhere keep it on the
	// line of its prefix.
	Terminal bool
	Color    bool
	// Emoji says the Out draws a symbol as its emoji. It is apart from
	// Color: LOOPRAIL_EMOJI=1 draws emoji under NO_COLOR.
	Emoji bool
	// Profile is the colours the terminal shows, and Light says its
	// background is light, so the palette takes its light shades.
	Profile Profile
	Light   bool
	// Live says the Out may move the cursor and redraw lines.
	Live  bool
	Width int
	// Rows is the terminal's height, 0 when the writer is none or its
	// height is unknown. A Region keeps each frame below it.
	Rows int
}

// Decision is whether to colour a writer, in which colours and on which
// background, whether to draw emoji on it, and whether to redraw on it.
type Decision struct {
	Color, Live, Emoji bool
	Profile            Profile
	Light              bool
}

// On is an Out for w drawn as d decided, its writer no terminal.
func (d Decision) On(w io.Writer) *Out {
	return &Out{W: w, Color: d.Color, Live: d.Live, Emoji: d.Emoji, Profile: d.Profile, Light: d.Light, Width: 80}
}

// New is the Out for w, with getenv the caller's environment lookup. It
// never asks the terminal anything: a command that drew nothing would wait
// on a terminal that does not answer. Its background is the one COLORFGBG
// names. On a terminal whose background COLORFGBG does not name, it draws
// the terminal's own sixteen colours, which its theme sets for its
// background, as the palette's shades for a dark one may not suit it.
// NewScreen, which asks, draws the palette there.
func New(w io.Writer, getenv func(string) string) *Out {
	o := newOut(w, getenv)
	if o.Terminal && o.Color && !backgroundNamed(getenv) {
		o.Profile = ANSI
	}
	return o
}

// newOut is the Out for w as Decide draws it, its width and height the
// terminal's.
func newOut(w io.Writer, getenv func(string) string) *Out {
	terminal := feature.Terminal(w)
	d := Decide(terminal, getenv)
	o := d.On(w)
	o.Terminal = terminal
	if n, err := strconv.Atoi(strings.TrimSpace(getenv("COLUMNS"))); err == nil && n >= 20 {
		o.Width = n
	}
	if f, ok := w.(*os.File); ok && terminal {
		if cols, rows, err := term.GetSize(int(f.Fd())); err == nil {
			if cols >= 20 {
				o.Width = cols
			}
			o.Rows = rows
		}
	}
	return o
}

// Decide says whether to colour a writer, terminal or not, in which
// colours, whether to draw emoji on it and whether to redraw on it, under
// the environment getenv reads. Redrawing needs a terminal that is not
// dumb, and no colour switch turns it off. The background is light when
// COLORFGBG says so.
func Decide(terminal bool, getenv func(string) string) Decision {
	d := Decision{
		Color: colorFor(terminal, getenv),
		Live:  terminal && getenv("TERM") != "dumb",
	}
	d.Emoji = emojiFor(terminal, d.Color, getenv)
	if d.Color {
		d.Profile = profileFor(getenv)
		d.Light = lightFor(getenv)
	}
	return d
}

func colorFor(terminal bool, getenv func(string) string) bool {
	if getenv("NO_COLOR") != "" {
		return false
	}
	if force := strings.ToLower(strings.TrimSpace(getenv("FORCE_COLOR"))); force != "" {
		return force != "0" && force != "false"
	}
	return terminal && getenv("TERM") != "dumb" && strings.TrimSpace(getenv("CLICOLOR")) != "0"
}

const (
	esc   = "\x1b["
	reset = esc + "0m"
	bold  = esc + "1m"
	faint = esc + "2m"
	rev   = esc + "7m"
)

func (o *Out) style(code, s string) string {
	if !o.Color || s == "" || code == "" {
		return s
	}
	return code + s + reset
}

// Paint draws s in the palette's colour for r.
func (o *Out) Paint(r Role, s string) string { return o.style(o.sgr(r), s) }

// Bold draws s bold.
func (o *Out) Bold(s string) string { return o.style(bold, s) }

// Faint draws s as secondary text: in the palette's grey, or faint on a
// terminal of sixteen colours.
func (o *Out) Faint(s string) string { return o.Paint(Secondary, s) }

// Reverse draws s in reverse video, as a search's match is drawn.
func (o *Out) Reverse(s string) string { return o.style(rev, s) }

// Command draws s as something a person can type: underlined as well in
// the palette, so it is not told by colour alone.
func (o *Out) Command(s string) string {
	if o.Profile == ANSI {
		return o.Paint(Active, s)
	}
	return o.style(esc+"4;"+strings.TrimPrefix(o.sgr(Active), esc), s)
}

func (o *Out) write(lines []string) {
	if len(lines) == 0 {
		return
	}
	io.WriteString(o.W, strings.Join(lines, "\n")+"\n")
}

// Line writes s as it is, and a newline.
func (o *Out) Line(s string) { o.write([]string{s}) }

// Error writes "looprail: msg". On a terminal msg is wrapped beside the
// prefix; elsewhere it stays on the prefix's line, however long.
func (o *Out) Error(msg string) {
	o.message(o.EmojiOf(Fail)+o.Paint(Failure, "looprail:")+" ", strings.TrimRight(msg, "\n"), Wrap, plain)
}

// Warning writes "looprail: warning: msg", laid out as Error lays out msg.
func (o *Out) Warning(msg string) {
	o.message(o.EmojiOf(Notice)+"looprail: "+o.Paint(Attention, "warning:")+" ", strings.TrimRight(msg, "\n"), Wrap, plain)
}

// Usage writes "looprail: usage: line", the line never broken. On a
// terminal too narrow for it beside the prefix, it goes under the prefix.
func (o *Out) Usage(line string) {
	o.message("looprail: usage: ", strings.TrimRight(line, "\n"), func(s string, _ int) []string {
		return []string{o.Command(s)}
	}, o.Command)
}

// message writes msg after prefix. Off a terminal each of msg's own lines is
// kept whole, the first on the prefix's line, so a pipe or a log holds
// "prefix msg" as it was written.
func (o *Out) message(prefix, msg string, lay func(string, int) []string, draw func(string) string) {
	col := Width(prefix)
	if o.Terminal {
		o.write(o.hang(prefix, col, 0, msg, lay))
		return
	}
	lines := strings.Split(msg, "\n")
	pad := strings.Repeat(" ", col)
	for i, l := range lines {
		if i == 0 {
			lines[i] = prefix + draw(l)
			continue
		}
		lines[i] = pad + draw(l)
	}
	o.write(lines)
}

// Look is how o draws, as a Decision, for an Out on another writer.
func (o *Out) Look() Decision {
	return Decision{Color: o.Color, Live: o.Live, Emoji: o.Emoji, Profile: o.Profile, Light: o.Light}
}
