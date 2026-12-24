# The terminal UI on pkg/tui

This page says how Go's `looprail/internal/front/tui` maps onto Blood's own terminal UI library, the vendored `tui` package, for `blood/internal/front/tui`. [The Blood rewrite](blood.md) covers the vendored copies, and [Porting a Go package to Blood](blood-porting.md) the rest of the port.

## The rule

On 2026-12-24 the owner chose to rewrite the screen on Blood's libraries rather than port bubbletea, bubbles, lipgloss and x/ansi.

- Use `tui`, `terminal`, `ansi`, `ui.tokens` and `std.text` as they are. Where `tui` does something otherwise than Go's screen, take its way and list the difference here.
- Write a layer of ours only for something a person needs that `tui` cannot do at all. Each such layer is named under [Gaps](#gaps).
- The screen keeps what a person can do and see: the same information, keys, flows and states. Its bytes need not be Go's: the screen is a front end, not the file format.

## What is vendored

| Package | Why |
| ------- | --- |
| `tui` | The retained frame: `View<Msg>`, layout, text, scroll, inputs, focus, `Runtime`, `TestApp` and the `kit` widgets |
| `terminal` | The host: raw mode, the alternate screen, the input decoder, resize, colour depth, the background reply, OSC 52 and cleanup on a crash |
| `ansi`, `ui.tokens`, `ui.doc`, `fuzzy` | What `terminal` and `tui` are built on: the scanner, the theme and widths, the input's document, the filter's matcher |

- `pkg/vt` is not vendored: nothing here emulates a terminal. A full-screen child gets the real terminal, as [Handing the terminal over](#handing-the-terminal-over) says.
- `pkg/md` is not vendored here: the markdown batch, I6, vendors it for the TUI, the web page and `lrinfo`.

## How the program maps

| Go | pkg/tui |
| -- | ------- |
| `tea.Model`, `Update`, `View() string` | A state struct, an update function, and a draw function that declares the frame into `tui.View<Msg>`. `tui` lays it out, clips it, diffs it and writes it |
| A pane's `View(st, w, h) string`, cut with `MaxWidth` and `MaxHeight` | A draw function into a `v.col_keyed` with `width: .Fill` and `height: .Fill`. `tui` clips to the box |
| `lipgloss.JoinHorizontal`, the Steps view's two columns and its faint rule | `v.row` with the two columns and a `v.divider` |
| The dock's rounded box, its border in the active or the border colour | `tui.Box { border: .Rounded, border_color }`, the colour from the theme's `border_focus` or `border` |
| The tab line, the footer's key help | `tui.kit.tabs` and `tui.kit.key_hints` |
| The key sheet and the action list, with their typed filter | A `v.overlay` with `tui.kit.modal`, filtered with `tui.filter_commands` |
| The leave dialog | `tui.kit.confirm_dialog`, or a `modal` with three rows for its three choices |
| `tea.WindowSizeMsg` | `terminal.Event.Resize`, which the runtime takes |
| `changedMsg` from the attach goroutine, through `p.Send` | A fork in the screen's scope sends each change on a `std.sync.Channel<Msg>`, then wakes the loop with a `terminal.WakeChannel` waker |
| `tea.Tick` for the clock and the 800 ms key guard | A deadline in the screen's loop |
| `tea.Batch`, `tea.Cmd` | A command is data the update returns. The loop runs each that needs I/O in a fork, and its result comes back on the channel |
| `WithAltScreen`, `WithInput`, `WithOutput` | `tui.RunConfig { alt_screen: true, mouse: false }`, and `terminal.host_open_fds` for other descriptors. Go's screen takes no mouse, so the terminal's own selection and wheel keep working: `RunConfig`'s `mouse` is on unless the screen turns it off |
| `WithoutSignalHandler`, Ctrl-C | Raw mode makes Ctrl-C a key, which the action table answers with `leave`. SIGTERM and SIGHUP come through `std.sys.Signals` in the loop |
| A terminal left broken by a crash | `terminal`'s exit cleanup restores it, which Go's screen does not do |

## Keys

Go's `key()` routes in this order: Ctrl-C, the key sheet, the action list, a dialog, the dock's box, a pane that is typing, then the action table. A pane that is typing leaves Ctrl-P to the action list. The screen keeps that order and that table, key for key.

- `tui.run` moves focus on Tab and Shift-Tab, and activates the focused node on Enter and Space. Go's Tab cycles the views, and Enter is the action table's. So the screen runs its own loop, as [Gaps](#gaps) says, and gives keys to the action table first.
- `Runtime.route_event` moves focus on Tab too, so the loop hands it only the mouse and resizes, never a key.
- A key arrives as `terminal.Event.Key { code, mods }`. A letter is its scalar, an arrow or Enter a `terminal.KEY_*`, and Ctrl a `terminal.MOD_CTRL` bit. A pane matches Ctrl-D as `d` with Ctrl or as its legacy byte, 0x04.
- A pane takes its keys in a `key` function the screen calls, since Blood stores no closure. It returns whether it took the key, as Go's action table's `when` does.

## Text inputs

| Go | pkg/tui |
| -- | ------- |
| `textinput.Model`: prompt, placeholder, value, cursor | `tui.TextInputState.single_line()` with `tui.text_input`. The prompt is a `v.text` before it, and the placeholder `text_input`'s own |
| `textarea.Model`: height 1 to 5, newline on Alt-Enter or Ctrl-J | `TextInputState.multiline()`, its height `.fixed(n)` for n lines up to 5. Shift-Enter, Alt-Enter and Ctrl-J insert a newline |
| `EchoPassword` for a secret choice or a sign-in code | No echo mode. A layer draws the mask, as [Gaps](#gaps) says |
| The steps' and the action list's hand-made filter lines | `TextInputState` too, so a filter edits as every other input does |
| A paste, which bubbletea hands over as typed runes | `terminal.Event.Paste`, whose bytes the loop reads from `rt.rx` and hands to the input's `paste`, which drops control sequences |
| A form's validation and errors | Looprail's own, as in Go, drawn under the field |

- `TextInputState.handle_key` answers `Submit` on Enter and `Cancel` on Esc, and edits on the rest: Ctrl-A, Ctrl-E, Ctrl-K, Ctrl-U, Ctrl-W, the arrows, Home, End, Backspace and Delete. Ctrl-Z undoes.
- A multi-line input moves between its lines on Up and Down, where Go's textarea moved focus to the next field. The form takes Tab for that instead.
- The caret shows only on the focused input. The screen focuses the input a person types into, with `FocusState.set`.

## Scrolling

| Go | pkg/tui |
| -- | ------- |
| A list whose selected row stays in sight, its `top` the first row drawn | `v.scroll` with `offset_y`, which the pane keeps. `tui` draws a scroll bar when the rows overflow |
| `viewport.Model` of a log or an output, following the bottom | `tui.VList` with `set_follow_tail`, `scroll_by`, `visible_range` and `is_following_tail` |
| `Tail`'s bounded lines | The pane keeps the lines and `VList` their heights |
| PgUp, PgDn, Ctrl-D, Ctrl-U, g, G, Home and End | The action table's, as in Go. Each moves the offset or the selection |

## Markdown

Go walks goldmark's tree: headings, paragraphs, lists, quotes, code, rules, tables, links, code spans, emphasis, strikethrough and task boxes. It wraps with `ansi.Wrap` and styles each word.

- `pkg/md` reads the same CommonMark and GFM, and renders HTML or ANSI text. ANSI text cannot go into a `View`, which shows text and never obeys its escapes.
- So a layer walks `md`'s events into `v.rich` spans, with `wrap: true`. Headings take the accent ink, code the warning ink, links the accent ink with the address faint, and quotes a faint bar.
- Its tables are rows of padded cells, or `tui.kit.table_*` when they fit.

## Colours and look

| Go | pkg/tui |
| -- | ------- |
| The palette's roles: Text, Success, Failure, Attention, Active, Operator, Border, Secondary | The theme's inks: `text`, `ok`, `danger`, `warn`, `accent`, `link` for the operator, `border` and `faint` |
| `termenv` profiles Ascii, ANSI, ANSI256 and TrueColor | `terminal.ColorDepth`: `Mono`, `C16`, `C256` and `Truecolor`, from `terminal.caps_from_env` |
| `NO_COLOR` | `caps_from_env` gives `Mono` |
| `COLORFGBG`, then the terminal's answer to OSC 11 | The `terminal.Event.Background` reply sets the theme's mode. `COLORFGBG` stays front/ui's decision, which the screen hands to `Runtime.set_mode` |
| Faint as the palette's grey, SGR 2 only on ANSI16 | The `faint` ink, which `ui.tokens` resolves per depth |
| A selected row in reverse video, `selectedRow` keeping emoji off the fill | A row with `selected: true` on the theme's `selected` ground. Under 16 colours `tui` marks it in the accent ink and bold |
| Emoji, glyph or plain marks, by front/ui's decision | The same decision. `caps.glyphs` says what the terminal draws, and `tui` measures with `caps.width_method` |
| `termenv.Copy` | `terminal.clip_seq`, written to the host |

## Handing the terminal over

Go's authorize step runs a harness's sign-in full screen with `tea.ExecProcess`, then retries the sign-in when the child ends.

- `tui` has no way to suspend its host. The screen's loop leaves instead: it closes the `terminal.Host`, which restores the terminal, and runs the child with the terminal as its stdio.
- When the child ends, the loop opens a new host and a fresh `Runtime`, as `tui.run`'s comment asks, and sends the result as a message. The pane says "Back from the full-screen sign-in" and retries, as in Go.

## Tests

- Go's teatest runs a program in goroutines and waits for text. `tui.TestApp` draws a frame on demand, so a test types keys, draws and reads the frame, with no timing.
- `TestApp.feed_bytes` decodes the bytes a terminal sends. A lone Esc waits there for a sequence that may follow, so a test builds the `terminal.Event.Key` for Esc.
- `TestApp.row` and `text` read the screen as text. `terminal.cell_style` on `TestApp.rt.grid` reads a cell's colours and attributes, against the theme's inks.
- `TestApp.new_mono` is a terminal with no colour, as `NO_COLOR` gives.
- `testdata/script-detail.golden` holds Go's bytes. Its Blood test keeps a golden of its own, compared with `tui.golden_diff`.

## Gaps

Each is something a person needs that `tui` cannot do, with the smallest layer that closes it.

| Gap | Layer |
| --- | ----- |
| 1. `tui.run` takes Tab and Enter for focus, and lends the runtime to no key handler | The screen's own loop, the custom loop `tui`'s README describes: `poll_host`, `step_bytes`, `route_event` for the mouse and resizes, `render` and `flush`. Keys go to the action table first. About 200 lines |
| 2. No echo mode, for a password or a sign-in code | Draw `v.input_box` with one `•` for each grapheme, and the caret's column counted the same way, from the `TextInputState` that holds the text. About 40 lines |
| 3. No way to suspend the host for a child | Close the host, run the child, open a new host and runtime, as above. About 60 lines |
| 4. No Markdown leaf, and `md` renders text with escapes | Walk `md`'s events into `v.rich` spans, as above. About 400 lines, after I6 |
| 5. `RunConfig.tick_ms` redraws but sends no message | The loop's own deadlines, for the clock, the key guard and the failure notice's eight seconds |

Text from a run cannot drive the terminal in any case: `tui`'s grid holds no control character. It drops only the character, though, so the rest of a sequence, such as `[2J`, would show. A pane runs a line of a run's text through `terminal.push_sanitized`, as the steps pane's `clean` does, which drops the whole sequence and makes a line end a space.

## The steps pane

`blood/internal/front/tui` holds the steps pane so far, the proof of this page. It reads `StepsRun`, a stand-in for front/model's Run, and its tests drive it through `tui.TestApp`.

- It does what Go's does: the tree, the marks and words, the folds of a long for_each list, the on_fail note, the filter, a paste into it, and j, k, the arrows, PgUp, PgDn, Ctrl-D, Ctrl-U, Enter, o, / and Esc.
- It looks different in these ways:
  - The selected row is on the theme's selected ground, not reversed, and its marks keep their colours. Out of focus it is bold in its own colours, where Go draws it in the title's colour.
  - The filter is a `tui` input: its caret is the terminal's cursor, not a drawn `▏`, and it edits as every input does.
  - The rows scroll in a `v.scroll`, with a scroll bar when they overflow.
  - An item's last words are cut at the pane's edge, where Go leaves them out when 8 cells or fewer are left.
  - A line end in a name, a label or a note is a space, where Go's row breaks.
- Still to come with front/model: a step's several executions, its waits, its kind's emoji, the loop name of a step with rounds, and the live last line of a running row.
- Also still to come, as the model derives them: a looprail step's items from the steps its runs ran, the item labels, the send-backs, the `+` of dropped ones, and a fold that stays open while a loop back sent a run back inside.
- Of Go's 12 tests of the pane, 6 have their Blood test, and one more half of one: the retry over the run. The follower's, the two waits', the failed tool call's and the script gate's note wait for those packages.

## The batch plan

Each batch ports its Go files' tests to `TestApp`, one Blood test for each Go test.

| Batch | Builds | Needs |
| ----- | ------ | ----- |
| TU1 | The screen's loop and the layers of gaps 1, 2, 3 and 5 | nothing |
| TU2 | The shell of `app.go`, `pane.go`, `palette.go`, `actions.go` and `controls.go`: header, tab line, the two columns, dock, footer, action table, key sheet, action list, leave dialog; the status, controls and setup panes; the rest of the steps pane | front/model, front/content, front/live, front/ui, front/term, spec, protocol/events and an attach surface |
| TU3 | The Markdown walker, gap 4, which the detail, the operator, the asks and the failure draw with | TU1, I6, front/ui |
| TU4 | `detail.go` and `tail.go` on `VList` | TU2, TU3, front/attach |
| TU5 | `trail.go` and `oppane.go` | TU4, run/logs |
| TU6 | The dock: `requests.go`, `choices.go`, `ask.go`, `confirm.go`, `migrate.go` and `failure.go` | TU5, askhuman, front/confirm, spec/schema |
| TU7 | `authorize.go` and `signin.go`, with gap 3; `end.go`, `print.go`, `follow.go` and `headless.go`; then cli's picker, runs, list and config screens on `tui.kit.table` | TU6, browser, harnessauth, mcpauth |
