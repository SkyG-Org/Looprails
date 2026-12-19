package tui

import (
	"cmp"
	"io"
	"os"
	"strings"
	"unicode/utf8"

	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
	"github.com/muesli/termenv"

	"github.com/SkyG-Org/Looprail/looprail/internal/feature"
	runmodel "github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/term"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
)

// The colours of the screen. Each is the output package's (ui) palette
// role, so the screen, looprail runs status and looprail doctor agree on
// what each colour means. Lipgloss picks each one's shade by the colour
// profile and the background it holds: decideLook sets them before the
// screen starts.
var (
	// textColor is the text itself: titles and labels.
	textColor = ui.Text.Lipgloss()
	// goodColor is ok: a step or a run that passed, a line a diff adds.
	goodColor = ui.Success.Lipgloss()
	// badColor is an error or a failure.
	badColor = ui.Failure.Lipgloss()
	// warnColor is what waits on a person: a request, a notice, a hit.
	warnColor = ui.Attention.Lipgloss()
	// commandColor is what a person can type or pick, and what is going
	// on: the running step, the chosen choice, the focused box, a diff's
	// hunk.
	commandColor = ui.Active.Lipgloss()
	// operatorColor is the mark of the operator's lines.
	operatorColor = ui.Operator.Lipgloss()
	// borderColor is the border of a box out of focus.
	borderColor = ui.Border.Lipgloss()
)

// colour says whether the screen and its Markdown are drawn in colour, and
// emoji whether its marks are drawn as emoji. Run and Follow set them from
// the output package's decision before the screen starts.
var (
	colour = true
	emoji  = false
)

// sym is the form of s the screen draws: its emoji with emoji, its glyph in
// colour, its plain form without, as the output package's Out.Sym picks.
func sym(s ui.Symbol) string { return s.Pick(emoji, colour) }

// emojiOf is s's emoji and a space with emoji, else "": the emoji that
// goes before a word.
func emojiOf(s ui.Symbol) string {
	if !emoji || s.Emoji == "" {
		return ""
	}
	return s.Emoji + " "
}

// stateEmoji is the emoji of a step's state and a space with emoji, else
// "": it goes before the state's word.
func stateEmoji(status string) string {
	if !emoji {
		return ""
	}
	return term.Mark(cmp.Or(status, runmodel.Pending), true) + " "
}

// kindMark is the emoji of a step of kind and a space with emoji, three
// cells, and "" without.
func kindMark(kind string) string { return ui.KindMark(kind, emoji) }

// decision is the output package's decision on how out is drawn, under the
// process's environment.
func decision(out io.Writer) ui.Decision {
	return ui.Decide(feature.Terminal(out), os.Getenv)
}

// decideColour has the output package decide whether out is drawn in
// colour, in which colours and with emoji, under the process's
// environment, and has lipgloss draw by it, on the background COLORFGBG
// names when it names one, dark as well as light.
func decideColour(out io.Writer) {
	d := decision(out)
	colour, emoji = d.Color, d.Emoji
	if !colour {
		lipgloss.SetColorProfile(termenv.Ascii)
	} else {
		lipgloss.SetColorProfile(d.Profile.Lipgloss())
	}
	if ui.BackgroundNamed(os.Getenv) {
		lipgloss.SetHasDarkBackground(!d.Light)
	}
	restyle()
}

// restyle sets the styles that differ by the colour profile: secondary
// text is the palette's grey, and faint only on sixteen colours, whose
// palette has no grey.
func restyle() {
	faint = lipgloss.NewStyle().Foreground(ui.Secondary.Lipgloss())
	if lipgloss.ColorProfile() == termenv.ANSI {
		faint = lipgloss.NewStyle().Faint(true)
	}
	markStyles[runmodel.Skipped] = faint
}

// selectedRow is line drawn as the selected row of a list, cut to width,
// its text whole in style. The line's own styles are dropped: a style
// around a line that holds resets marks it only up to the first. With
// emoji, each emoji of looprail's and the space after it stay out of the
// fill, wherever they stand in the row: an emoji is never drawn on a fill.
func selectedRow(line string, width int, style lipgloss.Style) string {
	text := ansi.Truncate(ansi.Strip(line), width, "")
	if !emoji {
		return style.Render(text)
	}
	var b strings.Builder
	start := 0
	for i, r := range text {
		if i < start || !ui.IsEmoji(r) {
			continue
		}
		if i > start {
			b.WriteString(style.Render(text[start:i]))
		}
		end := i + utf8.RuneLen(r)
		if strings.HasPrefix(text[end:], " ") {
			end++
		}
		b.WriteString(text[i:end])
		start = end
	}
	if start < len(text) {
		b.WriteString(style.Render(text[start:]))
	}
	return b.String()
}
