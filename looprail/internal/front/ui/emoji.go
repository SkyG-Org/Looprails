package ui

import "strings"

// Symbol is a mark in its three forms: the emoji drawn when the Out draws
// emoji, the glyph drawn in colour, and the ASCII it reads as when plain.
// A Symbol with no emoji draws its glyph, and one with no glyph its plain
// form.
type Symbol struct {
	Emoji, Glyph, Plain string
}

// The symbols. Each emoji is one code point drawn as an emoji by default,
// two columns wide, with no variation selector, joiner or skin tone.
var (
	Pass  = Symbol{Emoji: "✅", Glyph: "✓", Plain: "ok"}
	Fail  = Symbol{Emoji: "❌", Glyph: "✗", Plain: "FAIL"}
	Skip  = Symbol{Emoji: "⏩", Glyph: "○", Plain: "-"}
	Newer = Symbol{Emoji: "🆙", Glyph: "↑", Plain: "new"}
	Arrow = Symbol{Glyph: "→", Plain: "->"}
	Dot   = Symbol{Glyph: "·", Plain: "-"}
	// Idea marks a hint: a command to run next.
	Idea = Symbol{Emoji: "💡", Glyph: "→", Plain: "->"}
	// Notice marks a warning.
	Notice = Symbol{Emoji: "❗", Glyph: "!", Plain: "!"}
	// Running is a step or a run that goes, and the server being signed
	// in to.
	Running = Symbol{Emoji: "⏳", Glyph: "●", Plain: ".."}
	// Needs is what waits on a person: a step that asks, a request.
	Needs = Symbol{Emoji: "🔔", Glyph: "●", Plain: "??"}
	// NotStarted is a step that has not started, the next server of a
	// sign-in.
	NotStarted = Symbol{Emoji: "⚪", Glyph: "·", Plain: "  "}
	// OnHold is a wait step that waits, a paused run, an unfinished run.
	OnHold = Symbol{Emoji: "💤", Plain: "~~"}
	// Starting is a run that starts.
	Starting = Symbol{Emoji: "🚀"}
	// Watcher is the operator.
	Watcher = Symbol{Emoji: "🔭"}
	// Party is a run that passed.
	Party = Symbol{Emoji: "🎉"}
	// Key is a sign-in.
	Key = Symbol{Emoji: "🔑"}
	// Stop is what cannot be undone.
	Stop = Symbol{Emoji: "🛑"}
)

// kindEmoji is the emoji of each kind of step, by the kind the looprail
// file names.
var kindEmoji = map[string]string{
	"agent":          "🤖",
	"shell":          "🐚",
	"agent-gate":     "🚦",
	"shell-gate":     "🚦",
	"decision-model": "🧠",
	"human":          "👤",
	"api":            "🌐",
	"mcp":            "🔌",
	"looprail":       "🔁",
	"wait":           "⏰",
	"script":         "📜",
	"script-gate":    "🚦",
}

// vocabulary is every emoji the symbols and the kinds draw.
var vocabulary = func() map[rune]bool {
	set := map[rune]bool{}
	for _, s := range []Symbol{Pass, Fail, Skip, Newer, Idea, Notice, Running, Needs, NotStarted, OnHold, Starting, Watcher, Party, Key, Stop} {
		for _, r := range s.Emoji {
			set[r] = true
		}
	}
	for _, e := range kindEmoji {
		for _, r := range e {
			set[r] = true
		}
	}
	return set
}()

// IsEmoji says whether r is one of the emoji looprail draws, as a symbol
// or a step's kind.
func IsEmoji(r rune) bool { return vocabulary[r] }

// KindEmoji is the emoji of a step of kind, or "" for a kind it does not
// know.
func KindEmoji(kind string) string { return kindEmoji[kind] }

// Sym is s as the Out draws it: its emoji when the Out draws emoji, its
// glyph in colour, else its plain form.
func (o *Out) Sym(s Symbol) string { return s.Pick(o.Emoji, o.Color) }

// Mark is s as the Out draws it, its glyph or plain form in r's colour:
// an emoji keeps its own colours.
func (o *Out) Mark(r Role, s Symbol) string {
	if o.Emoji && s.Emoji != "" {
		return s.Emoji
	}
	return o.Paint(r, o.Sym(s))
}

// Pick is s's emoji when emoji is set, its glyph when color is, else its
// plain form, each falling back to the next when s has none.
func (s Symbol) Pick(emoji, color bool) string {
	if emoji && s.Emoji != "" {
		return s.Emoji
	}
	if (emoji || color) && s.Glyph != "" {
		return s.Glyph
	}
	return s.Plain
}

// EmojiOf is s's emoji and a space when the Out draws emoji, else "":
// the emoji that goes before the word it never stands without.
func (o *Out) EmojiOf(s Symbol) string {
	if !o.Emoji || s.Emoji == "" {
		return ""
	}
	return s.Emoji + " "
}

// Kind is the emoji of a step of kind and a space when the Out draws
// emoji, three spaces for a kind with none, and "" without emoji.
func (o *Out) Kind(kind string) string { return KindMark(kind, o.Emoji) }

// KindMark is the emoji of a step of kind and a space, the three cells a
// step's row gives it, when emoji is set: three spaces for a kind with
// none. Without emoji it is "".
func KindMark(kind string, emoji bool) string {
	if !emoji {
		return ""
	}
	if e := kindEmoji[kind]; e != "" {
		return e + " "
	}
	return "   "
}

// EmojiSetting is tui.emoji as the config file in the home getenv names
// sets it: auto, on or off. The CLI sets it; with none it is auto.
var EmojiSetting func(getenv func(string) string) string

// EnvEmoji turns emoji on or off over tui.emoji: 1 or 0.
const EnvEmoji = "LOOPRAIL_EMOJI"

// emojiFor says whether to draw emoji on a writer, terminal or not and
// coloured or not, under the environment getenv reads. Only a terminal
// gets emoji. LOOPRAIL_EMOJI, then tui.emoji's on or off, decide; auto
// draws them on a coloured terminal whose TERM is not dumb or linux, under
// a UTF-8 locale.
func emojiFor(terminal, color bool, getenv func(string) string) bool {
	if !terminal {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(getenv(EnvEmoji))) {
	case "1", "on", "true", "yes":
		return true
	case "0", "off", "false", "no":
		return false
	}
	setting := "auto"
	if EmojiSetting != nil {
		setting = EmojiSetting(getenv)
	}
	switch setting {
	case "on":
		return true
	case "off":
		return false
	}
	switch getenv("TERM") {
	case "dumb", "linux":
		return false
	}
	return color && utf8Locale(getenv)
}

// utf8Locale says whether the locale getenv describes is UTF-8, as the
// first of LC_ALL, LC_CTYPE and LANG that is set names it.
func utf8Locale(getenv func(string) string) bool {
	for _, k := range []string{"LC_ALL", "LC_CTYPE", "LANG"} {
		if v := strings.ToLower(getenv(k)); v != "" {
			return strings.Contains(v, "utf-8") || strings.Contains(v, "utf8")
		}
	}
	return false
}
