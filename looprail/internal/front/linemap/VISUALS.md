# The line map page, visual by visual

Each row is one element the page draws: what it shows, where the looprail file says it, the field of the definition document it is drawn from, and the TypeScript module and function under `ts/linemap/` that draws it. The doc comment of each drawing function names the rows it draws.

Every row id has one check in `testdata/checks/rows.ts`, which takes what it expects from the fixture's definition document. `TestEveryRowHasASubTest` reads the ids from the tables here and fails when one has no check, or a check no row. `TestEveryRowHasAnOwner` fails when a row is neither held by a model nor listed in `pageOnly` of `page_test.go`, the rows only a page draws. [The line map's models](../ts/linemap/line/README.md) say who owns each row, and what the tests reject and cost.

- `TestLineModels` in `map_test.go` holds every row a renderer writes as markup, with no page and no window (`ts/linemap/line/`, one Node process). It runs on every input of `modelInputs`: every looprail file of `.agents/looprails/` and `docs/examples/`, every fixture, and every folder of `testdata/` from each of its files, at every route a dive reaches. Each renderer is given the document and the place it draws from (`address.Here`), as the page gives them. [Its suites](../ts/linemap/line/README.md) say what each holds.
- `TestRowComponents` in `page_test.go` runs every check of `rows.ts` in jsdom on the pages of `componentRowPages` only, at 390 px and at 1440 px. It holds the page's own bindings and all but what only a browser measures.
  - `TestRowPageSelection` (`page_test.go`) holds those pages to every feature any page of `testdata/` has, so a fixture with a new feature fails until one of them has it. The pages are split into batches with `browsertest.Split`, one Node process each, and each batch reports what it drew: every page is drawn once at each width and some page dives into a looprail step.
- `TestEachRowIsDrawn` runs in Chromium, on the four pages of `rowPages` only, at both widths, the rows of the set `measured` of `rows.ts`, those whose checks measure. It holds only those measures there, not the text and markup jsdom held, with a sub-test per row id.

The checks under `testdata/checks/` are strict TypeScript on the shared testkit (`ts/testkit/`), compiled by their `tsconfig.json` when a test loads them; `TestTheChecksTypeCheck` compiles each, and `TestPageScriptsLint` in `render` lints them.

Beside the rows, `map_test.go` holds these tests.

- `TestEveryLooprailFileDraws` renders the page of every looprail file of `.agents/looprails/` and `docs/examples/` and of every fixture, and finds a looprail in its definition document. It loads no page.
- `TestLineComponents` walks, in jsdom at both widths, the files of the table of walks below (`ts/linemap/walk.component.ts`): what the page's bindings do and no model holds.
  - It finds no script error, both termini and one stop per step in the order of the line's stages, with no stop picked and with one. It draws the first file with no step too, which no file can be: both termini, joined by one track.
  - It clicks every Show chip through all sixteen sets of layers on each distinct file, with the marks of each set on the page after each redraw. It presses the keys on a stop at every nested route, and dives with each nested chip and comes back with Back, at any depth. `keys.ts` runs the strip, card and step-link actions with their modifiers, as in Chromium.
- `TestEveryLooprailStepRunsAFileOfTheDocument` holds every looprail step of them to a file of the document, so the chip's "file not found" form is never drawn for a file `spec` accepted.
- `TestTheKeyboardWalksTheLine` loads the files of the table of walks below in Chromium, at both widths, and runs `testdata/checks/any.ts` and `keys.ts` for what jsdom cannot measure. That is the size of the window, the stops' reading order on the page and their natural Tab order, real focus, a focused stop that `:focus-visible` leaves undimmed, the scroll after a dive and that nothing is wider than the window.
  - It walks the line with the keyboard, moves the spotlight and ends it in every way it moves and ends, and dives with Enter on a nested chip and comes back with Enter on Back.
  - `TestLineComponents` runs the same walk, `keys.ts`, on the same files in jsdom.
- `TestTheWalkHoldsStillUnderReducedMotion` takes the walks of the table that say both under reduced motion, and holds the page still, with a stop picked and dived in too.
- `TestEveryKindHasAStepInTheKindsFixture` holds `testdata/kinds/kinds.toml` to a step of every kind of `spec.Kinds`.

`TestTheShell` in `page_test.go` measures the shell on a phone in Chromium (`testdata/checks/shell.ts`): on each page nothing is wider than the window, and the menu's links and the Theme button are 40 px square at least. `TestShellComponents` (`ts/linemap/shell/shell.component.ts`) holds the rest of the shell at both widths: the page an address opens and the address written back, the menu's mark, the title, one history entry per click, Back and Forward, and no element of a run's progress. The page each other address opens is a case of `ts/linemap/address.test.ts`.

`TestTheColoursFollowTheTheme` in `page_test.go` holds the page's background, a track and a string token of the TOML view to their variables in every style, mode and colour-vision correction of the sheets (`testdata/checks/theme.ts`). `TestOnlyThePageUsesTheSyntaxColours` in `boundary_test.go` finds no `--syn-*` outside `tokens.css` and the page, and `TestNoTokenTakesAKindsColour` in `colours_test.go` no `--k-*` or `--f-*` inside `.hl`.

`TestLooprailPicker` in `page_test.go` opens a folder with several loaded looprails at 390 × 844 and 1280 × 900 px. Its browser checks in `testdata/checks/picker.ts` cover the following behavior.

- The H1 name opens a bottom sheet at widths up to 900 px and a dropdown below the name on wider screens.
- Search filters names and descriptions. A checkmark identifies the current file and paths distinguish repeated names.
- The keyboard navigates and selects files. Escape, Close and a click outside dismiss the picker and return focus to the name.
- Switching files keeps the current page. Back and Forward restore the file and page together.

Columns:

- **In the file**: the table and key of the looprail file.
- **Go today**: the type and field in `internal/spec/`.
- **Definition field**: the field of the definition document, `Definition` in `definition.go`.
- **New**: the module under `ts/linemap/` and its function, or the template, `assets/page.html.tmpl`.
- **Theme**: the theme variables of `tokens.css`, or the shared shape or icon.

## Header and menu

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | The name links to the Line map. With several loaded files it opens a searchable picker instead, a bottom sheet up to 900 px and a dropdown above. A check marks the current file and paths distinguish repeated names. | The file's path, `[metadata].name` and `.description` | `File.Path`, `File.Name`, `File.Description` | `folder.entries`, `files[file].name`, `.description`, `.path` | `#lmap-name` and `#lmap-picker` in the template, `app.ts: head()`, `picker()`, `switchFile()` | `--fg`, `--accent`, `--panel`, `--muted` |
| H2 | The file's path and its description, the description clipped to two lines under 900 px | the file's path; `[metadata].description` | `File.Path`, `File.Description` | `files[root].path`, `.description` | `#lmap-path`, `#lmap-lead`; `app.ts: head()` | `--muted`, `--mono` |
| H3 | The menu: Line map, State, Setup, the page shown marked `aria-current="page"` | none (page chrome) | none | none | The template's `nav.lmap-menu a[data-page]`; `app.ts: pages()`, `setPage()`; `address.ts: read()`, `write()` | `--accent`, `--on-accent`, `--line` |
| H4 | The Theme button and its dialog | none | none | none | The template's `#theme-open`; the dialog is `common/theme.ts`, carried through `render.SharedScript("common/theme.js")`, not rewritten | the shared dialog's own, in `theme-dialog.css` |
| H5 | The header names the **root** looprail when dived in; the tab's title and the footer name the one shown | as H1 | as H1 | `root`, or the folder's `file=`; the file at `at` for the title | `app.ts: head()`, with `data.ts: at()` | |

## Show bar

The Show chips turn on any number of layers at once, kept as `layers` in the address, so Back, Forward and a reload come back to them. Toggling one keeps the spotlight, its card, the stop in view and the focus on the chip. With every layer on, with a stop picked or not, nothing is wider than a phone's window.

On the spotlight strip, ← is disabled on the first stop and → on the last. A press on ←, → or ✕ keeps the focus on the same button, or moves it to ✕ once that button is disabled.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | The bar over the map that holds the Show chips and the strip; it sticks under the header where the header is sticky, else at the top of the window | none | none | none | `map.ts: draw()` writes `#lmap-bar`; `app.ts: stick()` sets `--stick` | `--panel` at 93 %, `--line` |
| B2 | "Show" and four chips, Conditions, State, Lifetimes and Facts, each a toggle with `aria-pressed`, 40 by 40 px at least. A layer's marks show only while it is on | none | none | none | `app.ts: drawLayers()` → `#lmap-layers .chip[data-layer]`, `setLayer()`; the one list of layers, `address.ts: shows`; `map.ts: draw()` | `--accent`, `--on-accent`, `--line` |
| B3 | The glance strip: "N steps in M stages · up to K at once · G gates · W ways back · O ways on · A asks of a person · C nested looprails", zero counts left out. K counts the largest stage and what a `for_each` runs at once only when the file gives that number | counts over `[step.*]`: `kind`, `on_fail`, `for_each`, `needs`; `[limits.*].max_parallel`; `maxItems` | `len(File.Steps)`, `spec.IsGate(Step.Kind)`, `Step.OnFail`, `Step.Ahead`, `Step.Kind` | `steps[].gate`, `.on_fail`, `.kind`, `.for_each.max_items`, `.limit_keys`, `limits[]`, and the stages of `layout.ts` | `words.ts: glance()`; `spotlight.ts: drawStrip()` writes `#lmap-strip`, `aria-live="polite"` | `--muted`; dashed `--line` border |
| B4 | The spotlight strip, in place of the glance while a stop is picked: "Spotlight", the stop's shape, its name, "step n of m" (or "where the line starts", "where the line ends"), then ← → ✕, each 40 by 40 px | the picked `[step.<id>]`, its place in the file | `Step.Name`, index in `File.Steps` | `steps[].name`, `.number`; the line's order of `layout.ts: of()` | `spotlight.ts: drawStrip()` writes `#lmap-strip.lmap-now.k-<kind>`, `.pk-n`, `.pk-i`, `.pk-w`, `.pk-b button[data-role=prev\|next\|clear]` | `--k-<kind>`, `--accent`, `--card` |
| B5 | The "Marked" strip, in place of the glance while a state key's steps are marked: "Marked", "the steps that set, append or read `state.<key>`", and ✕, named "Clear the marks", 40 by 40 px. The other stops dim to 40 %; Escape, ✕ and a pick clear the marks | `[state.<key>]` | `StateValue.Name` | `state[].name`, `.set_by`, `.appended_by`, `.read_by`, `.file_read_by`; `touch` in the address | `spotlight.ts: drawStrip()` writes `#lmap-strip.lmap-marked`; `spotlight.ts: mark()`, `touched()` → `.st.hl`, `.st.dim`, `.lmap-map.has-state`; `app.ts: setTouch()` | `--accent` |

## Layers

The Show chips (B2) turn each layer on and off. Under the spotlight a layer's marks follow the stops' rule, and the rest dim. The picked stop's marks stay full: its stage's zone, skip track and guide, the label of a way back that starts or ends at it, the rows and chips of the state keys it touches, and what lives at it. None of them has a transition.

### Conditions

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | A zone round a stage of two or more steps. Above, "N at once", "when `<words>` · N at once" when they share one `when`, or "one of N" when `one_of` says only one runs. Below, "all N join" when one step needs them all, " · or all skipped" with a shared `when`. A caption wraps inside the zone | the stage's steps' `when`, a later step's `needs` | `Step.When`, `Step.WhenExpr`, `Step.Needs` | `steps[].when`, `.one_of`, `.needs` | `layout.ts: groups()`; `map-wide.ts: draw()` → `rect.zone[data-g]`, `span.zc[data-g]`; `map-narrow.ts: draw()` → `div.vzone[data-g] > p.cap` | `--edge` at 8 % fill, 28 % stroke |
| C2 | A zone round a stage of one step that fans out: "for each item", with " · up to `<limit>` at once" only when a limit caps it, above, and "all join" below | `for_each`, `[limits.*]` | as L10 | `steps[].for_each`, `.limit_keys`, `limits[]` | as C1, `layout.ts: limit()` | as C1 |
| C3 | "when `<words>`" under the name of a step with a `when` that no zone holds: the expression without `{{ }}`, without `steps.<x>.outputs.`, `inputs.` and `state.`, `==` as `=`, `!=` as `≠`, `&&` as "and", `\|\|` as "or"; its title is the `when` as written | `[step.<id>].when` | `Step.When` | `steps[].when` | `words.ts: whenWords()`; `marks.ts: label()` → `span.wn` | `--edge` |
| C4 | The skip track: a thin dashed track from the fork dot to the join dot past a stage that shares one `when`, forks from one step and joins at one of the next stage. Down the middle when no lane takes it, else under the stage (wide) or down the gutter's right edge (narrow). "or skip" when wide | a whole stage sharing one `when` | `Step.When`, `Step.Needs` | `steps[].when`, `.needs`; `groups()[].skip` | `layout.ts: groups()`; `marks.ts: skipTrack()` → `path.e.skip[data-g]`, `text.sk` | `--edge` at 70 %, `--muted` |
| C5 | The way back's label: "on_fail · max_loops N" on its arrow (wide); "on_fail: back to `<step>` · max_loops N", or "on to" when it sends a rejection ahead, under the name (narrow). "max_loops" is left out when the step does not set it | `on_fail`, `max_loops` | `Step.OnFail`, `Step.MaxLoops`, `Step.Ahead` | `steps[].on_fail` | `marks.ts: wayBackLabel()` → `span.lpl[data-a][data-b]`, `span.lpn` | `--fail` |

### State

On the wide map the State layer is a ledger under the line, and under the spotlight card. Its left edge moves the line right when the longest name, measured in the ledger's font, does not end 40 px before the first stage (`map-wide.ts: room()`).

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Wide: the ledger headed "State · `[state.*]`", one row per key, `state.<key>` at its left: a button with `aria-pressed` that marks the key's steps on the map in place and dims the rest, as B5, and pressed again clears them | `[state.<key>]` | `File.State` | `state[]` | `map-wide.ts: ledger()` → `span.cap.lc`, `button.srow[data-state]`, `.skn`; `map.ts: listen()`; `app.ts: setTouch()` | `--fg`, `--accent` when `.on` or `.mine` |
| S2 | `=` on a filled disc under a step that sets the key | `[step.<id>.state_update].set` | `Step.Updates` | `state[].set_by` | `marks.ts: stateMark()` → `span.sm.w[data-how="set"]` | `--accent`, `--on-accent` |
| S3 | `+` on a filled disc under a step that appends to it | `[[step.<id>.state_update.append]]` | `Step.Updates` | `state[].appended_by` | as S2, `[data-how="append"]` | as S2 |
| S4 | An eye under a step a template of which reads it | `{{ state.<key> }}` in a templated key or the brief | the parsed templates | `state[].read_by` | as S2 → `span.sm.r` | `--accent` outline |
| S5 | A dashed eye under a step whose command reads the whole state file (wide); the chip `$LOOPRAIL_STATE`, dashed (narrow) | `$LOOPRAIL_STATE` in `run` | none: a reading of the command's text in Go | `state[].file_read_by`; `steps[].reads_state_file` | as S2 → `span.sm.im`; `marks.ts: stateChips()` → `span.sc.imp` | `--muted`, dashed |
| S6 | `→` in a rounded square under the outputs terminus: an output is taken from the key | `[outputs.<name>].from = "{{ state.<key> }}"` | `Output.From` | `state[].outputs` | as S2 → `span.sm.o` | `--edge` |
| S7 | The thin line joining a row's marks, the tick over each stage of steps (their numbers with Facts on) and the dotted guide down from it | none | none | none | `map-wide.ts: ledger()` → `path.sln[data-state]`, `span.rn[data-g]`, `path.gd[data-g]` | `--accent` at 42 %; `--edge` at 32 % |
| S8 | Narrow: chips under the stop's name, `= key`, `+ key`, eye `key`, then the dashed `$LOOPRAIL_STATE` | as S2-S5 | as S2-S5 | `steps[].state_update[]`, `.reads[]`, `.reads_state_file` | `marks.ts: label()`, `stateChips()` → `span.chips > .sc[data-state]` | `--accent` |

### Lifetimes

What lives across the stops (`layout.ts: lives()`): the temp folders, each named agent a step uses or the run's operator is, and each output read at two or more later stages. Each is drawn in the colour of what it is, and its sentence is fixed per `lifetime`, or "lifetime `<value>`" for a value the page does not know.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | The temp folders: their names, and one bar along the whole line (wide), or one rail the length of the line (narrow), "a temp folder of the run's own, made before the first step and removed when the run ends" | `[config.tmpdirs.<NAME>]` | `Config.Tmpdirs` | `tmpdirs[]` | `layout.ts: lives()`; `map-wide.ts: ledger()` → `span.ll`, `div.lf`; `map-narrow.ts: rails()` → `path.rail`, `text.rno` | `--edge` |
| F2 | An agent with `lifetime = "run"` that a step uses or the operator is: one bar or rail along the whole line, "one session for the whole run", "; the run's operator" when it is | `[agents.<name>].lifetime`, `[operator]` | `NamedAgent.Lifetime` | `agents[].lifetime`, `.steps`, `.operator` | as F1 | `--f-agent` |
| F3 | An agent with another `lifetime`: a short bar under each stop that uses it (wide), a short rail beside it (narrow), "a new session for each step that runs it", "a new session for each for_each item" | `[agents.<name>].lifetime`, `[step.<id>].agent` | `NamedAgent.Lifetime`, `Step.Agent.Name` | `agents[].lifetime`, `steps[].agent` | as F1 → `div.lf`, `span.lfn` | `--f-agent` |
| F4 | An output read at two or more later stages: a bar from the stop that makes it to the last that reads it, "made" at the one and the keys it is read in at each reader (wide), or a rail as long (narrow) | `[step.<id>.outputs.<name>]`, `{{ steps.<id>.outputs.<name> }}` | `Step.Out`, the parsed templates | `steps[].outputs[].read_by`, `steps[].reads[]` | as F1 → `div.lf.chain > span.lw` | `--f-<kind>` of the step that makes it |
| F5 | Narrow: "Lives for" over the rails, at most 5 of them, numbered, the right edge reserving 14 px and 9 px per rail. Under the map, the key to them: one numbered line for each, past the fifth too, with where the file says it and how long it lives | as F1-F4 | as F1-F4 | as F1-F4 | `map-narrow.ts: draw()`, `lifeKey()` → `p.cap.rcap`, `div.lkey > ol > li` | as F1-F4 |

### Facts

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| X1 | A badge at the disc's top left with the step's place in the file; none on a terminus | order of `[step.*]` | index in `File.Steps` | `steps[].number` | `marks.ts: stop()` → `.si > span.no` | `--edge`; `--accent` when picked |
| X2 | Short facts under the name, joined by " · ": `until <condition>`, `timeout`, `accept_exit`, `input.kind`, the agent, the decision model, `method`, `tool`, `runtime`, `cwd`, `brief <file>`, `for_each · at most N items`; else `gives <outputs>`. A terminus: its first three names, or none | those keys | `Step.Until`, `.Timeout`, `.AcceptExit`, `.Input.Kind`, `.Agent.Name`, `.Cwd`, `.Brief`, `.ForEach`, `.Out` | `steps[].until`, `.timeout`, `.keys[]`, `.agent`, `.brief.path`, `.for_each`, `.outputs[]`; `inputs[]`, `outputs[]` | `words.ts: facts()`; `marks.ts: label()` → `span.tg` | `--muted` |
| X3 | Narrow only: the description, clamped to two lines; for a terminus what it is | `[step.<id>].description` | `Step.Description` | `steps[].description` | `words.ts: describe()`; `marks.ts: label()` → `span.vd` | `--muted` |

## The line

A stop is one `<button>`, words included, with `aria-pressed`: pressing it puts it in the spotlight, `sel` in the address, and pressing the picked stop ends the spotlight. On a stop the arrow keys move the focus along the line's order (`layout.ts: of()`), Home and End to the termini, and the spotlight moves with it; Escape ends it. The wide map draws when its box is at least 0.85 of its natural width, or 1000 px or wider (`map.ts: wideFits()`); the narrow map otherwise. The tracks' SVG is `aria-hidden`.

Under the spotlight a stop with the keyboard focus stays full, not dimmed, because opacity would dim its `--accent` ring with it and take away the ring's contrast. Only Tab puts the focus on a stop that is not picked, since the arrow keys move the spotlight with the focus.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| L1 | A stop: a 42 px disc with the kind's picture, the name, then the kind word (wide) or the kind's pill (narrow); a kind the theme has no fill for draws in `--edge` | `[step.<id>]`, `kind` | `Step.Name`, `Step.Kind` | `steps[].name`, `.kind` | `marks.ts: stop()`, `label()`, `pill()`; `map-wide.ts: draw()`, `map-narrow.ts: draw()` | `kit.mini(kind, 28)`, `kit.icon(kind)`, `--card`, `--edge`, `--k-<kind>`, `--f-<kind>` |
| L2 | The `inputs` terminus: a rounded square (12 px corners) with the door | `[inputs.static.*]`, `[inputs.derived.*]` | `File.Static`, `File.Derived` | `inputs[]` | `marks.ts: stop()`, class `term` | `kit.mini("inputs")`, `--k-inputs` |
| L3 | The `outputs` terminus: a rounded square with a bullseye, labelled `[outputs.*]` | `[outputs.*]` | `File.Outputs` | `outputs[]` | `marks.ts: stop()`, `picture()`; the bullseye is the page's own SVG | `--edge` |
| L4 | A track: one 5 px line with round caps and 12 px rounded corners per drawn need. A need another need already implies is not drawn; a step with no need is joined from `inputs`, and every step no step needs to `outputs` | `[step.<id>].needs` | `Step.Needs` | `steps[].needs` | `layout.ts: drawn()`, `of()`, `edges()`; `marks.ts: track()`, `roundedPath()` | `--edge`; `--accent` when `.near` |
| L5 | A pass-through lane: a track over several stages takes a lane of its own in each stage between, so it never runs through a stop | as L4 | as L4 | as L4 | `layout.ts: of()` | as L4 |
| L6 | Fork dot: a hollow circle of radius 4.5 where two or more tracks leave one stop, one per stop | two or more steps naming the same step in `needs` | `Step.Needs` | derived in `layout.ts` (`outs > 1`) | `marks.ts: forkDot()` | `--panel` fill, `--edge` ring |
| L7 | Join dot: a filled circle where two or more tracks arrive at one stop, one per stop | one step with two or more drawn `needs` | `Step.Needs` | derived in `layout.ts` (`ins > 1`) | `marks.ts: joinDot()` | `--edge` |
| L8 | Gate bar: a 4 px bar, 22 px long, across the line 7 px past the disc | `kind` is `shell-gate`, `agent-gate` or `script-gate` | `spec.IsGate(Step.Kind)` | `steps[].gate` | `marks.ts: gateBar()` | `--k-shell-gate` |
| L9 | Dashed ring: the stop has a `when` | `[step.<id>].when` | `Step.When` | `steps[].when` | `marks.ts: stop()`, class `cond` | `--edge` |
| L10 | Fan-out: the disc becomes a capsule and thin 2 px tracks part at a fork dot and meet at a join dot, one per slot. They count the smaller of the step's lowest `max_parallel` and `maxItems`, at most 8 and at least 2, or 3 when the file gives neither, which no text states | `[step.<id>].for_each` on a step that is not a `looprail` step; `[limits.*].max_parallel`; `maxItems` of what `for_each` names | `Step.ForEach`, `Step.ForEachRef`; `Step.LimitKey()`, `File.AgentLimitKey()`, `Step.DecisionLimitKeys()`; `Declaration.Schema` | `steps[].for_each.max_items`, `.limit_keys`, `limits[]` | `layout.ts: fanCount()`, `limit()`, `eachAtOnce()`; `marks.ts: fan()`, `fanDots()` | `--edge` |
| L11 | Stacked ring: `for_each` over a `looprail` step; a second ring offset up and right, no fan | `for_each` and `looprail` on one step | `Step.ForEach`, `Step.Looprail` | `steps[].for_each`, `.runs` | `marks.ts: stop()`, class `each` | `--card`, `--edge` |
| L12 | Way back: a 2.6 px dashed arrow from a step to its `on_fail` target, with an arrowhead; over or under the line on a wide map, overlapping ones 20 px apart; down the left edge on a narrow one. When `on_fail` sends a gate's rejection ahead, the same arrow points forward | `[step.<id>].on_fail`, `max_loops` | `Step.OnFail`, `Step.MaxLoops`, `Step.Ahead` | `steps[].on_fail.step`, `.ahead` | `marks.ts: wayBack()`; the arrowhead from `looprail.kit.defs` | `--fail`; the shared `drift` animation of `base.css`, still under reduced motion |
| L13 | Nested chip under a `looprail` stop: the looprail icon, the base name of the file it runs, "N steps", " · for each item" with a `for_each`, and "Dive in ›", named "Dive in: `<child name>`, `<file>`, N steps". Where it sits and how big it is are under the table | `[step.<id>].looprail`, `for_each` | `Step.Looprail`, `Step.Child`, `len(Step.Child.Steps)` | `steps[].runs.file`, `.runs.path`, `.for_each`; `files[k].name`, `.steps.length` | `marks.ts: nestChip()`, `nests()`; `map-wide.ts: columns()`, `draw()` → `.sw.nestw > button.nest[data-nest]`; `map-narrow.ts: draw()` → `.vnest`; `app.ts: dive()` | `kit.icon("looprail")`, `--k-looprail` tint, dashed border |
| L14 | Hover and focus turn the disc's ring and the tracks that touch the stop `--accent`. A picked stop has an `--accent` ring and name; other stops dim to 40 %, its neighbours (one track or one `on_fail` away) to 80 %, the tracks that miss it to 30 %; a stop with the keyboard focus stays full | none | none | none | `linemap.css`; `map.ts: near()`, on `pointerover` and `focusin`; `spotlight.ts: mark()`, `neighbours()` | `--accent` |
| L15 | The demo's "signal" arrow. **Not shipped**: the file does not say who sends a signal, so no arrow, row or key entry is drawn | none | none | none | none | none |

The nested chip (L13):

- On the wide map it sits under the stop in its stage, which widens to 188 px, and is at least 40 px high in the window.
- On the narrow map it sits under the stop's row, full width, and is 44 px high.
- It covers no other stop. Where it shares its stage with another lane, the lanes sit 168 px apart.
- A file the document does not hold draws as a static "file not found" chip. That never happens for a file `spec` accepted.

## Trail bar

The bar shows only when dived in, over every page.

- Diving into a looprail step (L13) adds its name to `at` in the address. The Line map, State and Setup then draw the looprail it runs, by the same code.
- The header still names the root (H5), and State and Setup name the child in their heads.
- A dive, Back and a crumb each end the spotlight, the marks and the State page's key. Each adds one entry to the history and jumps to the top with no animation.
- After a dive or Back the focus is on Back, or, back at the root, on the chip dived from.
- The browser's Back, Forward and a reload come back to the dive.
- A pick in another looprail, from a link, dives there first (`app.ts: select()`).

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Back, "‹ Back", 40 by 40 px at least, named "Back to `<file>`" (the root's name one level down): it goes up one level | none | none | none | `trail.ts: drawBar()` → `#lmap-trail button.lmap-back[data-at]`; `app.ts: dive()` | `--line`, `--fg`; the bar `--k-looprail` |
| T2 | The trail: the root's name, then "step · file" for each level, each a link to its level at least 40 px high, the last bold and marked `aria-current="location"`. It wraps, one crumb per level, and never scrolls sideways; the root's name is never clipped | each level's `[step.<id>].looprail` | `Step.Name`, `Step.Looprail` | `steps[].name`, `steps[].runs.path` along the `at` path | `trail.ts: trail()` → `nav.trail`, `.crumb`, `.tr-s`, `.tr-f`, `.sep` | `--muted`, `--fg`, `--accent` on focus |
| T3 | The head of the child's Line map: "`<step>` runs `<child name>` once", or "once for each item of `<for_each>` (at most N), all at once", then the child's path, its step count and its input count | parent's `[step.<id>].for_each`, child's `[metadata].name` | `Step.ForEach`, `Step.Child.Name`, `len(Child.Steps)`, `len(Child.Static)` | parent `steps[].for_each.text`, `.max_items`; child `files[k].name`, `.path`, `.steps.length`, `.inputs[]` of `group: "static"` | `trail.ts: childHead()`, written into `#lmap-mhead` by `map.ts: draw()`; `syntax.ts: text()`, `path()` | `kit.mini("looprail", 22)`, `--muted` |

## State page

One card per `[state.*]` key of the looprail shown, the child's once dived in (`state-page.ts: draw()`). A step is a link to the Line map with that step in the spotlight, as one entry of the history. `#state=<key>` opens the page at a key; a state chip of the spotlight card (P7) and a key of the full card (K8) go there.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| SP1 | The heading "State" and one sentence naming the looprail shown, or "`<name>` keeps no state." | `[state.*]` | `File.State` | `state[]`, `files[k].name` | `state-page.ts: draw()`, `head()` → `.lmap-phead[data-head="state"]` | `--fg`, `--muted` |
| SP2 | A key's card: `state.<key>`, its schema in words and its default | `[state.<key>].schema`, `.default` | `StateValue.Name`, `Declaration.Written`, `Declaration.Schema` | `state[].name`, `.schema`, `.default` | `state-page.ts: key()` → `li.skey[data-state] .inname`; `card.ts: typeOf()`, `words.ts: schemaWords()` | `--mono`; `--syn-key`, `--syn-type`, `--syn-number` |
| SP3 | "Steps on the map", 40 px high: the Line map, as one entry of the history, with the steps that set, append or read the key marked and the rest dimmed (B5) | none | none | `state[].set_by`, `.appended_by`, `.read_by`, `.file_read_by` | `state-page.ts: key()` → `button.chip[data-touch]`; `app.ts: setTouch()`; `spotlight.ts: mark()` | `--accent` |
| SP4 | The key's description | `[state.<key>].description` | `Declaration.Description` | `state[].description` | `state-page.ts: key()` → `p.idesc` | `--fg` |
| SP5 | "written by": each step that sets it, then each that appends to it, as links, or "no step" | `state_update` of a step | `Step.Updates` | `state[].set_by`, `.appended_by` | `state-page.ts: rows()` → `[data-row="written"]` | step links `--accent` |
| SP6 | "read by": the steps whose templates read it, "in a template", then the steps whose command reads the whole state file, or "no step" | `{{ state.<key> }}`; `$LOOPRAIL_STATE` in `run` | the parsed templates | `state[].read_by`, `.file_read_by` | `state-page.ts: rows()` → `[data-row="read"]` | as SP5 |
| SP7 | "output": each `[outputs.*]` taken from it, a link to the outputs terminus | `[outputs.<name>].from` | `Output.From` | `state[].outputs` | `state-page.ts: rows()` → `[data-row="output"]` | as SP5 |
| SP8 | The key's lines of the file, folded under "TOML" (or "JSON"), whose summary is 40 px high | `[state.<key>]` | none | `state[].source_span`, `files[k].source` | `state-page.ts: key()` → `details.sch`; `source.ts: block()` | as V1-V3 |
| SP9 | The key the address names is ringed `--accent` and comes into view in the middle of the window, at once | none | none | `state` in the address | `state-page.ts: draw()` → `li.skey.on`; `app.ts: settle()` | `--accent` |

## Setup page

What the looprail shown sets up around its steps, the child's once dived in (`setup-page.ts: draw()`): one block per table, each left out when the file has none, and "Environment and secrets", always drawn. No value the masking hid is on the page.

- A step is a link to the Line map with that step in the spotlight.
- A table is a link to its block: `block=<table>` in the address, the block in view and the focus on its heading (`app.ts: setBlock()`). A table of another looprail of the dive goes to that looprail's Setup page.
- On a folder's page a chooser of its looprails, each 40 px high, comes first, with the one shown `aria-current="page"`.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| U1 | The heading "Setup", "What `<name>`, `<file>`, sets up around its steps.", and the blocks in their order: Temp folders, Config, Environment and secrets, Inputs, Values that travel, Limits, Named agents, Operator, Outputs, then each other table. On a folder's page the chooser comes first | none | `File.Path` | `files[k].path`, `.name`; `folder.entries` | `setup-page.ts: draw()`, `head()`, `group()`, `chooser()` → `.groups > .group[data-block]`, `.chooser a.fl` | `--fg`, `--edge` headings |
| U2 | "Temp folders · [config.tmpdirs]": each name, "environment variable of every step" | `[config.tmpdirs.<NAME>]` | `Config.Tmpdirs` | `tmpdirs[]` | `setup-page.ts: tmpdirs()` | `--muted` |
| U3 | "Config · [config]": every other key and its value, as written | `[config]` | `Config.EnableNix` and any later field | `config[]` | `setup-page.ts: config()`; `card.ts: valueOf()` | `--syn-*` |
| U4 | "Inputs · [inputs.*]": each name, its schema in words or what it is derived from, its default, its description and "Read by" | `[inputs.static.<name>]`, `[inputs.derived.<name>]` | `File.Static`, `File.Derived` | `inputs[]` | `setup-page.ts: inputs()` | as SP2 |
| U5 | "Values that travel": each output that steps of two or more later stages read, who makes it and who reads it, in which keys | `[step.<id>.outputs.<name>]`, `{{ steps.<id>.outputs.<name> }}` | `Step.Out`, the parsed templates | `steps[].outputs[].read_by`, `steps[].reads[]` | `layout.ts: lives()`; `setup-page.ts: travel()` → `ol.life` | step links |
| U6 | "Limits · [limits.*]", across the page: each key, `max_parallel` as a row of slots, at most 16 drawn, with the number beside them, or "nothing caps it". The slots this file can take at once are filled, in the fill of the kind of its first step. Then the steps that count against it | `[limits.*].max_parallel` | `File.Limits`, the key functions of `limits.go` | `limits[]` | `setup-page.ts: limits()`, `filled()` → `table.limits`, `span.slots > i.on` | `--f-<kind>` via `--kf`, `--edge` |
| U7 | "Named agents · [agents.*]": each name, its lifetime, the looprail it is defined in when another, each `llm` row's keys, "Used by" and "The run's operator" | `[agents.<name>]`, `[[agents.<name>.llm]]` | `File.NamedAgents`, `LLM` | `agents[]` | `setup-page.ts: agents()` | `--syn-*` |
| U8 | "Operator · [operator]": `agent = …`, then its own lines, which hold every key the file sets, and its brief | `[operator]` | `File.Operator` | `operator.agent`, `.brief`, `.source_span` | `setup-page.ts: operator()`; `source.ts: block()` | `--syn-*` |
| U9 | "Outputs · [outputs.*]": each name, where it is taken from, and its description | `[outputs.<name>]` | `File.Outputs` | `outputs[]` | `setup-page.ts: outputs()` | `--syn-*` |
| U10 | One block for each other table, titled `[<table>]`, holding its own lines of the masked source, so a server header reads `"‹hidden›"` | `[harnesses.*]`, `[decision-models.*]`, `[decision-providers.*]`, `[mcp-servers.*]`, `[runtimes.*]`, and any later table | `File.Harnesses`, `.DecisionModels`, `.DecisionProviders`, `.MCPServers`, `.Runtimes` | `tables[]` but `metadata` and `config` | `data.ts: otherTables()`; `setup-page.ts: otherTables()`; `source.ts: block()` | as V1-V3 |
| U11 | "Environment and secrets", across the page, after Config and before Inputs: its sentence, its groups in order, and with no row "`<name>` sets no environment variable, sends no request header and reads none from the environment." A table link goes to its block | `env` of a step, `headers`, `until.api.headers`, `[mcp-servers.*]`, `[decision-providers.*].auth_env`, `[config.tmpdirs]`, `{{ env.* }}` | `Step.Env`, `Step.Headers`, `WaitAPI.Headers`, `MCPServer`, `DecisionProvider.AuthEnv`, `Config.Tmpdirs`, `Step.EnvRefs` | `files[k].env[]`, `hidden` | `setup-page.ts: environment()` → `.group.wide[data-block="env"]`, `.eg[data-group]`, `a.bl[data-block]`; `app.ts: setBlock()` | `--fg`, `--muted` |
| U12 | "Set for a step": one row per step and variable, its value `‹hidden›`, where (the step and `env`) and used by | `[step.<id>].env` | `Step.Env` | `env[]` of `group: "set"` | `setup-page.ts: envRow()` → `li.env[data-group="set"]` | `t-hid`; links `--accent` |
| U13 | "Sent with a request": one row per header and client secret, its value `‹hidden›` with "takes `env.X`", or the template when it is only placeholders | `headers`, `until.api.headers`, `[mcp-servers.<name>].headers`, `.auth.client.secret` | `Step.Headers`, `WaitAPI.Headers`, `MCPServer.Headers`, `MCPClient.Secret` | `env[]` of `group: "request"` | `setup-page.ts: envRow()`; `syntax.ts: text()`, `hidden()` | `t-hid`; `--syn-placeholder`, `--syn-ref` |
| U14 | "Taken from looprail's environment": one row per variable, "set outside the file", every place that names it, and used by; no value | `{{ env.<NAME> }}`; `[decision-providers.<name>].auth_env` | `Step.EnvRefs`, `MCPServer.EnvRefs`, `DecisionProvider.AuthEnv` | `env[]` of `group: "environment"` | `setup-page.ts: envRow()` | `--mono`; links `--accent` |
| U15 | "Provided by looprail": each temp folder, a link to Temp folders, and each `LOOPRAIL_` variable a command reads, dashed and "found in the command's text"; "looprail sets it when the run starts"; no value | `[config.tmpdirs.<NAME>]`; `$LOOPRAIL_*` in `run`, `until.command` | `Config.Tmpdirs`; `spec.ReservedEnvPrefix` | `env[]` of `group: "provided"` | `setup-page.ts: envRow()`, `found()` | `--muted` |
| U16 | "Read in a command (a reading of the text, not a declaration)": one row per other variable a command reads, with a dashed outline and "found in the command's text"; no value | `$NAME`, `${NAME}` in `run`, `until.command` | none: the scan of `scan.go` | `env[]` of `group: "command"` | `setup-page.ts: envRow()` → `li.env.found` | dashed `--line`; `--muted` |
| U17 | One line, 40 px high, per `looprail` step whose looprail has rows: "`<step>` runs `<file>`: N names", which dives in and opens that looprail's Setup page at this block | `[step.<id>].looprail` | `Step.Child` | `env_below[]` | `setup-page.ts: environment()` → `a.dive[data-below]`; `app.ts: dive()` | `--k-looprail`, `--accent` |

## Spotlight card

The card of the stop in the spotlight (`app.ts: select()`). It moves with the spotlight: another stop, the strip's ← and →, the arrow keys on a stop, or a step link of the card. A step link that had the focus puts it on the stop it names. A click on a step link with Ctrl, Meta, Shift or Alt follows its address instead, so it opens in a new tab or window.

The spotlight ends, and the focus goes back to its stop, with the same stop pressed again, Escape, a tap on the empty map, the strip's ✕ or the card's ✕ (`map.ts: listen()`). Escape first closes the full card, when `card=1`, and puts the focus on "Full card". Back, Forward and a reload come back to the pick, as `sel` in the address.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | The card, `role="group"`, labelled "`<stop>`, in the spotlight". On the narrow map it sits in the line, the next sibling of its stop's row; on the wide map under the whole line, below every stop and name, centred on its stop and clamped to the map, with a tab at the stop | the picked `[step.<id>]` | `Step` | `steps[]` entry | `spotlight.ts: card()`, `div.spot[data-spot]`; `place()` on the wide map; `map-narrow.ts: draw()` | `--card`, 1 px `--accent`, shadow from `--ink` |
| P2 | Wide only: the dotted lead from the stop down to the card, and the head row: the stop's shape, name and kind pill | none | none | none | `spotlight.ts: place()` → `path.spl`; `card()` → `p.sp-h` | `--accent` |
| P3 | ✕, 40 by 40 px, named "End the spotlight" | none | none | none | `spotlight.ts: card()` → `button.sp-x[data-clear]` | `--muted` |
| P4 | The description; for `inputs` "What `<name>` takes in.", for `outputs` "What a run gives back." | `description` | `Step.Description` | `steps[].description` | `spotlight.ts: card()` → `p.sp-d` | `--fg` |
| P5 | Rows "needs", "unlocks" (each "nothing" when empty) and "at once with" (only when the stage has other steps), each a list of step links that move the spotlight; none on a terminus | `needs`; other steps' `needs`; same stage | `Step.Needs` | `steps[].needs`; derived in `layout.ts` | `spotlight.ts: card()`; `layout.ts: dependents()`, `atOnce()` → `dl.sp-f`, `a.sl[data-key]` | `--accent` links |
| P6 | One row for each of `when`, `until`, `timeout`, `accept_exit`, `on_fail` (with `max_loops`), `for_each`, `cwd`, `agent`, `brief`, `looprail` the step sets, as written; a masked value is `‹hidden›`, with what it takes beside it | those keys | `Step.When`, `.Until`, `.Timeout`, `.AcceptExit`, `.OnFail`, `.MaxLoops`, `.ForEach`, `.Cwd`, `.Agent`, `.Brief`, `.Looprail` | `steps[].when`, `.until`, `.timeout`, `.on_fail`, `.for_each`, `.agent`, `.brief`, `.runs`, `.keys[]`, `.reads[]`; `hidden` | `card.ts: remarks()`; values through `syntax.ts: text()`, `toml()`, `path()` | `--syn-*`; `t-hid` for a masked value |
| P7 | State chips, here buttons: `=` sets, `+` appends, the eye a template reads, each opening the State page at that key; a dashed eye `$LOOPRAIL_STATE`, no button, when its command reads the whole state file | `[step.<id>.state_update]`; `{{ state.<key> }}`; `$LOOPRAIL_STATE` in `run` | `Step.Updates`; the step's parsed templates | `steps[].state_update[]`, `.reads[]` `scope: "state"`, `.reads_state_file` | `marks.ts: stateChips()` → `button.sc[data-state]`, `span.sc.imp`; `app.ts: setState()` | `--accent` |
| P8 | Buttons "Full card" and "TOML", 40 px high: they set `card=1`, and `view=toml` for TOML, in the address, and closing the card or ending the spotlight drops both | none | none | none | `spotlight.ts: card()` → `p.sp-b > button[data-card]`, `[data-view="toml"]`; `app.ts: select()` | `--line` |

## Full card

Everything the file says about the stop in the spotlight (`card.ts: draw()`), in the Card view or the TOML view (JSON for a looprail written as JSON).

- At 900 px and wider it is a panel under the map, `#lmap-insp`, which shows the looprail's overview while nothing is picked.
- Below 900 px it is a bottom sheet over the scrim `#lmap-scrim`, open only with `card=1` in the address.
- "Full card" and "TOML" on the spotlight card open it. Close, the scrim and Escape close the sheet and leave the spotlight on, with the focus on "Full card".
- The Card / TOML switch writes `view=toml` in the address, with `card=1` for a stop's card and alone for the overview, so Back, Forward and a reload come back to it.
- Every value is coloured by `syntax.ts`, each kind of token by its own `--syn-*` variable (7.11).
- An `api` step's Configuration (K5) shows `method` and `url`, then `headers` and `body`, then the attempt keys `timeout`, `retries` and `retry_delay` (7.1).

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | The panel under the map (≥ 900 px), or the bottom sheet, at most 78 % of the window high, over a scrim, with a sticky "Close ✕" named "Close" (< 900 px) | none | none | none | `map.ts: draw()` writes `#lmap-insp`, `#lmap-scrim`; `card.ts: draw()`, `button.sheet-x[data-close]` | `--bg`, `--line`, `--ink` at 35 % scrim |
| K2 | Crumbs: the root's name › each step dived through › this stop, the last `aria-current="location"` | each level's `[step.<id>].looprail` | `Step.Name`, `Step.Looprail` | `files[root].name`, the `at` path | `card.ts: crumbs()` → `nav.crumbs` | `--muted` |
| K3 | Head: name, kind pill, `for_each` pill with `#icon-foreach`, and the Card / TOML switch, each button 40 px and `aria-pressed` | `kind`, `for_each` | `Step.Kind`, `Step.ForEach` | `steps[].kind`, `.for_each` | `card.ts: head()`, `views()` → `.chead`, `h2.name`, `.pill.foreach`, `.vseg button[data-view]` | `kit.icon(kind)`, `#icon-foreach`, `--k-<kind>`, `--accent` |
| K4 | Section "Order": step n of m and its stage, needs, unlocks, at once with, fan-out ("one `<agent or run>` for each item, up to `<limit>` at once"), limit | `needs`, `for_each`, `[limits.*]` | `Step.Needs`, `Step.ForEach`, `Step.LimitKey()`, `File.Limits` | `steps[].number`, `.needs`, `.for_each`, `.limit_keys`, `limits[]` | `card.ts: order()` | `--muted` notes |
| K5 | Section "Configuration": the rows of P6, the agent's lifetime and llm rows in the file's format, then `method`, `url`, `run`, `input`, `ask` and every other key of the step, each by its role; `env` and `headers` as rows of name and value, a masked value `‹hidden›` with "takes `<reference>`" | every key of `[step.<id>]` but `description`, `needs`, `outputs`, `state_update` | the matching `Step` fields; `File.NamedAgents` | `steps[].keys[]` with its `role`, `agents[]`, `env[]` | `card.ts: configuration()`, `pairs()` | every `--syn-*`; `t-hid` for a masked value; `--code` blocks |
| K6 | Section "Reads": each input, step output, state key, `each` and `env` the step's templates read, with its schema in words, the keys it is read in and its description; `$LOOPRAIL_STATE` when its command reads the state file | `{{ … }}` in the step's keys and brief | parsed templates | `steps[].reads[]`, `.reads_state_file` | `card.ts: reads()`; `words.ts: schemaWords()` → `span.type .hl` | `--accent` refs; schema words `--syn-key`, `--syn-type`, `--syn-number` |
| K7 | Section "Writes": each output with its schema in words, those its kind or its looprail gives marked so, and "Used by" | `[step.<id>.outputs.*]`; kind outputs | `Step.Outputs`, `spec.KindOutputs` | `steps[].outputs[]` (`own`, `read_by`), `outputs[].from` | `card.ts: writes()` | as K6 |
| K8 | Section "State": set, append and reads rows; each key a button to the State page at it | `state_update`, `{{ state.* }}`, `$LOOPRAIL_STATE` | `Step.Updates` | `steps[].state_update[]`, `.reads[]`, `.reads_state_file` | `card.ts: state()`, `skey()` → `button.sk[data-state]`; `app.ts: setState()` | `--accent` |
| K9 | Section "Runs a looprail": the child's name, path, step count and description, how often, its inputs, and its steps as links that dive into it | `looprail`, `for_each` | `Step.Child` | `steps[].runs`, `files[k]` | `card.ts: runs()` → `.runhead`, `ul.substeps` | `--k-looprail` |
| K10 | Section "Brief": the brief file's path and its text, as Markdown | `brief`, `brief_text` | `Step.Brief`, `Step.BriefText` | `steps[].brief.path`, `.text` | `card.ts: brief()`; `syntax.ts: markdown()` → `pre.brieftext` | `--syn-placeholder`, `--syn-ref`, `--syn-comment`, `--syn-punct`; headings `--fg` at 700 |
| K11 | Terminus cards: "Inputs" (each with its schema or what it is derived from, its default, its description and "Read by") and `[config]`; "Outputs" (each with `from` and its description) | `[inputs.*]`, `[config]`, `[outputs.*]` | `File.Static`, `File.Derived`, `File.Config`, `File.Outputs` | `inputs[]`, `config[]`, `tmpdirs`, `outputs[]` | `card.ts: terminus()` | as K6 |
| K12 | The overview card, while nothing is picked (wide only): description, path, `spec_version`, a count pill per kind, "In order", "Reading this page" | `[metadata]`, `[step.*]` | `File.Name`, `.Description`, `.SpecVersion`, `.Steps` | `files[k].name`, `.description`, `.spec_version`, `.steps` | `card.ts: overview()` → `article.card.k-overview`, `.counts`, `ul.substeps` | `kit.icon(kind)`, `--edge` |

## TOML view

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| V1 | The stop's own lines of the file, with the caption "`<path>` · lines a to b" | the lines of `[step.<id>]` and its sub-tables | none: spans are computed in `source.go` | `steps[].source_span`, `files[k].source` (masked) | `source.ts: block()` → `figure.srcf > figcaption + div.src` | `--code`, `--muted` |
| V2 | The gutter of file line numbers, which stays in place while a long line scrolls inside the block | none | none | `source_span.start` | `source.ts: block()` → `pre.gut`, `position: sticky` | `--muted` at 70 %, `--line` |
| V3 | The coloured lines, which take the keyboard's focus; a masked value reads `"‹hidden›"` | the file's text | none | `files[k].source` | `syntax.ts: toml()`, `json()` → `pre.code[tabindex=0] .hl` | `--syn-key` (keys, and table headers at 600), `--syn-string`, `--syn-number`, `--syn-comment`, `--syn-punct`, `--syn-placeholder`, `--syn-ref`; `t-hid` |
| V4 | The brief under the step's lines, when it has one | `brief` | `Step.BriefText` | `steps[].brief.text` | `card.ts: brief()` | as K10 |
| V5 | The TOML of a terminus (every `[inputs.*]` or `[outputs.*]` table) and of the overview (`[metadata]`, `[config]`) | those tables | none | `inputs[].source_span`, `outputs[].source_span`, `tables[]` | `source.ts: block()`; `card.ts: terminus()`, `overview()` | as V1–V3 |

## Key to the map

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| G1 | "Key to the map", folded under the map | none | none | none | `legend.ts: draw()` writes `#lmap-legend details` | `--muted`, `--edge` |
| G2 | "Kinds": the shape of `inputs` and of each kind this looprail uses | `kind` | `Step.Kind` | `steps[].kind` | `legend.ts: draw()` | `kit.mini(kind, 20)` |
| G3 | "Tracks": needs, one slot of a for_each, the way past when `when` is false, on_fail | none | none | none | `legend.ts: draw()` | as L4, L10, L12 |
| G4 | "Marks": fork, join, gate, dashed ring, the number badge (X1) | none | none | none | `legend.ts: draw()` | as L6–L9 |
| G5 | "State": sets, appends, a template reads, reads the whole state file, becomes an output | none | none | none | `legend.ts: draw()` | `--accent`, `--on-accent`, `--muted`, `--edge` |

## Footer

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| Z1 | Footer: "Rendered by looprail render from `<file>`.", "A static reading of the file: what the looprail is set to do, not a run of it." and the version | the file's path | `File.Path`; `render.Version` | `files[k].path` of the looprail shown, `version` | The template's `footer.lmap-foot`; `app.ts: head()` | `--muted` |

## Representative keyboard walks

`TestWalkSelection` holds this table to at most four files, each of which has the feature of its row, and covering between them split and join, fan, return path, nested, long or overflowing names and layered state, with nested and return path under reduced motion too. `TestTheKeyboardWalksTheLine` loads each file once at each width, eight loads; `TestTheWalkHoldsStillUnderReducedMotion` the files of the rows that say both.

`TestLineComponents` walks the same files in jsdom at both widths, with the same arrow, strip, card and step-link actions as `keys.ts`, all 16 layer combinations per distinct file, and every dive into a nested address. `TestLineModels` holds the address round trip, the moves and the marks of each set on every input, with no page.

| Feature | File | Motion |
| --- | --- | --- |
| split/join | `testdata/lines/lines.toml` | normal |
| fan | `testdata/lines/lines.toml` | normal |
| return path | `testdata/lines/lines.toml` | both |
| nested | `testdata/nested/root.toml` | both |
| long/overflowing | `testdata/shell/long.toml` | normal |
| layered state | `testdata/layers/layers.toml` | normal |

## Visual row pages

`TestEachRowIsDrawn` loads in Chromium only the pages of `rowPages` in `page_test.go`: `layers/layers.toml`, `lines/lines.toml`, `env/env.toml` and the folder `nested/`. Between them they draw every layer, every kind of track, state keys, lifetimes, a Setup page with every group of variables, a dive two levels deep and a picker of several files.

`TestRowComponents` runs every check in jsdom on those and on `shape/a.toml`, `kinds/kinds.toml` and `shell/long.toml` (`componentRowPages`). They add `[config]`, `one_of`, a stacked ring, a stop of every kind and a long name. `TestRowPageSelection` holds the seven to every feature of `rowFeatures` that any page of `testdata/` has.
