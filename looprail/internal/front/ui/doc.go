// Package ui is how the CLI draws what a person reads: whether to colour, how
// wide to draw, the palette, the symbols and the helpers that lay out a
// command's output. It is the only package of the CLI that holds an escape
// sequence, and it imports nothing of internal/cli, internal/run/ or
// internal/front/tui, which its TestImportsNoCaller holds.
//
// # The decision
//
// New makes an Out for a writer from an environment lookup the caller
// passes, such as environ.get, and never reads the process's own. Decide
// holds the rules, in order:
//
//   - NO_COLOR set and not empty: plain. An empty NO_COLOR counts as
//     unset, as no-color.org says.
//   - FORCE_COLOR set: colour, unless it is 0 or false, which is plain.
//   - A writer that is no person's terminal, /dev/null included: plain.
//   - TERM=dumb: plain.
//   - CLICOLOR=0: plain.
//   - Otherwise colour.
//
// A coloured Out draws in a Profile: TrueColor under FORCE_COLOR=3,
// COLORTERM=truecolor or a TERM or TERM_PROGRAM that names true colour,
// such as TERM=xterm-kitty, ANSI256 under FORCE_COLOR=2 or a TERM that
// names 256 colours, and ANSI otherwise. Light says its background is
// light, as COLORFGBG names it, and BackgroundNamed whether COLORFGBG
// names one. Decide and NewScreen keep the profile they find. New, for a
// command that prints and exits, never asks the terminal: when COLORFGBG
// does not name the background it draws ANSI, the terminal's own sixteen
// colours, whatever the profile, on or off a terminal. NewScreen, for the
// full screens, asks, through LightBackground, before they start, and only
// when COLORFGBG names no background; a terminal that gives no answer is
// dark.
//
// An Out draws emoji only on a terminal. LOOPRAIL_EMOJI=1 or 0 decides,
// then tui.emoji's on or off, as EmojiSetting reads it; auto draws them
// when the Out colours, TERM is not dumb or linux, and the first of LC_ALL,
// LC_CTYPE and LANG that is set names UTF-8. Emoji are apart from colour:
// LOOPRAIL_EMOJI=1 draws them under NO_COLOR.
//
// An Out is live, and may move the cursor, when its writer is a terminal
// whose TERM is not dumb. Colour is apart from it: NO_COLOR, CLICOLOR=0 and
// FORCE_COLOR=0 leave a terminal live, and FORCE_COLOR makes no other writer
// live. Its Width is the terminal's columns, else COLUMNS, else 80, and its
// Rows the terminal's rows, else 0. A test builds an Out by hand:
// Out{W: &buf, Terminal: true, Color: true, Live: true, Width: 80, Rows: 24},
// whose zero Profile is ANSI.
//
// Plain output has the same lines as coloured output, without a colour
// escape and with ASCII symbols, which can be wider: a check's marker fills
// four columns against the glyph's one, an arrow is "->" against "→", and
// Cut ends a line with "..." against "…". So a plain line can be wider and
// wrap at another space. A plain Out that is live still moves the cursor in
// a Region.
//
// # The palette
//
// The colour-vision-safe palette, a shade of each Role for a dark and a
// light background, with a 256-colour fallback, and the ANSI-16 colour a
// terminal of sixteen colours draws instead, which its theme sets. Paint a
// string with Out.Paint, Out.Bold, Out.Faint or Out.Command. Each Role
// gives its lipgloss colour with Role.Lipgloss, for the TUIs, and
// SixteenColours finds an ANSI-16 code a drawing in the palette must not
// hold.
//
//   - Bold: headings, titles and table headers.
//   - Text: the text itself, the terminal's own on sixteen colours.
//   - Secondary, as Out.Faint draws it: labels, details and notes, a fixed
//     grey, and faint on sixteen colours.
//   - Active (cyan): what a person can type, as Out.Command draws it,
//     underlined too in the palette; what is going on, and news.
//   - Success (green): ok.
//   - Failure (red): an error or a failure, bold too in the palette.
//   - Attention (yellow): what waits on a person, and the warning: prefix.
//   - Operator (magenta): the operator's lines.
//   - Border: a box out of focus, the terminal's own on sixteen colours.
//
// # The symbols
//
// Out.Sym gives a Symbol's emoji when the Out draws emoji, its glyph when
// it colours, else its plain form. Out.Mark draws the glyph in a Role's
// colour, and the emoji in its own. KindEmoji is the emoji of a step's
// kind, and Out.Kind it and a space, three cells.
//
//	Pass        ✅  ✓  ok
//	Fail        ❌  ✗  FAIL
//	Skip        ⏩  ○  -
//	Newer       🆙  ↑  new
//	Idea        💡  →  ->
//	Notice      ❗  !  !
//	Running     ⏳  ●  ..
//	Needs       🔔  ●  ??
//	NotStarted  ⚪  ·
//	OnHold      💤     ~~
//	Arrow           →  ->
//	Dot             ·  -
//
// Starting 🚀, Watcher 🔭, Party 🎉, Key 🔑 and Stop 🛑 have only an
// emoji, which Out.EmojiOf draws with a space before the word it never
// stands without. Error starts with ❌ and Warning with ❗ when the Out
// draws emoji.
//
// A check line marks its State, OK, Failed, Skipped or Outdated, with Pass,
// Fail, Skip or Newer. An Outdated line reads old when plain, as in
// "old  global  /home/you  3 files differ", so it does not read as a new
// install. A plain marker fills four columns, so the names of a block line
// up. An emoji marker fills two.
//
// # The helpers
//
// Each writes whole lines to the Out's writer, and no line wider than Width
// unless one word, command or name is wider on its own. Wrapping breaks only
// at spaces, so it never splits a --flag, and a command marked as one is
// never broken across lines.
//
//   - Title(command, context): "looprail <command> · context", cut to fit.
//   - Heading(title): a bold section heading with no colon. Its body is
//     indented two spaces, as KeyValues, Table, Checks and Text(2, ...) draw.
//   - Text(indent, text): prose wrapped to the width. A span in backticks is
//     a command: drawn in Command, kept on one line, backticks dropped.
//   - KeyValues(kvs...): "  key  value", one aligned faint label column,
//     values wrapped beside it and kept literal.
//   - Terms(kvs...): "  term  text", the terms drawn as given in one
//     aligned column, as a help's flags or a group of commands, and each
//     text wrapped beside its term and kept literal.
//   - Table(t): bold upper-case headers indented two spaces. When the table
//     is too wide, the columns with the highest Drop go first, a faint note
//     names them, and then the widest column's cells are cut.
//   - Checks(checks...): "  ✓ name  detail", the names aligned and the
//     detail faint and wrapped beside them. CheckLines gives one check's
//     lines for a live region.
//   - Hints(hints...): "→ command  reason", the commands aligned and never
//     broken, the reasons wrapped beside them.
//   - Error(msg), Warning(msg), Usage(line): "looprail: msg",
//     "looprail: warning: msg" and "looprail: usage: line" to the Out's
//     writer, the usage line drawn as a command and never broken. On a
//     terminal the message is wrapped beside its prefix, or goes under it
//     when a word is too wide. Off a terminal, as in a pipe or a log, each
//     line of the message is kept whole, the first on its prefix's line.
//   - Line(s): s as it is, and a newline.
//   - Region: a live block that hides the cursor, redraws its last lines
//     with Draw, clears the screen with Screen, and ends with Done, which
//     leaves the final lines and shows the cursor. Close shows the cursor
//     again and leaves the frame as it is, for a caller that drew with
//     Draw or Screen and ends without Done; a second Close writes nothing.
//     Draw and Screen keep a
//     frame below the Out's Rows: a taller one keeps its first lines and
//     ends with "… N more lines" ("... N more lines" plain). ScreenKeep
//     draws a screen of three parts and keeps its middle one whole, never
//     cut to the width, and cuts the others' lines to the width, so each
//     takes one row: the last part goes first, then the first part's last
//     lines. A middle part taller than the screen keeps its first
//     lines and a note of how many it leaves out, or the start of a first
//     line that alone is too tall, so the screen never scrolls. Height
//     counts the rows lines take whole, and Fits
//     says whether lines drawn whole fit the screen. On
//     an Out that is not live, Draw, Screen and ScreenKeep write nothing
//     and Done writes the final lines.
//
// Wrap, Width and Out.Cut are the measures the helpers use: Wrap breaks
// text at spaces. Width counts the columns a terminal gives a line, without
// its escapes and two for a wide rune, such as a CJK one or an emoji. Cut
// shortens a line to that many columns, ending it with … or, plain, "...".
// Check details and hint reasons take the backtick markup of Text; titles,
// values and table cells are drawn as given.
package ui
