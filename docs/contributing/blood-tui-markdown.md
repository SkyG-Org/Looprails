# The Markdown walker

This page covers `blood/internal/front/tui/markdown.blood`, gap 4 of [The terminal UI on pkg/tui](blood-tui.md): how the screen draws the Markdown of a brief, an operator's answer, a question and a failure. [Blood's Markdown beside Go's](blood-markdown.md) covers `looprail.mdx`, which it reads with.

## How a pane calls it

Go's `Markdown(text, width)` returns a string of lines with escapes in them. The walker returns the same lines as values, so a pane can count, scroll and indent them before it declares them.

| Call | Gives |
| ---- | ----- |
| `markdown(text, width, marks)` | The lines Go draws, as a `Vec<MdLine>`. `width` is the pane's, at least 20, and each line but a blank one starts with two spaces, as in Go |
| `md_marks(v)` | Whether the frame has no colour. Then emphasis keeps its `*`, a heading its `#` and code its backticks, as Go's plain look does under `NO_COLOR` |
| `md_line_view(v, line)` | Declares one line as a `v.rich` of its spans. A blank line takes its row |
| `markdown_view(v, text, width)` | Declares all the lines, one row each, drawn anew on each call |
| `md_kept()`, `MdKept.keep(text, width, marks)` | The lines a pane keeps in `MdKept.lines`. `keep` draws again only when the text, the width or the look changed, and says whether it did |
| `md_style(theme, ink)` | The `tui.Style` of an `MdInk` under the frame's theme |
| `md_text(lines)`, `MdLine.text()` | The text a screen with no colour shows |

- An `MdLine` holds `spans`, each an `MdSpan { text, ink }`. The text is cleaned: it holds no control character and no escape.
- A pane keeps its lines in an `MdKept`, as Go's detail keeps `p.brief.drawn`. Go's process-wide cache of 128 drawings has no Blood form, since Blood keeps no mutable global.
- Drawing a 200 KB brief takes about 55 ms, so a pane that drew it on every key would lag. Drawing 40 kept lines takes under 1 ms, and a short question about 0.02 ms.
- TU4's detail and TU5's operator pane put the lines in a `VList` and indent them, as Go's do with the string. TU6's ask, requests and failure box declare them in the dock with `md_line_view`.
- The inks: headings and link texts bold in the accent ink, code in the warning ink, code blocks and addresses faint, an address underlined. Rules, a quote's bar and a table's header rule take the border's colour. The theme's light and dark modes stand for Go's light and dark looks.

## What it keeps of Go's

- The walk follows `markdown.go` block for block: blank lines between blocks, a tight list's items with none, a loose one's with one, the `•` and numbered marks, quotes behind a bar, a rule eight cells at most, and tables in padded columns while they fit, else each row wrapped.
- It wraps with `ui.tokens.next_wrapped_line`, the break `tui` itself wraps with: at spaces, and inside a word wider than the line after the last cluster that fits. Go's x/ansi `Wrap` also breaks after a hyphen, and lets a run of hyphens reach past the pane.
- A code line, and a line of raw HTML, is cut at any cluster, its tabs four spaces, as Go's `Hardwrap` cuts code. That cut is ours, 15 lines: `ui.tokens` breaks only at spaces. Go draws raw HTML whole, so the pane hid the end of a long line.
- Cells are counted per grapheme cluster with `std.text.cluster_at`, so a wide character takes two and a combining mark none. No line is cut inside a cluster, so no slice of a `str` falls inside a character.
- A link is drawn as Go draws it: its text, a space, and its address faint. No link becomes an OSC 8 hyperlink, so no address from a run reaches the terminal as one. In the plain look an address its text repeats is left out.
- Go's colour look compares a link's styled text with its address, which never match. So `[http://x](http://x)` shows the address twice in colour, in Go and in Blood alike.
- Go's table counts its separator ` │ ` as five cells where it draws three, so a table falls back to wrapped rows a little early. The walker counts the same, so the same tables fall back.

## Untrusted text

A brief, an answer or a question comes from a run, and may hold escape sequences and control characters.

- The source goes through `terminal.push_sanitized` before `md` reads it, its line ends and tabs kept. That takes an escape sequence out whole, so no `[2J` is left to show.
- Each span is cleaned again after, as the steps pane's `clean` does, since a reference such as `&#27;` decodes to an escape.
- A carriage return ends a line before the source is cleaned, as CommonMark reads it, since `push_sanitized` drops it and would join the lines.
- `hostile text in Markdown draws no control byte and no escape` draws six payloads through 18 constructs, both looks, in colour and without. They hold every C0 and C1 control, raw and as references, CSI, OSC, DCS, APC, PM and SOS, OSC 8, BiDi controls and long lines.
- It finds no control in any span, none in the frame's text, and no escape, C1 or BiDi control in the frame's bytes but `tui`'s own CSI sequences and the backspace its encoder moves with. It fails with the source not cleaned, or the spans not cleaned.
- BiDi overrides and isolates, U+200E, U+200F and U+061C are dropped, as `terminal.is_term_hazard` says; Go keeps them. A zero-width joiner stays, since emoji are made with it.

## Depth and time

- The walk keeps its containers on a stack of its own and never recurses.
- A quote or a list item draws flat when `MAX_NEST`, 16, are open, or when it would leave its text fewer than `MIN_COLS`, 10 cells. It opens no container: a quote draws no bar, and an item no indent, its mark going before its text, as a task's box does.
- So no line is wider than the pane, and each line is moved through 16 containers at most. Go indents every level, so a line 100,000 levels deep is 200,000 cells wide, and the pane hides its text.
- 16 shapes were drawn at 128 KB, 256 KB, 512 KB and 1 MB, 80 cells wide, such as prose, one long word, deep quotes, lists and emphasis, nested images, code, tables, hyphens, brackets, references to escapes, combining marks, emoji and raw HTML.
- Each doubling took about twice as long; the slowest at 1 MB took 0.8 s. A nest 65,536 deep whose paragraph runs on in lazy lines took 0.6 s, where it grew with the square of its size before flat levels opened no container.
- `a long, deep or wide input draws in time` draws 14 shapes at 64 KB, and the fuzz test 600 generated inputs at widths from 0 to 99. A review drew 4,000 more at widths 0 to 200: no line was wider than the pane.

## How it was compared with Go

A throwaway `_test.go` joined Go's package with `go test -overlay`, as [Tests](blood-tui.md#tests) says, in true colour, and stripped the escapes. A temporary Blood test drew the same texts.

The review drew 264 written edge cases and 4,000 generated documents of every block and inline, at widths from 0 to 120, in both looks: 4,264 drawings. 2,738 were alike, row for row. For each of the other 1,526, the text was redrawn in both with each cause below taken out. All but 8 then drew alike with one cause or two taken out.

| Cause, one for each drawing | Drawings |
| --------------------------- | -------- |
| A line Go breaks after a hyphen, where `ui.tokens` breaks only at spaces | 315 |
| A character reference, almost always in a link's address, which Go shows as written and md decodes | 236 |
| `1)` starts an ordered list, and md keeps no delimiter, so the walker draws `1.` | 132 |
| A backslash md reads otherwise: an escape in a link's address, which md decodes, or one after a bare link or `](…)` | 119 |
| md ends a list item whose first line is a link reference definition | 110 |
| md and goldmark find a bare `www.` link otherwise beside other text | 79 |
| A nest that would leave its text fewer than 10 cells draws flat | 52 |
| md and goldmark part the blocks around a table otherwise | 31 |
| An item of only `[x]` or `[ ]` is a task in goldmark and text in md | 23 |
| A nest deeper than 16 draws flat | 22 |
| An emoji of several code points, such as a family or a skin tone: Go's wrap can part it, Blood never splits a cluster | 16 |
| A long line of raw HTML: Blood cuts it to the pane, Go draws it whole | 14 |
| A tab in raw HTML: Go writes it as it is, Blood as four spaces | 12 |
| A combining mark at the edge, parted by Go's wrap | 6 |
| Raw HTML that closes a comment lines later: Go drops the closing line | 1 |

The other 350 have two of these causes. The 8 left are lists that md and goldmark find tight or loose otherwise, so one draws a blank line between items where the other does not.

`markdown draws each part as Go's does` holds 94 of Go's drawings, the written texts at 33 cells in both looks, less those with the causes above.

## What a reader notices

| Where | Go | Blood |
| ----- | -- | ----- |
| `1)` lists | `1)`, `2)` | `1.`, `2.` |
| Raw HTML over several lines, such as a comment | Its last line left out | All its lines |
| A tab in raw HTML | The tab, as the terminal moves on it | Four spaces |
| A letter and its combining marks, or an emoji of several code points, at the edge | Can be parted | Kept together |
| BiDi overrides and isolates, and other controls | Sent to the terminal | Dropped |
| Quotes or lists nested more than 16 deep, or too deep for the pane | Each level indented, the text pushed past the pane | The deeper levels flat, a quote with no bar, an item its mark before its text |
| A word with hyphens at the edge | Broken after a hyphen | Broken at a space, or cut where the line ends |
| A long line of raw HTML | Cut off by the pane | Cut into lines |
| A link's address written with `&amp;` or `\_` | As written | Decoded, `&` or `_` |
| `- [x]` with nothing after it, in colour | `[✓]` | `[x]` |

The differences md itself makes, such as tables, `www.` links, backslashes and a list item that starts with a reference definition, are md's reading of the text, and [Blood's Markdown beside Go's](blood-markdown.md#what-a-reader-notices) lists those.

## Blood traps met here

- `@overflow(wrap)` is an attribute of a function, written before `fn`, not a block inside one.
- A slice of a `str`, `s[a..b]`, has no `.to_owned()` where an owned `str` is wanted: `.clone()` it.
- `dbg(x)` moves `x` and gives it back: write `let _ = dbg(x.clone())` to use `x` after.
- `Vec.pop` fails with `NotFound` on an empty vector: write `v.pop() ?? fallback`.
- `std.text.cluster_at` gives where a cluster ends and its cells. Walking a `str` by it never slices inside a character, which traps.
