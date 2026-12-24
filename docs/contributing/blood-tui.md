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
| The tab line, the footer's key help | A `v.row` of spans, and one faint `v.text` of the footer's line, which looprail fits as Go does |
| The key sheet and the action list, with their typed filter | The view's rows, drawn in its place as Go's are. The action list keeps Go's match of a part of the name, not `tui.filter_commands`' fuzzy one: which actions a filter leaves is looprail's |
| The kill confirm, the leave dialog and the signal confirms | A `ChoiceList` in the dock's rounded box, as Go's dialog is drawn in the box of what the run asks |
| `tea.WindowSizeMsg` | `terminal.Event.Resize`, which the runtime takes |
| `changedMsg`, `attachedMsg` and `overMsg` from the attach goroutine, through `p.Send` | `Msg.Changed`, `Msg.Attached` and `Msg.Over` on the `std.sync.Channel<Msg>` that `run` drains after a `terminal.WakeChannel` wakes it |
| `tea.Tick` for the clock and the 800 ms key guard | A deadline of the loop's own, on the host's clock: `App.deadline` and `App.advance` |
| `tea.Batch`, `tea.Cmd` | An `Effect` the screen queues in `App.effects`: `Quit`, `Reply` and `Exec`. The loop carries each out after the key |
| `WithAltScreen`, `WithInput`, `WithOutput` | `LoopOptions { config: tui.RunConfig { mouse: false } }`. Go's screen takes no mouse, so the terminal's own selection and wheel keep working: `RunConfig`'s `mouse` is on unless the screen turns it off |
| `WithoutSignalHandler`, Ctrl-C | Raw mode makes Ctrl-C a key, which the action table answers with `leave`. SIGTERM and SIGHUP stay the caller's, as Go's cli cancels the screen's context on them: TU7's follow ends `run` with a message on its channel |
| A terminal left broken by a crash | `terminal`'s exit cleanup restores it, which Go's screen does not do |

## Keys

Go's `key()` routes in this order: Ctrl-C, the key sheet, the action list, a dialog, the dock's box, a pane that is typing, then the action table. A pane that is typing leaves Ctrl-P to the action list. The screen keeps that order and that table, key for key.

- `tui.run` moves focus on Tab and Shift-Tab, and activates the focused node on Enter and Space. Go's Tab cycles the views, and Enter is the action table's. So the screen runs its own loop, as [Gaps](#gaps) says, and gives keys to the action table first.
- `Runtime.route_event` moves focus on Tab too, so the loop hands it only the mouse and resizes, never a key.
- A key arrives as `terminal.Event.Key { code, mods }`. A letter is its scalar, an arrow or Enter a `terminal.KEY_*`, and Ctrl a `terminal.MOD_CTRL` bit. A pane matches Ctrl-D as `d` with Ctrl or as its legacy byte, 0x04.
- A pane takes its keys in a `key` function the screen calls, since Blood stores no closure. It returns whether it took the key, as Go's action table's `when` does.
- `App.key` routes as Go's `key()` does. `key_name` names a `terminal.Event.Key` as bubbletea's `KeyMsg.String` does, so the table binds Go's strings: `j`, `K`, `enter`, `shift+tab`, `ctrl+p`. A Kitty release has no name and does nothing.
- The table is `action_table`, in Go's order. Each row names an `ActionId`, which `App.applies` and `App.act` answer for, as Go's `when` and `do` closures do.

## Text inputs

| Go | pkg/tui |
| -- | ------- |
| `textinput.Model`: prompt, placeholder, value, cursor | `tui.TextInputState.single_line()` with `tui.text_input`. The prompt is a `v.text` before it, and the placeholder `text_input`'s own |
| `textarea.Model`: height 1 to 5, newline on Alt-Enter or Ctrl-J | `TextInputState.multiline()`, its height `.fixed(n)` for n lines up to 5. Shift-Enter, Alt-Enter and Ctrl-J insert a newline |
| `EchoPassword` for a secret choice or a sign-in code | No echo mode. `hidden_input` draws one `•` for each grapheme where Go draws one `*` for each rune, as [Gaps](#gaps) says |
| The steps' and the action list's hand-made filter lines | `TextInputState` too, so a filter edits as every other input does |
| A paste, which bubbletea hands over as typed runes | `terminal.Event.Paste`, whose bytes the loop reads from `rt.rx` and hands to `App.paste`. It goes where a key would: it closes the key sheet, and the line typed takes it with no control sequence |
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

- `tui` has no way to suspend its host. On an `Effect.Exec`, `run` closes the `terminal.Host`, which restores the terminal, and runs the child with the process's stdin, stdout and stderr, the terminal, through `std.sys.run_raw_inherit`.
- When the child ends, the loop opens a new host and a fresh `Runtime`, as `tui.run`'s comment asks, and hands the screen `Msg.Returned` with how it ended. TU7's pane says "Back from the full-screen sign-in" and retries, as in Go.
- `Children` runs the child, or for a test a fake that records the argv and ends with a code it is given, as Go's tests swap `fullScreen`.

## Tests

- Go's teatest runs a program in goroutines and waits for text. `tui.TestApp` draws a frame on demand, so a test types keys, draws and reads the frame, with no timing.
- `TestApp.feed_bytes` decodes the bytes a terminal sends. A lone Esc waits there for a sequence that may follow, so a test builds the `terminal.Event.Key` for Esc.
- `TestApp.row` and `text` read the screen as text. `terminal.cell_style` on `TestApp.rt.grid` reads a cell's colours and attributes, against the theme's inks.
- `TestApp.new_mono` is a terminal with no colour, as `NO_COLOR` gives.
- `testdata/script-detail.golden` holds Go's bytes. Its Blood test keeps a golden of its own, compared with `tui.golden_diff`.
- `loop_tests.blood` holds the loop's driver, which the other tests of the package use: `drive` and `follows` stand for Go's `drive` and `testApp`. A `Driven` takes keys by Go's names, bytes as a terminal sends them, resizes and a virtual clock, carries out the effects as `run` does, and gives the frame as text.
- `host_tests.blood` runs `run` itself on a pseudo-terminal: it builds `internal/front/tui/probe` and starts it under a shell, which runs `stty -a` once the probe ends. It presses keys once the frame shows what they answer.
- It runs a fake child, a real one, one killed and one that cannot start, and ends the probe with SIGTERM and SIGHUP. Each time the alternate screen is left, the cursor shown, and `stty` finds the terminal cooked.
- A build of the probe writes a file named by its process and renames it into place, so two runs of the tests at once never wait for each other.
- To compare with Go, a throwaway `_test.go` in a scratch folder joins Go's package with `go test -overlay`, which names it at a path in the package and writes nothing in the checkout. The overlay also names the files `looprail-dev gen` writes, which a fresh worktree lacks.

## Gaps

Each is something a person needs that `tui` cannot do, with the smallest layer that closes it.

| Gap | Layer |
| --- | ----- |
| 1. `tui.run` takes Tab and Enter for focus, and lends the runtime to no key handler | `run` in `loop.blood`, the custom loop `tui`'s README describes: `poll_host`, `step_bytes`, `route_event` for all but keys, `render` and `flush`. `App.dispatch` gives keys to `App.key`. Done in TU1 |
| 2. No echo mode, for a password or a sign-in code | `hidden_input` in `hidden.blood`: a `v.input_box` of one `•` for each grapheme, the caret's column counted the same way, from the `TextInputState` that holds the text. Done in TU1 |
| 3. No way to suspend the host for a child | `Effect.Exec` in `run`: close the host, run the child, open a new host and runtime, as above. Done in TU1 |
| 4. No Markdown leaf, and `md` renders text with escapes | Walk `md`'s events into `v.rich` spans, as above. About 400 lines, after I6 |
| 5. `RunConfig.tick_ms` redraws but sends no message | `App.deadline` and `App.advance`: the clock each second, the key guard's 800 ms and the notice's eight seconds. Done in TU1 |

Text from a run cannot drive the terminal in any case: `tui`'s grid holds no control character. It drops only the character, though, so the rest of a sequence, such as `[2J`, would show. A pane runs a line of a run's text through `terminal.push_sanitized`, as the steps pane's `clean` does, which drops the whole sequence and makes a line end a space.

## The steps pane

`blood/internal/front/tui` holds the steps pane, the first pane of this page. It reads `StepsRun`, a stand-in for front/model's Run, and its tests drive it through `tui.TestApp`. The screen hosts it, as [The loop and the action table](#the-loop-and-the-action-table) says, and its keys come from the action table.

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

## The loop and the action table

TU1 added the screen's loop and what it routes keys through, beside the steps pane. Its files are these.

| File | Holds | Go |
| ---- | ----- | -- |
| `loop.blood` | `run`, `Effect`, `Msg`, `Children`, the deadlines, `App.dispatch` | bubbletea's program, `tea.ExecProcess`, `tea.Tick` |
| `app.blood` | `App`: key routing, the box's settling and key guard, the overlays, the views, focus | `app.go`, less `View` |
| `actions.blood` | The action table, the footer, the key sheet and the action list | `actions.go` |
| `controls.blood` | The controls pane: pause, resume, kill, and its line | `controls.go` |
| `choices.blood` | `ChoiceList`, and the kill, leave and signal dialogs | `choices.go`'s list and dialogs |
| `keys.blood`, `hidden.blood`, `view.blood` | Key names, the hidden input, and the frame | bubbletea's key names, `EchoPassword`, `View` |
| `surface.blood` | Stand-ins for front/model, front/attach and the panes of TU2 to TU6 | `model`, `attach`, `detail.go`, `trail.go`, `oppane.go`, `requests.go` |

- Each stand-in in `surface.blood` names the batch that replaces it. `ShellRun`, `Request`, `Wait` and `RunError` give way to front/model's types, and `signal_place` to front/attach's. `DetailStandIn`, `TrailStandIn`, `OperatorStandIn` and `BoxStandIn` give way to the panes.
- A stand-in holds the answer the real pane would give, which a test sets, or records in `App.calls` what it was asked to do. Where Go's pane changes what the table reads, the stand-in does the same, such as the trail's flat view and search. The trail's scope ends its search, and a reflection sent offers no other.
- The operator's stand-in has no rows: Enter opens the question's line while the run may be asked, where Go's pane opens the row selected, as the reflection. TU5's pane brings the rows.
- A control reply goes out as `Effect.Reply`, the JSON of `events.ControlReply`, `{"id":"tui<pid>-<n>","control":"pause"}`, as Go writes it. A reply the loop cannot append comes back as `Msg.ReplyFailed`, and the controls line says Go's `could not send the pause: <why>`. The caller of `run` sets `App.pid`.
- The loop takes at most `MSG_BATCH` messages from its channel before it draws, then reads input without waiting, so a flood of them never holds back a frame or a key.
- Custom code it keeps, each for want of a `tui` part: the loop and its deadlines, the hidden input, the suspend, `key_name`, which gives the table Go's key strings, and `cut_cells`, which cuts the footer with no `…`, as lipgloss's `MaxWidth` does.
- The frame is the least TU2 builds on: the controls' line, the tab line, the steps beside the detail's stand-in, the overlays, the dock and the footer.

The table was held to Go's by running both, as [Tests](#tests) says, outside the tests.

- The footer at seven widths, the actions that apply, the action list's matches, the view, the focus and the dialog, for 16 of Go's screens, and the key sheet at eight widths with and without emoji: 192 of 192 alike.
- 1,000 random sequences of up to 16 keys, on the run of Go's tests and on a signal wait: the view, the focus, the overlay, the dialog, the step opened and selected, leaving, the replies sent, the filters and the footer after each, 2,000 of 2,000 alike.
- The review's own, 7,500 sequences of up to 40 keys on eight runs, with pastes, resizes, the clock and changes of the run between keys: the same, the actions that apply and the box's answers after each. All alike but two, where the operator's stand-in has no rows.
- The arrows, Home, End, Delete, Ctrl-A, Ctrl-E, Ctrl-K, Ctrl-U, Ctrl-W and Alt with a letter edit a line as `tui`'s input does, as below, so the review left them out while a line is typed. It left Ctrl-J out but for one run, which found the difference below.
- Of Go's 10 tests in `actions_test.go`, 8 have their Blood test. Of its cases of the footer, those of a failure and of the inputs' button wait for TU6. The screen never taller than the terminal waits for the header and the dock's cut, TU2, and Release and Fail through the run's folder for TU4.
- Of Go's 8 tests in `controls_test.go`, all 8 have theirs.

It differs from Go's in these ways.

- A secret's mask is one `•` for each grapheme, where Go's is one `*` for each rune.
- The clock, the key guard and the notice run on the host's monotonic clock, so a change of the wall clock cannot stretch the guard. The wall time is read only at each tick of the clock.
- The notice ends eight seconds after it is said, where Go's ends at the eighth tick of the clock after, which can come up to a second sooner.
- Kitty's keyboard protocol is on where the terminal answers its query, as `tui` sets it, so a lone Esc needs no wait. There Ctrl-J is `ctrl+j`, as in Go.
- Without the protocol, as in tmux, the Linux console or a terminal over ssh that lacks it, Ctrl-J is the byte of a line end, which `terminal`'s decoder reads as Enter. It opens, confirms and answers, where Go's Ctrl-J does nothing outside a line typed.
- A reply is appended after the key that made it, by the loop, where Go's pane appends it within the key.
- The action list's filter and a choice's line are `tui` inputs, which edit as every input does.
- The dock is not cut in its middle when it is taller than its room: TU2 ports that with the header.

Blood traps met here:

- `fail` is a word of Blood: a variable or field named `fail` is a `syntax_error` far from it. The signal dialog's field is `failing`.
- A `match` arm takes several cases joined with `|`, as `.Release | .Fail =>`, not with commas.
- A `priv fn` of one test file clashes with one of the same name in another file of the namespace: `duplicate_definition`.
- An `Option` field read with `if a.f is .Some(d)` lends `d`: putting it back is `view_escapes`. Take it with `std.mem.take(mut a.f)`, change it, and put it back.

## The batch plan

Each batch ports its Go files' tests to `TestApp`, one Blood test for each Go test.

| Batch | Builds | Needs |
| ----- | ------ | ----- |
| TU1, done | The screen's loop and the layers of gaps 1, 2, 3 and 5; `actions.go` and `controls.go`, the key routing of `app.go`, and `choices.go`'s list and dialogs, as [The loop and the action table](#the-loop-and-the-action-table) says | nothing |
| TU2 | The rest of `app.go`, `pane.go` and `palette.go`: the header, the dock's cut, `View`'s heights, the status and setup panes and the rest of the steps pane. It swaps `ShellRun` and the model's stand-ins for front/model, and builds on `App`, `run`, the driver and the table as they are | front/model, front/content, front/live, front/term and an attach surface |
| TU3 | The Markdown walker, gap 4, which the detail, the operator, the asks and the failure draw with | TU1, I6, front/ui |
| TU4 | `detail.go` and `tail.go` on `VList` | TU2, TU3, front/attach |
| TU5 | `trail.go` and `oppane.go` | TU4, run/logs |
| TU6 | The dock: `requests.go`, `choices.go`'s revise, `ask.go`, `confirm.go`, `migrate.go` and `failure.go`, in place of `BoxStandIn`; `failure.go` says its notice with `App.say` | TU5, askhuman, front/confirm, spec/schema |
| TU7 | `authorize.go` and `signin.go`, with `Effect.Exec` and `Msg.Returned`; `end.go`, `print.go`, `follow.go` and `headless.go`; then cli's picker, runs, list and config screens on `tui.kit.table` | TU6, browser, harnessauth, mcpauth |
