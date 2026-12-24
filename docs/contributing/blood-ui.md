# Blood's terminal output beside Go's

This page lists where `internal/front/ui` and `internal/front/termquery` in Blood differ from their Go packages. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go".

By the owner's decision of 2026-12-24, these packages take Blood's libraries as they are: `std.text` for widths and grapheme clusters, and the vendored `ansi` and `terminal` packages for escapes, colour depth, styles and the terminal's answers. Where those differ from lipgloss, termenv and uniseg, Blood's result stands. No byte of their output is held equal to Go's.

## What comes from a library

| Need | Go | Blood |
| ---- | -- | ----- |
| The columns a text takes | uniseg v0.4.7, Unicode 15.0.0 | `std.text.str_width` and `cluster_at`, Unicode 16.0.0 |
| Finding and stripping escapes | `\x1b[` up to a final byte, by hand | `ansi.sequence_end` and `ansi.strip_into` |
| The colour depth | `profileFor`, by hand | `terminal.caps_from_term_env`, fed from the caller's environment |
| Each SGR sequence | written by hand | `terminal.write_sgr` of a fresh `Encoder` at the Out's depth |
| A colour below true colour | the palette's own 256-colour codes | the encoder's nearest of the 256 |
| Showing and hiding the cursor | written by hand | `terminal.write_private_mode` |
| Reading the terminal's background | termenv's `readNextResponse` and `xTermColor` | `terminal.decode` of an `InputStream` |

## What stays ours, and why

- `decide`'s rules, `NO_COLOR` first, and the reading of their values: Go's `strings.TrimSpace` and `strings.Fields` take Unicode white space, where `std.text.trim` and `split_whitespace` take ASCII alone, so `trim_space` and `fields` stay, on `std.text.is_whitespace`. whether to colour, to redraw and to draw emoji. No library decides them as looprail does.
- The palette: each role's colour, faint secondary text and the theme's colour for each role on sixteen colours. The encoder's nearest of sixteen would draw a failure white.
- `cut`, `wrap`, the backtick markup of `text` and the layout of every helper. `ui.tokens.fit` and `next_wrapped_line` measure escapes as text, split a word wider than the line, and always cut with `…`.
- `Region`'s cursor moves and screen clears, which `terminal` writes only inside its own frames.
- Whether to ask the terminal, as termenv decides it, and the light or dark decision: HSL lightness of a half or more, not the decoder's luma. Only a full screen's `Host` asks the terminal in `terminal`.
- `sixteen_colours`, which reads an SGR's parameters: `ansi` finds the sequences only.

## Where the output differs

- An SGR opens with a reset, such as `\e[0;1;38;2;255;143;94m` for Go's `\e[1;38;2;255;143;94m`. On 256 colours each role takes the encoder's nearest, Text too, which Go leaves the terminal's own.
- A colour depth comes from `TERM` and `COLORTERM` alone. `TERM=xterm-kitty`, `foot`, `alacritty` and the like, and `TERM_PROGRAM`, give sixteen colours without `COLORTERM`. `FORCE_COLOR=2` sets no depth. `WT_SESSION` gives true colour, and GNU screen 256. Under `TERM=screen` it stays 256 with `COLORTERM=truecolor` too, and `TERM=dumb` under `FORCE_COLOR` gives sixteen whatever `COLORTERM` says.
- Widths of Unicode 16.0.0 by `std.text`'s rules. Over the parity run's pieces: a pictograph with VS15 or a keycap takes 2 where uniseg gives 1; `क्षि` takes 1 where 3, `กำ` 1 where 2, and a prepended `U+0600` 1 where 2; `U+00AD` takes 1 where 0; `⸺` and `⸻` take 1 where 3 and 4.
- Every escape `ansi` knows is skipped whole, such as an OSC title, where Go counts all but CSI as text. A CSI broken by a character that is not ASCII ends before it, so `\e[é` leaves `é`.
- `light_background` asks on each call, where Go asks once a process, and asks only on Linux. It reads its process group from `/proc/self/stat`, as Blood binds no `getpgrp`. Where termenv panics, on a colour index outside the 256 or a read of no byte, Blood takes no answer.
- Go's `Role.Lipgloss` and `Profile.Lipgloss` served only lipgloss, in `front/tui`'s palette, markdown and requests. Blood has neither: `front/tui` is being rewritten on `pkg/tui`.
- A `COLUMNS` past 10,000 counts as 10,000, where Go takes any number, so no sum or product of the width passes an `i64`, which traps in Blood.
- `termquery` stopped bubbletea's query at start. Blood has no package init, and `terminal`'s `Host` asks only when a screen opens it, so the port keeps only `assumed_dark`.

## How it was measured

A throwaway Go program outside the checkout ran Go's packages over 607 generated inputs, as 45,455 cases of widths, cuts, wraps, every helper in 15 looks, and 3,000 environments. A Blood program ran the same cases. Every difference left traces to a line above. A review ran 28,013 more, of widths, wraps, cuts, every helper in random looks, regions, `sixteen_colours`, `COLUMNS` and 4,000 environments: all but the colour depth agree. With escapes taken out, the helpers' layout of every golden scene is Go's: `helpers golden` holds it.

## The API in Blood

- An `Environ` holds the variables and tui.emoji's setting, for Go's `getenv` func and `EmojiSetting` var. An `Out` writes to a file descriptor, or into its `written` buffer for none.
- A `Region` is passed the `Out` at each call. The background tests run `internal/front/ui/probe`, a binary they build, on a pseudo-terminal from the vendored `pty`.
