package tui

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/charmbracelet/bubbles/textinput"
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/glamour/styles"
	"github.com/charmbracelet/lipgloss"
	"github.com/muesli/termenv"

	runmodel "github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/term"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// lookUnder draws the screen in profile, on a dark or a light background
// and with or without emoji, and puts the look back once the test ends.
func lookUnder(t *testing.T, profile termenv.Profile, dark, withEmoji bool) {
	t.Helper()
	keptProfile, keptDark, keptColour, keptEmoji := lipgloss.ColorProfile(), lipgloss.HasDarkBackground(), colour, emoji
	t.Cleanup(func() {
		lipgloss.SetColorProfile(keptProfile)
		lipgloss.SetHasDarkBackground(keptDark)
		colour, emoji = keptColour, keptEmoji
		restyle()
	})
	lipgloss.SetColorProfile(profile)
	lipgloss.SetHasDarkBackground(dark)
	colour, emoji = profile != termenv.Ascii, withEmoji
	restyle()
}

// emojiRune is any emoji of the vocabulary, for the outputs that must hold
// none.
var emojiRune = regexp.MustCompile("[\u2600-\u27bf\u23e9-\u23fa\U0001F300-\U0001FAFF]")

// On a true-colour and a 256-colour terminal, dark and light, the run
// screen holds none of the ANSI-16 colours and no faint text; with emoji
// its marks and kinds are drawn, and every line of a frame of 100 by 30 or
// of 60 columns fits it, the boxes' borders lined up.
func TestTheScreenDrawsInThePalette(t *testing.T) {
	for _, size := range [][2]int{{100, 30}, {60, 30}} {
		r := replay(t, panes, liveEvents, tea.WindowSizeMsg{Width: size[0], Height: size[1]})
		for _, profile := range []termenv.Profile{termenv.TrueColor, termenv.ANSI256} {
			for _, dark := range []bool{true, false} {
				for _, withEmoji := range []bool{false, true} {
					lookUnder(t, profile, dark, withEmoji)
					screen := r.a.View()
					name := profileName(profile, dark, withEmoji, size[0])
					if code := ui.SixteenColours(screen); code != "" {
						t.Errorf("%s: the screen holds the ANSI-16 code %q:\n%s", name, code, plain(screen))
					}
					checkFits(t, name, screen, size[0], size[1])
					has := strings.Contains(plain(screen), "🤖") && strings.Contains(plain(screen), "🐚")
					if has != withEmoji {
						t.Errorf("%s: the steps' kinds are drawn: %v:\n%s", name, has, plain(screen))
					}
				}
			}
		}
	}
}

// With emoji, at 60 and at 100 columns, every line of the key sheet fits
// the width, and the sheet holds whole each state's, each kind's and each
// other symbol's emoji beside its word.
func TestTheKeySheetListsEveryEmojiAtSixtyColumns(t *testing.T) {
	want := []string{"🎉 the run passed", "🚀 starting", "🔭 the operator", "🔑 sign-in", "🛑 cannot be undone", "❗ notice"}
	for _, s := range []string{runmodel.Passed, runmodel.Running, runmodel.Failed, runmodel.Asking, runmodel.Pending, runmodel.Waiting, runmodel.Skipped} {
		want = append(want, term.Mark(s, true)+" "+stepWords[s])
	}
	for _, k := range spec.Kinds {
		name := strings.ReplaceAll(k, "-", " ")
		if strings.HasSuffix(k, "-gate") {
			name = "gate"
		}
		want = append(want, ui.KindEmoji(k)+" "+name)
	}
	for _, width := range []int{60, 100} {
		r := replay(t, panes, liveEvents, tea.WindowSizeMsg{Width: width, Height: 30})
		lookUnder(t, termenv.TrueColor, true, true)
		sheet := r.a.sheet(width)
		for _, l := range sheet {
			if w := lipgloss.Width(l); w > width {
				t.Errorf("%d columns: a line of the key sheet is %d cells: %q", width, w, plain(l))
			}
		}
		text := plain(strings.Join(sheet, "\n"))
		for _, w := range want {
			if !strings.Contains(text, w) {
				t.Errorf("%d columns: the key sheet does not hold %q:\n%s", width, w, text)
			}
		}
	}
}

func profileName(p termenv.Profile, dark, withEmoji bool, width int) string {
	name := map[termenv.Profile]string{termenv.TrueColor: "true colour", termenv.ANSI256: "256 colours"}[p]
	if !dark {
		name += ", light"
	}
	if withEmoji {
		name += ", emoji"
	}
	return fmt.Sprintf("%s, %d columns", name, width)
}

// checkFits says each line of screen fits width, the screen height, and
// the lines of each box are its width.
func checkFits(t *testing.T, name, screen string, width, height int) {
	t.Helper()
	lines := strings.Split(screen, "\n")
	if len(lines) > height {
		t.Errorf("%s: %d lines, more than %d", name, len(lines), height)
	}
	box := -1
	for _, l := range lines {
		w := lipgloss.Width(l)
		if w > width {
			t.Errorf("%s: a line of %d cells: %q", name, w, plain(l))
		}
		text := strings.TrimSpace(plain(l))
		switch {
		case strings.HasPrefix(text, "╭"):
			box = lipgloss.Width(text)
		case box >= 0 && (strings.HasPrefix(text, "│") || strings.HasPrefix(text, "╰")):
			if got := lipgloss.Width(text); got != box {
				t.Errorf("%s: a box's line is %d cells, its top %d:\n%s", name, got, box, plain(screen))
			}
			if strings.HasPrefix(text, "╰") {
				box = -1
			}
		}
	}
}

// The selected step is reversed whole, not up to the first of its own
// styles' resets; with emoji its state's and its kind's emoji stand out of
// the fill.
func TestTheSelectedRowIsHighlightedWhole(t *testing.T) {
	r := replay(t, panes, liveEvents)
	for _, withEmoji := range []bool{false, true} {
		lookUnder(t, termenv.TrueColor, true, withEmoji)
		st := r.a.st
		st.Focus = "steps"
		var p *stepsPane
		for _, s := range r.a.slots {
			if sp, ok := s.pane.(*stepsPane); ok {
				p = sp
			}
		}
		if p == nil {
			t.Fatal("no steps pane")
		}
		var row string
		for _, l := range strings.Split(p.View(&st, 100, 20), "\n") {
			if strings.Contains(l, "\x1b[7m") {
				row = l
			}
		}
		if row == "" {
			t.Fatalf("emoji=%v: no row is reversed", withEmoji)
		}
		// The row is fills, each up to its one reset, and between them, with
		// emoji, only emoji and the space after each: no text is left out.
		pieces := strings.Split(row, "\x1b[0m")
		if pieces[len(pieces)-1] != "" {
			t.Errorf("emoji=%v: the row ends after its fill: %q", withEmoji, row)
		}
		for _, piece := range pieces[:len(pieces)-1] {
			gap, filled, ok := strings.Cut(piece, "\x1b[7m")
			if !ok || strings.Contains(filled, "\x1b[") {
				t.Errorf("emoji=%v: the reverse ends before the row does: %q", withEmoji, row)
			}
			if bare := strings.TrimSpace(emojiRune.ReplaceAllString(gap, "")); bare != "" || !withEmoji && gap != "" {
				t.Errorf("emoji=%v: %q is out of the fill: %q", withEmoji, gap, row)
			}
		}
		if lead, _, _ := strings.Cut(row, "\x1b[7m"); withEmoji && emojiRune.FindString(lead) == "" {
			t.Errorf("the state's emoji is not before the fill: %q", row)
		}
	}
}

// A selected row of the trail, the requests or the operator keeps every
// emoji out of its fill, wherever it stands, and loses none of its text.
func TestASelectedRowDrawsNoEmojiOnItsFill(t *testing.T) {
	lookUnder(t, termenv.TrueColor, true, true)
	sgr := regexp.MustCompile(`\x1b\[[0-9;]*m`)
	for _, line := range []string{
		"✅ 🤖 build    passed",
		"    12:00:01  step   " + stateEmoji("passed") + "build passed",
		"> 🔔 Approve the plan",
		"  🔭 the operator looks at build",
		"    12:00:02  tool   ran 🤖 twice",
	} {
		for _, style := range []lipgloss.Style{cursorStyle, titleStyle, hitStyle} {
			row := selectedRow(line, 100, style)
			if plain(row) != line {
				t.Errorf("%q is drawn as %q", line, plain(row))
			}
			painted := false
			rest := row
			for rest != "" {
				loc := sgr.FindStringIndex(rest)
				text := rest
				if loc != nil {
					text = rest[:loc[0]]
				}
				if painted && emojiRune.MatchString(text) {
					t.Errorf("an emoji of %q is on the fill: %q", line, row)
				}
				if loc == nil {
					break
				}
				painted = rest[loc[0]:loc[1]] != "\x1b[0m"
				rest = rest[loc[1]:]
			}
		}
	}
}

// Each kind of step the file format has has an emoji, and a state's emoji
// takes the two cells of its mark, so the steps' columns do not move.
func TestEveryKindAndStateHasItsEmoji(t *testing.T) {
	for _, k := range spec.Kinds {
		if e := ui.KindEmoji(k); e == "" || lipgloss.Width(e) != 2 {
			t.Errorf("kind %s has the emoji %q", k, e)
		}
	}
	if ui.KindEmoji("no-such-kind") != "" {
		t.Error("an unknown kind has an emoji")
	}
	keptEmoji := emoji
	t.Cleanup(func() { emoji = keptEmoji })
	for status := range stepMarks {
		emoji = false
		off := mark(status)
		emoji = true
		on := mark(status)
		if lipgloss.Width(off) != 2 || lipgloss.Width(on) != 2 {
			t.Errorf("the marks of %q are %q and %q", status, off, on)
		}
	}
	for _, s := range []ui.Symbol{ui.Pass, ui.Fail, ui.Skip, ui.Newer, ui.Idea, ui.Notice, ui.Running, ui.Needs, ui.NotStarted, ui.OnHold, ui.Starting, ui.Watcher, ui.Party, ui.Key, ui.Stop} {
		if len([]rune(s.Emoji)) != 1 || lipgloss.Width(s.Emoji) != 2 {
			t.Errorf("%q is not one code point two cells wide", s.Emoji)
		}
	}
}

// The print fallback draws no emoji, whatever the screen's look.
func TestThePrintFallbackDrawsNoEmoji(t *testing.T) {
	lookUnder(t, termenv.TrueColor, true, true)
	b, err := os.ReadFile(liveEvents)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, rundir.EventsFile), b, 0o644); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := Print(t.Context(), dir, &out); err != nil {
		t.Fatal(err)
	}
	if e := emojiRune.FindString(out.String()); e != "" || strings.Contains(out.String(), "\x1b[") {
		t.Errorf("the print fallback holds %q:\n%s", e, out.String())
	}
}

// A writer that is no terminal gets no emoji, even when LOOPRAIL_EMOJI asks
// for them, and NO_COLOR leaves the screen plain without them.
func TestEmojiOnlyOnATerminal(t *testing.T) {
	keptEmoji := emoji
	t.Cleanup(func() { emoji = keptEmoji })
	t.Setenv("LANG", "en_GB.UTF-8")
	t.Setenv("LOOPRAIL_EMOJI", "1")
	decideColourUnder(t, map[string]string{"FORCE_COLOR": "1"})
	if emoji {
		t.Error("a writer that is no terminal gets emoji")
	}
	t.Setenv("LOOPRAIL_EMOJI", "")
	decideColourUnder(t, map[string]string{"NO_COLOR": "1"})
	if emoji || colour {
		t.Errorf("under NO_COLOR emoji=%v colour=%v", emoji, colour)
	}
}

// On a light background a question's Markdown is drawn in glamour's light
// style, so its text is dark, and the inputs form paints no line of its
// own, as textarea's default paints the cursor's line black.
func TestALightTerminalGetsDarkText(t *testing.T) {
	lookUnder(t, termenv.TrueColor, false, false)
	if got := markdownStyle(); got != styles.LightStyle {
		t.Errorf("on a light background the Markdown style is %s", got)
	}
	lookUnder(t, termenv.TrueColor, true, false)
	if got := markdownStyle(); got != styles.DarkStyle {
		t.Errorf("on a dark background the Markdown style is %s", got)
	}
	focused, blurred := areaStyles()
	for _, s := range []lipgloss.Style{focused.CursorLine, blurred.CursorLine, focused.Text, focused.Base} {
		if _, none := s.GetBackground().(lipgloss.NoColor); !none {
			t.Errorf("a line of the form has the background %v", s.GetBackground())
		}
	}
	if got := focused.CursorLine.Render("x"); strings.Contains(got, "\x1b[4") {
		t.Errorf("the cursor's line paints a background: %q", got)
	}
}

// Running is the active colour at the end of a run, as on the screen, and
// with emoji each step has its state's emoji and its kind's.
func TestTheEndListsTheStepsWithTheirEmoji(t *testing.T) {
	run := replay(t, panes, liveEvents).a.st.Run
	o := &ui.Out{Color: true, Emoji: true, Profile: ui.TrueColor}
	lines := strings.Join(endSteps(run, o), "\n")
	if code := ui.SixteenColours(lines); code != "" {
		t.Errorf("the end holds the ANSI-16 code %q", code)
	}
	if !strings.Contains(lines, "🐚") || emojiRune.FindString(plain(lines)) == "" {
		t.Errorf("the end's steps have no emoji:\n%s", plain(lines))
	}
	banner := banner(o, robotCodes(termenv.TrueColor))
	if !strings.Contains(strings.Join(banner, "\n"), "🎉") {
		t.Errorf("the banner has no 🎉:\n%s", strings.Join(banner, "\n"))
	}
	right := -1
	for _, l := range banner[:4] {
		w := lipgloss.Width(l)
		if right >= 0 && w != right {
			t.Errorf("the banner's box is not lined up:\n%s", plain(strings.Join(banner, "\n")))
		}
		right = w
	}
}

// An empty input draws its placeholder in the palette's secondary grey,
// dark and light: the operator's question line, a cap of the confirmation
// and a typed input of the form, not textinput's fixed grey 240.
func TestAnEmptyInputsPlaceholderIsInThePalette(t *testing.T) {
	for _, profile := range []termenv.Profile{termenv.TrueColor, termenv.ANSI256} {
		for _, dark := range []bool{true, false} {
			lookUnder(t, profile, dark, false)
			name := profileName(profile, dark, false, 0)
			want := lipgloss.NewStyle().Foreground(ui.Secondary.Lipgloss()).Inline(true)
			number := newField(events.Field{Name: "n", Default: 3.5, Schema: map[string]any{"type": "number"}})
			if number.line == nil {
				t.Fatalf("%s: a number is not typed on one line", name)
			}
			for _, in := range []*textinput.Model{&newOpPane().(*opPane).input, newLimit(events.ConfirmLimit{}, ""), number.line} {
				rest := in.Placeholder[1:]
				if view := in.View(); !strings.Contains(view, want.Render(rest)) {
					t.Errorf("%s: the placeholder %q is not in the secondary grey: %q", name, in.Placeholder, view)
				}
			}
		}
	}
}
