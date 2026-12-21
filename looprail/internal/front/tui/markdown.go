package tui

import (
	"bytes"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
	"github.com/muesli/termenv"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	east "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
)

// The looks Markdown draws in: plain keeps the marks of emphasis, for a
// screen without colour, and light and dark colour the text for the
// background decideLook found.
const (
	markdownPlain = "plain"
	markdownLight = "light"
	markdownDark  = "dark"
)

// markdownMargin is what each line of drawn Markdown starts with.
const markdownMargin = "  "

// markdownsKept bounds the drawings Markdown keeps: a pane redraws the same
// brief or question on every frame, and a resized one at a new width.
const markdownsKept = 128

// markdowns are the drawings Markdown made, by text, width, look and the
// colour profile lipgloss draws in, whose escape codes the drawing holds.
var markdowns = struct {
	sync.Mutex
	drawn map[markdownKey]string
}{drawn: map[markdownKey]string{}}

type markdownKey struct {
	text, look string
	width      int
	profile    termenv.Profile
}

var markdownParser = sync.OnceValue(func() parser.Parser {
	return goldmark.New(goldmark.WithExtensions(extension.Strikethrough, extension.Table, extension.TaskList, extension.Linkify)).Parser()
})

// Markdown is text, Markdown as a brief or an operator's answer holds it,
// drawn for a terminal width wide: its paragraphs wrapped, its emphasis,
// headings, lists, quotes and tables drawn, and its code blocks as they
// are.
func Markdown(text string, width int) string {
	key := markdownKey{text: text, look: markdownStyle(), width: max(width, 20), profile: lipgloss.ColorProfile()}
	markdowns.Lock()
	out, ok := markdowns.drawn[key]
	markdowns.Unlock()
	if ok {
		return out
	}
	out = drawMarkdown(text, key.width, lookOf(key.look))
	markdowns.Lock()
	if len(markdowns.drawn) >= markdownsKept {
		clear(markdowns.drawn)
	}
	markdowns.drawn[key] = out
	markdowns.Unlock()
	return out
}

// markdownStyle is the look without colour when the output package decided
// against colour, else the light one on the light background decideLook
// found, so a question's text is dark on it, and the dark one otherwise.
// It never asks the terminal for its background, which would wait on a
// terminal that does not answer.
func markdownStyle() string {
	switch {
	case !colour:
		return markdownPlain
	case !lipgloss.HasDarkBackground():
		return markdownLight
	}
	return markdownDark
}

// markdownLook is how drawMarkdown draws each part.
type markdownLook struct {
	marks                                            bool
	text, heading, emph, strong, strike, code, block lipgloss.Style
	linkText, link, rule                             lipgloss.Style
	quote, bullet, ticked, unticked, line            string
}

func lookOf(look string) markdownLook {
	if look == markdownPlain {
		return markdownLook{marks: true, quote: "| ", bullet: "• ", ticked: "[x] ", unticked: "[ ] ", line: "-"}
	}
	s := lipgloss.NewStyle()
	return markdownLook{
		text:     s.Foreground(textColor),
		heading:  s.Foreground(commandColor).Bold(true),
		emph:     s.Foreground(textColor).Italic(true),
		strong:   s.Foreground(textColor).Bold(true),
		strike:   s.Foreground(textColor).Strikethrough(true),
		code:     s.Foreground(warnColor),
		block:    s.Foreground(ui.Secondary.Lipgloss()),
		linkText: s.Foreground(commandColor).Bold(true),
		link:     s.Foreground(ui.Secondary.Lipgloss()).Underline(true),
		rule:     s.Foreground(borderColor),
		quote:    s.Foreground(borderColor).Render("│") + " ",
		bullet:   "• ",
		ticked:   "[✓] ",
		unticked: "[ ] ",
		line:     "─",
	}
}

func drawMarkdown(src string, width int, look markdownLook) string {
	source := []byte(src)
	doc := markdownParser().Parse(text.NewReader(source))
	d := mdDrawer{source: source, look: look}
	lines := d.blocks(doc, width-len(markdownMargin))
	for i, l := range lines {
		if l != "" {
			lines[i] = markdownMargin + l
		}
	}
	return strings.Join(lines, "\n")
}

type mdDrawer struct {
	source []byte
	look   markdownLook
}

// blocks draws n's child blocks width wide, a blank line between each two.
func (d mdDrawer) blocks(n ast.Node, width int) []string {
	var lines []string
	for c := n.FirstChild(); c != nil; c = c.NextSibling() {
		drawn := d.block(c, width)
		if len(drawn) == 0 {
			continue
		}
		if len(lines) > 0 {
			lines = append(lines, "")
		}
		lines = append(lines, drawn...)
	}
	return lines
}

func (d mdDrawer) block(n ast.Node, width int) []string {
	width = max(width, 1)
	switch n := n.(type) {
	case *ast.Heading:
		return d.heading(n, width)
	case *ast.Paragraph, *ast.TextBlock:
		return d.wrap(d.inline(n), width)
	case *ast.List:
		return d.list(n, width)
	case *ast.Blockquote:
		return prefixed(d.blocks(n, width-ansi.StringWidth(d.look.quote)), d.look.quote, d.look.quote)
	case *ast.FencedCodeBlock, *ast.CodeBlock:
		return d.code(n, width)
	case *ast.ThematicBreak:
		return []string{d.look.rule.Render(strings.Repeat(d.look.line, min(width, 8)))}
	case *ast.HTMLBlock:
		return d.rawLines(n)
	case *east.Table:
		return d.table(n, width)
	}
	return d.blocks(n, width)
}

func (d mdDrawer) heading(n *ast.Heading, width int) []string {
	words := d.inline(n)
	if d.look.marks {
		words = append([]span{{text: strings.Repeat("#", n.Level) + " "}}, words...)
	}
	for i := range words {
		words[i].style = d.look.heading
	}
	return d.wrap(words, width)
}

func (d mdDrawer) list(n *ast.List, width int) []string {
	var lines []string
	number := n.Start
	for item := n.FirstChild(); item != nil; item = item.NextSibling() {
		mark := d.look.bullet
		if n.IsOrdered() {
			mark = strconv.Itoa(number) + string(n.Marker) + " "
			number++
		}
		pad := strings.Repeat(" ", ansi.StringWidth(mark))
		var body []string
		if n.IsTight {
			for c := item.FirstChild(); c != nil; c = c.NextSibling() {
				body = append(body, d.block(c, width-len(pad))...)
			}
		} else {
			body = d.blocks(item, width-len(pad))
			if len(lines) > 0 {
				lines = append(lines, "")
			}
		}
		if len(body) == 0 {
			body = []string{""}
		}
		lines = append(lines, prefixed(body, mark, pad)...)
	}
	return lines
}

func (d mdDrawer) code(n ast.Node, width int) []string {
	var lines []string
	for i := range n.Lines().Len() {
		seg := n.Lines().At(i)
		l := strings.TrimRight(string(seg.Value(d.source)), "\r\n")
		for _, part := range strings.Split(ansi.Hardwrap(strings.ReplaceAll(l, "\t", "    "), width-len(markdownMargin), true), "\n") {
			lines = append(lines, markdownMargin+d.look.block.Render(part))
		}
	}
	return lines
}

func (d mdDrawer) rawLines(n ast.Node) []string {
	var lines []string
	for i := range n.Lines().Len() {
		seg := n.Lines().At(i)
		lines = append(lines, strings.TrimRight(string(seg.Value(d.source)), "\r\n"))
	}
	return lines
}

// table draws n's cells in columns when they fit width, else each row as a
// line of its cells.
func (d mdDrawer) table(n *east.Table, width int) []string {
	var rows [][]string
	for row := n.FirstChild(); row != nil; row = row.NextSibling() {
		var cells []string
		for cell := row.FirstChild(); cell != nil; cell = cell.NextSibling() {
			cells = append(cells, d.join(d.inline(cell)))
		}
		rows = append(rows, cells)
	}
	var widths []int
	for _, cells := range rows {
		for i, c := range cells {
			if i == len(widths) {
				widths = append(widths, 0)
			}
			widths[i] = max(widths[i], ansi.StringWidth(c))
		}
	}
	sep := " │ "
	if d.look.marks {
		sep = " | "
	}
	total := len(sep) * max(len(widths)-1, 0)
	for _, w := range widths {
		total += w
	}
	var lines []string
	for r, cells := range rows {
		if total > width {
			lines = append(lines, strings.Split(ansi.Wrap(strings.Join(cells, sep), width, ""), "\n")...)
			continue
		}
		padded := make([]string, len(cells))
		for i, c := range cells {
			padded[i] = c + strings.Repeat(" ", widths[i]-ansi.StringWidth(c))
		}
		lines = append(lines, strings.TrimRight(strings.Join(padded, sep), " "))
		if r == 0 {
			lines = append(lines, d.look.rule.Render(strings.Repeat(d.look.line, total)))
		}
	}
	return lines
}

// span is a piece of a block's text and its style; a break ends a line.
type span struct {
	text  string
	style lipgloss.Style
	brk   bool
}

func (d mdDrawer) inline(n ast.Node) []span {
	var spans []span
	for c := n.FirstChild(); c != nil; c = c.NextSibling() {
		spans = append(spans, d.span(c, d.look.text)...)
	}
	return spans
}

func (d mdDrawer) span(n ast.Node, style lipgloss.Style) []span {
	switch n := n.(type) {
	case *ast.Text:
		value := n.Segment.Value(d.source)
		if !n.IsRaw() {
			value = unescaped(value)
		}
		s := []span{{text: string(value), style: style}}
		switch {
		case n.HardLineBreak():
			s = append(s, span{brk: true})
		case n.SoftLineBreak():
			s = append(s, span{text: " "})
		}
		return s
	case *ast.String:
		return []span{{text: string(n.Value), style: style}}
	case *ast.CodeSpan:
		return d.marked(n, "`", d.look.code, true)
	case *ast.Emphasis:
		if n.Level >= 2 {
			return d.marked(n, "**", d.look.strong, false)
		}
		return d.marked(n, "*", d.look.emph, false)
	case *east.Strikethrough:
		return d.marked(n, "~~", d.look.strike, false)
	case *ast.Link:
		return d.link(d.children(n, d.look.linkText), string(n.Destination))
	case *ast.AutoLink:
		return []span{{text: string(n.URL(d.source)), style: d.look.link}}
	case *ast.Image:
		return d.link(append([]span{{text: "Image: ", style: style}}, d.children(n, style)...), string(n.Destination))
	case *east.TaskCheckBox:
		if n.IsChecked {
			return []span{{text: d.look.ticked, style: style}}
		}
		return []span{{text: d.look.unticked, style: style}}
	case *ast.RawHTML:
		var b strings.Builder
		for i := range n.Segments.Len() {
			seg := n.Segments.At(i)
			b.Write(seg.Value(d.source))
		}
		return []span{{text: b.String(), style: style}}
	}
	return d.children(n, style)
}

func (d mdDrawer) children(n ast.Node, style lipgloss.Style) []span {
	var spans []span
	for c := n.FirstChild(); c != nil; c = c.NextSibling() {
		spans = append(spans, d.span(c, style)...)
	}
	return spans
}

// marked is n's text in style, between its marks when the look keeps
// them. Code is drawn as it is, its marks and all.
func (d mdDrawer) marked(n ast.Node, mark string, style lipgloss.Style, code bool) []span {
	var spans []span
	if code {
		var b strings.Builder
		for c := n.FirstChild(); c != nil; c = c.NextSibling() {
			if t, ok := c.(*ast.Text); ok {
				b.Write(t.Segment.Value(d.source))
			} else if s, ok := c.(*ast.String); ok {
				b.Write(s.Value)
			}
		}
		spans = []span{{text: b.String(), style: style}}
	} else {
		spans = d.children(n, style)
	}
	if !d.look.marks {
		return spans
	}
	return append(append([]span{{text: mark, style: style}}, spans...), span{text: mark, style: style})
}

func (d mdDrawer) link(label []span, dest string) []span {
	if dest == "" || d.join(label) == dest {
		return label
	}
	return append(label, span{text: " "}, span{text: dest, style: d.look.link})
}

// join is spans drawn as one line: each word in its style and the space
// between words plain, so wrapping never carries a colour into the margin.
func (d mdDrawer) join(spans []span) string {
	var b strings.Builder
	space, lineStart := false, true
	for _, s := range spans {
		if s.brk {
			b.WriteByte('\n')
			space, lineStart = false, true
			continue
		}
		for _, part := range splitKeepingSpace(s.text) {
			if strings.TrimSpace(part) == "" {
				space = true
				continue
			}
			if space && !lineStart {
				b.WriteByte(' ')
			}
			b.WriteString(s.style.Render(part))
			space, lineStart = false, false
		}
	}
	return b.String()
}

func (d mdDrawer) wrap(spans []span, width int) []string {
	var lines []string
	for l := range strings.SplitSeq(ansi.Wrap(d.join(spans), width, ""), "\n") {
		lines = append(lines, strings.TrimRight(l, " "))
	}
	return lines
}

// splitKeepingSpace is s cut into its words and its runs of space, in
// order.
func splitKeepingSpace(s string) []string {
	var parts []string
	start, inSpace := 0, false
	for i, r := range s {
		sp := unicode.IsSpace(r)
		if i > start && sp != inSpace {
			parts = append(parts, s[start:i])
			start = i
		}
		inSpace = sp
	}
	if start < len(s) {
		parts = append(parts, s[start:])
	}
	return parts
}

// unescaped is a text's source with its backslash escapes and its entity
// and numeric references resolved, as goldmark's HTML renderer resolves
// them. A reference never spans an escape, so "\\&amp;" stays "&amp;".
func unescaped(b []byte) []byte {
	if !bytes.ContainsAny(b, "\\&") {
		return b
	}
	refs := func(run []byte) []byte {
		return util.ResolveEntityNames(util.ResolveNumericReferences(run))
	}
	var out []byte
	run := 0
	for i := 0; i < len(b); i++ {
		if b[i] == '\\' && i+1 < len(b) && util.IsPunct(b[i+1]) {
			out = append(append(out, refs(b[run:i])...), b[i+1])
			i++
			run = i + 1
		}
	}
	return append(out, refs(b[run:])...)
}

// prefixed is lines with first before the first and rest before the
// others; a blank line keeps no trailing space.
func prefixed(lines []string, first, rest string) []string {
	out := make([]string, len(lines))
	for i, l := range lines {
		p := rest
		if i == 0 {
			p = first
		}
		if l == "" {
			out[i] = strings.TrimRight(p, " ")
			continue
		}
		out[i] = p + l
	}
	return out
}
