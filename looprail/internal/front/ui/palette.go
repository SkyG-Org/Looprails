package ui

import (
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/charmbracelet/lipgloss"
	"github.com/muesli/termenv"
)

// Role is what a colour of the palette marks.
type Role uint8

// The roles of the palette.
const (
	// Text is the text itself: headings and titles.
	Text Role = iota
	// Secondary is text that matters less: labels, details and notes.
	Secondary
	// Success is ok: a step, a run or a check that passed.
	Success
	// Failure is an error or a failure, drawn bold as well.
	Failure
	// Attention is what waits on a person: a request, a warning, a hit.
	Attention
	// Active is what a person can type or pick, and what is going on: a
	// command, the running step, the focused box, news.
	Active
	// Operator marks the operator's lines.
	Operator
	// Border is the border of a box out of focus.
	Border
)

// Profile is the colours a terminal shows. The zero Profile is ANSI, so an
// Out built by hand draws in the terminal's own sixteen colours.
type Profile uint8

const (
	// ANSI is a terminal of sixteen colours: each role is drawn in the
	// ANSI colour its theme sets, and secondary text faint.
	ANSI Profile = iota
	// ANSI256 draws the palette's 256-colour fallbacks.
	ANSI256
	// TrueColor draws the palette itself.
	TrueColor
)

// shade is a role's colour on a dark and a light background: as
// #rrggbb, as a colour of the 256, and as an ANSI-16 colour. An empty one
// leaves the terminal's own colour.
type shade struct {
	dark, light       string
	dark256, light256 string
	ansi              string
}

// palette is the colour-vision-safe, high-contrast palette: its passed
// and failed are blue-green and vermilion, which protan and deutan eyes
// tell apart, and secondary text is a fixed grey, not faint.
var palette = [...]shade{
	Text:      {dark: "#f2f4f8", light: "#14181d"},
	Secondary: {dark: "#aab2bf", light: "#4a525c", dark256: "249", light256: "240"},
	Success:   {dark: "#35d0a3", light: "#006b53", dark256: "43", light256: "29", ansi: "2"},
	Failure:   {dark: "#ff8f5e", light: "#ad4300", dark256: "209", light256: "130", ansi: "1"},
	Attention: {dark: "#f0e442", light: "#705400", dark256: "227", light256: "94", ansi: "3"},
	Active:    {dark: "#6cc4f5", light: "#00598f", dark256: "81", light256: "25", ansi: "6"},
	Operator:  {dark: "#e79ac6", light: "#8a2f66", dark256: "175", light256: "89", ansi: "5"},
	Border:    {dark: "#8b93a1", light: "#6b7480", dark256: "246", light256: "243"},
}

// Lipgloss is r for a lipgloss style: lipgloss picks its shade by the
// colour profile and the background it holds. On sixteen colours Text,
// Secondary and Border leave the terminal's foreground.
func (r Role) Lipgloss() lipgloss.TerminalColor {
	s := palette[r]
	return lipgloss.CompleteAdaptiveColor{
		Dark:  lipgloss.CompleteColor{TrueColor: s.dark, ANSI256: s.dark256, ANSI: s.ansi},
		Light: lipgloss.CompleteColor{TrueColor: s.light, ANSI256: s.light256, ANSI: s.ansi},
	}
}

// sgr is the escape that opens a drawing in r on the Out's profile and
// background, or "" when r leaves the terminal's own colour.
func (o *Out) sgr(r Role) string {
	s := palette[r]
	switch o.Profile {
	case TrueColor:
		hex := s.dark
		if o.Light {
			hex = s.light
		}
		return esc + weight(r) + "38;2;" + rgb(hex) + "m"
	case ANSI256:
		n := s.dark256
		if o.Light {
			n = s.light256
		}
		if n == "" {
			return ""
		}
		return esc + weight(r) + "38;5;" + n + "m"
	}
	switch {
	case r == Secondary:
		return faint
	case s.ansi == "":
		return ""
	}
	n, _ := strconv.Atoi(s.ansi)
	return esc + strconv.Itoa(30+n) + "m"
}

// weight is the attribute a role takes beside its colour in the palette:
// a failure is bold as well as coloured, so it is not told by colour
// alone.
func weight(r Role) string {
	if r == Failure {
		return "1;"
	}
	return ""
}

// rgb is #rrggbb as r;g;b.
func rgb(hex string) string {
	v, _ := strconv.ParseUint(strings.TrimPrefix(hex, "#"), 16, 32)
	return strconv.Itoa(int(v>>16&0xff)) + ";" + strconv.Itoa(int(v>>8&0xff)) + ";" + strconv.Itoa(int(v&0xff))
}

// profileFor is the colours the terminal getenv describes shows:
// FORCE_COLOR=3 or 2 asks for true colour or 256, COLORTERM says true
// colour, and TERM and TERM_PROGRAM name the terminal. TERM names a
// true-colour terminal on its own, as over ssh, which does not forward
// COLORTERM.
func profileFor(getenv func(string) string) Profile {
	switch strings.TrimSpace(getenv("FORCE_COLOR")) {
	case "3":
		return TrueColor
	case "2":
		return ANSI256
	}
	switch strings.ToLower(strings.TrimSpace(getenv("COLORTERM"))) {
	case "truecolor", "24bit":
		return TrueColor
	}
	term := strings.ToLower(getenv("TERM"))
	switch term {
	case "alacritty", "contour", "foot", "rio", "wezterm", "xterm-ghostty", "xterm-kitty":
		return TrueColor
	}
	switch {
	case strings.Contains(term, "truecolor"), strings.Contains(term, "24bit"), strings.Contains(term, "direct"):
		return TrueColor
	case strings.Contains(term, "256"):
		return ANSI256
	}
	switch getenv("TERM_PROGRAM") {
	case "iTerm.app", "WezTerm", "vscode", "ghostty":
		return TrueColor
	case "Apple_Terminal":
		return ANSI256
	}
	return ANSI
}

// colorFGBG is the background colour COLORFGBG, which getenv reads, names,
// and whether it names one.
func colorFGBG(getenv func(string) string) (int, bool) {
	v := strings.TrimSpace(getenv("COLORFGBG"))
	bg, err := strconv.Atoi(v[strings.LastIndex(v, ";")+1:])
	return bg, err == nil
}

// lightFor says whether COLORFGBG, which getenv reads, names a light
// background.
func lightFor(getenv func(string) string) bool {
	bg, ok := colorFGBG(getenv)
	return ok && (bg == 7 || bg > 8)
}

// BackgroundNamed says whether COLORFGBG, which getenv reads, names the
// background.
func BackgroundNamed(getenv func(string) string) bool {
	_, ok := colorFGBG(getenv)
	return ok
}

var (
	asked     sync.Once
	lightTerm bool
)

// LightBackground says whether the terminal f has a light background. It
// asks the terminal once a process, and waits for its answer up to
// termenv's OSCTimeout on a terminal that never answers; a terminal that
// gives no background is dark. Only a screen asks, before it starts, and
// only when COLORFGBG names no background: a command never asks, and draws
// the terminal's own sixteen colours when COLORFGBG names none, as New does.
func LightBackground(f *os.File) bool {
	asked.Do(func() { lightTerm = !termenv.NewOutput(f).HasDarkBackground() })
	return lightTerm
}

// Lipgloss is p as lipgloss's colour profile.
func (p Profile) Lipgloss() termenv.Profile {
	switch p {
	case TrueColor:
		return termenv.TrueColor
	case ANSI256:
		return termenv.ANSI256
	}
	return termenv.ANSI
}

var sgrCode = regexp.MustCompile(`\x1b\[([0-9;]*)m`)

// SixteenColours is the first SGR parameter in s that draws an ANSI-16
// foreground or background colour, or faint text, or "" when s holds none:
// what a drawing in the palette must not hold.
func SixteenColours(s string) string {
	for _, m := range sgrCode.FindAllStringSubmatch(s, -1) {
		params := strings.Split(m[1], ";")
		for i := 0; i < len(params); i++ {
			n, _ := strconv.Atoi(params[i])
			switch {
			case n == 38 || n == 48:
				if i+1 < len(params) && params[i+1] == "2" {
					i += 4
				} else {
					i += 2
				}
			case n == 2, n >= 30 && n <= 37, n >= 40 && n <= 47, n >= 90 && n <= 97, n >= 100 && n <= 107:
				return m[0]
			}
		}
	}
	return ""
}

// NewScreen is the Out for a full-screen program on the terminal f, as New
// makes it, but in the palette on the background the terminal answers when
// COLORFGBG names none. A screen may ask, as it takes the terminal anyway;
// a command that draws no screen never does.
func NewScreen(f *os.File, getenv func(string) string) *Out {
	o := newOut(f, getenv)
	if o.Terminal && o.Color && o.Profile != ANSI && !BackgroundNamed(getenv) {
		o.Light = LightBackground(f)
	}
	return o
}
