# Blood's Markdown beside Go's

This page says how the Blood port renders Markdown, what it keeps of its own, and what a reader of the site, the Spec page, `--web` or the terminal sees otherwise than with Go. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go".

## What renders Markdown

Go has four users of goldmark: `lrinfo/markdown.go`, `front/web/simple/md.go`, `front/tui/markdown.go` and the tests of `sitegen/guide`. Blood has one reader and one package on top of it.

| Part | What it is |
| ---- | ---------- |
| `blood/vendor/md` | Blood's own `pkg/md`, vendored as [Vendored packages](blood.md#vendored-packages) says. It reads CommonMark and GFM in one pass and gives its blocks and inlines as events |
| `blood/internal/mdx`, `looprail.mdx` | The one package of ours. It turns `md`'s events into a flat list, `Ev`, and renders that list the way `lrinfo.MD` does. It has no Go package |

- `mdx.events` reads a document as GFM: tables, task lists, strikethrough and bare links, besides CommonMark. Each container is a pair of events, so a walk needs no recursion.
- `mdx.Options` holds `lrinfo.MD`'s fields. `html`, `sections` and `inline` render, and `html_with`, `sections_with` and `inline_with` take Go's `Link` and `Rewrite` as closures, since Blood stores none.
- A link closure is called once per link. Go calls `Link` twice, entering and leaving, and its callers record only on entering.
- `mdx.plain_lines` is `simple`'s `plainLines`, and `mdx.targets` gives what `sitegen/guide`'s `linksOf` reads before its regular expression.
- The terminal's Markdown, batch TU3 of [The terminal UI on pkg/tui](blood-tui.md), walks `mdx.events` into lines of inked spans, each drawn as a `v.rich`, as [The Markdown walker](blood-tui-markdown.md) says. `md.to_ansi` writes escapes, which a `View` does not obey.

## What stays ours, and why

The owner's rule is to take Blood's libraries as they are. `md`'s HTML renderer has no hook for any of the following, so `mdx` writes the HTML itself from the events.

| Code of ours | Why there is no choice |
| ------------ | ---------------------- |
| The HTML writer over the events | The pages need a prefix on ids, demoted headings, links rewritten to anchors, slots, SVG pictures, the `figure` around code in a language, the `tablewrap` around a table and links in a new tab. `md.to_html_with` writes none of them |
| Heading ids from `looprail.anchor.slug` | `md`'s slug is private, so no caller can make it. The spec generator and the docs write their links with `anchor.slug`, and `md`'s slug differs from it, as [Heading ids](#heading-ids) shows |
| The link rules of `lrinfo.MD`: `href`, `keep`, `safeHref`, and `url.Parse`'s test of a relative path | They are looprail's rules of what a shared page can follow, not goldmark's. A link is drawn only when they and `md` both find it safe |
| The raw HTML rules: `<a id>` anchors, comments, slots and pictures | Go's custom renderers decide these, not goldmark. `md` either escapes all raw HTML or passes it all |
| Splitting inline text into paragraphs | Go's `Inline` parses with a paragraph parser alone. `md` has no such mode, so `mdx` parts the text at blank lines and hands each paragraph to `md`'s inline parser |
| `esc`, and the slot, picture, `<img>` and `<a id>` lines read by hand | Go's `html.EscapeString` and four regular expressions. The vendored `regex` could read the four, but Blood keeps no compiled value between calls, so each render would compile four patterns. Character references in an alt text are read by `md`'s own table |

Everything else is `md`'s: what is a list, a table, a link, an autolink or emphasis, and how text and references are decoded. `plain_lines` parts words at `std.text.is_whitespace`, Unicode's White_Space, the set of Go's `unicode.IsSpace`. `mdx` writes task boxes, aligned cells and list items with goldmark's markup.

## Safety

Go builds goldmark with no `html.WithUnsafe`, so goldmark alone would write `<!-- raw HTML omitted -->`. `lrinfo.MD` replaces those renderers, and `mdx` keeps exactly what they let through.

- A block of raw HTML is dropped, save a slot line and a picture line, or shown as escaped text with `show_html`. A slot and a picture are the caller's own HTML.
- Raw HTML inside a line is shown as escaped text. A comment is dropped, and `<a id="x"></a>` becomes an anchor whose id is escaped.
- An image draws only its description.
- A link is drawn when Go's rules keep it and `md` finds its destination safe: a relative path, a fragment, `http`, `https` or `mailto`, after decoding references and skipping control bytes.
- The href a link closure returns must also be a web or mail link, a fragment, or a path with no scheme and no host. So no closure can draw `javascript:` or `data:`, where Go trusted its `Link`.
- A path names no host only when it starts with no space and not with two slashes, a backslash counting as one. A browser reads ` //host`, `/\host` and `\\host` as another host, which Go's `url.Parse` misses, so Go's `Relative` kept them.
- An autolink is a link only to `http`, `https`, `mailto` or a fragment, as in Go.

`mdx`'s tests hold `simple`'s `TestMarkdownLetsNoHTMLThrough` and more, such as `&#106;avascript:`, a tab inside the scheme and a reference definition to `javascript:`.

`safety_tests.blood` renders 847 hostile inputs in every way a page renders, with a link closure that keeps any href and one that returns a hostile one. Its checker fails on any tag, attribute, attribute value, character reference or href outside what the writer draws. The inputs try 45 destinations in 17 ways to write a link, and 83 others: raw HTML, comments, anchors, slots, pictures, info strings, headings and tables.

## Heading ids

The comparison rendered every file of `looprail/lrp/proposals`, `looprail/lrp/migrations` and `site/mds`, 74 files with 567 headings, in Go and in Blood.

- Every heading has the id Go gives it, but one: the second `The State view` of `site/mds/state-view.md` is `the-state-view-1`.
- A heading whose slug an earlier heading of the same render took gets `-1`, `-2` and on, the first that no heading took, as `md` does. Go gave both the same id, so a link reached only the first, and still does.
- A heading with no ASCII letter or digit keeps the empty id Go gives it, and takes no number.
- Had `mdx` used `md`'s own ids, three headings would differ: `The --json commands` of `python-client.md` and `The --web server` of `web-server.md` would lose Go's `---`, besides the one above.

## What a reader notices

| Where | Go | Blood |
| ----- | -- | ----- |
| Two headings with one slug | Both have the same id | The later ones get `-1`, `-2` and on |
| A link to ` //host`, `/\host` or `\\host`, with `relative` or a link closure | A link to that host | Its text alone |
| A link whose destination holds a control character | Its text alone | The Markdown as written, which is no link in CommonMark |
| `- [x](url)` | A task box, then `(url)` as text | A list item with a link, as GFM says |
| A `\|` inside a code span in a table row | Ends the cell, as GFM says | Stays in the code span |
| A table whose header has more cells than its delimiter row | A paragraph | A table |
| A bare URL right after `"` or `=` | Text, as GFM's extended autolinks say | A link |
| A bare URL that ends in `'` | The `'` is part of the link | The `'` is text after the link |
| A line indented four spaces or more, in inline text such as a step's one-line summary | Dropped | Kept, as text |
| A link reference definition in inline text | Read, so `[a]` links | Text |
| Footnotes and definition lists | Text: Go's renderer reads neither | Text: `md` reads neither |
| A `javascript:`, `data:` or `vbscript:` href a link closure returns | Drawn | Its text alone |
| `[x](https://a.example/?q=1&amp;b=2)` | A link to `?q=1&amp;b=2` | A link to `?q=1&b=2`, as CommonMark decodes a destination |
| `[x](&#106;avascript:x)` or `javascript&colon;x`, with `relative` | A link to a path of that name | Its text: the destination is judged decoded |
| A link closure's path with a malformed `%` escape | Drawn | Its text |
| `see mailto:a@b.example here` | Text | A mail link |
| A table whose delimiter row has more cells than its header | A table | A paragraph, as GFM says |
| A file that starts with a byte order mark | The mark is in the first paragraph | The mark is dropped |
| A lone carriage return in a paragraph | Kept | A line break |
| A bare URL that ends in `"` | The `"` is part of the link | The `"` is text after it |
| The text a `rewrite` closure is given | Each of goldmark's text segments, often a part of a line | Each run of text `md` gives, so a rewrite that adds text adds it fewer times |
| A list item whose first line is a link reference definition, such as `1. [r]: /u` with more lines after it | The item holds the lines after it | The item ends empty, and the lines after it are a paragraph outside the list, so later items can join it. A bug of `md`'s |
| A link's address written with a character reference or a backslash escape, in the terminal | As written | Decoded, as CommonMark says |

The documents of the corpus use tables, fenced code with `toml`, `json`, `sh`, `markdown` and `text`, raw HTML for pictures, slots, `data-file` lines and `<a id>` anchors, and bare links. None uses footnotes, task lists or strikethrough outside code.

## How it was compared

A throwaway Go program, outside the checkout, rendered each file with Go's `lrinfo.MD` in four ways. A temporary Blood test rendered the same with `mdx`. Go's `plainLines` and `linksOf` were copied into the program for the other two.

| Render | Inputs | Same in both |
| ------ | ------ | ------------ |
| `MD{}.HTML` and `MD{Relative: true}.HTML`, as `sitegen/build` renders | 74 files | 73 byte for byte; 1 differs in the duplicate id |
| `simple`'s prose: prefix, demote 2, breaks, new tab, raw HTML shown | 74 files | The same 73 and 1 |
| `Sections` with a prefix, demote 1, slots, pictures and a recording `Link` | 74 files | The same, and every recorded link the same |
| `Inline` of each line that is not blank | 5,759 lines | 5,624; 125 differ in lines indented four spaces or a tab, and 10 in bare links |
| `plainLines` | 74 files | 74 |
| `linksOf`'s targets | 74 files | 74 |
| `HTML` of 50 written snippets of every construct | 50 | 46; the 4 others are a pipe in a code span, two bare links and a duplicate id, as listed above |
| The 847 hostile inputs of `safety_tests.blood`, through the same checker | 847 | Blood draws nothing outside it. Go draws 309 renders outside it: 48 with `Relative`, by a backslash or a space before `//`, and 261 through a `Link` that keeps what it is given |

Run it again after a bump of the vendored `md`, and update the table above with what changed.
