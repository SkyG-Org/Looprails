# The line map page, visual by visual

Each row is one element the page draws: what it shows, where the looprail file says it, the field of the definition document it is drawn from, and the TypeScript module and function under `ts/linemap/` that draws it. The doc comment of each drawing function names the rows it draws.

`TestEachRowIsDrawn` in `page_test.go` has a sub-test per row id, run at 390 px and at 1440 px on the pages of every fixture of `testdata/`; the checks are in `testdata/checks/rows.js`, and each takes what it expects from the fixture's definition document. `TestEveryRowHasASubTest` reads the ids from the tables here and fails when one has no check, or a check no row.

Beside the rows, `map_test.go` holds five things.

- `TestEveryLooprailFileDraws` renders the page of every looprail file of `.agents/looprails/` and `docs/examples/` and of every fixture, and finds a looprail in its definition document. It loads no browser: the checks of how a page draws (`testdata/checks/any.js`) run in the one load of each page at each width and motion mode that the two walks below make, so running this test alone does not run them. They check the line before the walk, and after it dive into every looprail step, at any depth, and back out.
- `TestEveryLooprailStepRunsAFileOfTheDocument` holds every looprail step of them to a file of the document, so the chip's "file not found" form is never drawn for a file `spec` accepted.
- `TestTheKeyboardWalksTheLine` loads each of them at both widths once, runs the checks of `any.js`, and walks the line with the keyboard (`testdata/checks/keys.js`). It moves the spotlight and ends it in every way it moves and ends, and dives with Enter on a nested chip and comes back with Enter on Back.
- `TestTheWalkHoldsStillUnderReducedMotion` takes the same walk under reduced motion, and holds the page still, with a stop picked and dived in too. The web check runs each of the two walks on its own, so that each stays within its timeout.
- `TestEveryKindHasAStepInTheKindsFixture` holds `testdata/kinds/kinds.toml` to a step of every kind of `spec.Kinds`.

`TestTheColoursFollowTheTheme` in `page_test.go` holds the page's background, a track and a string token of the TOML view to their variables in every style, mode and colour-vision correction of the sheets (`testdata/checks/theme.js`). `TestOnlyThePageUsesTheSyntaxColours` in `boundary_test.go` finds no `--syn-*` outside `theme.css` and the page, and `TestNoTokenTakesAKindsColour` in `colours_test.go` no `--k-*` or `--f-*` inside `.hl`.

Columns:

- **In the file**: the table and key of the looprail file.
- **Go today**: the type and field in `internal/spec/`.
- **Definition field**: the field of the definition document, `Definition` in `definition.go`.
- **New**: the module under `ts/linemap/` and its function, or the template, `assets/page.html.tmpl`.
- **Theme**: the theme variables of `theme.css`, or the shared shape or icon.

## Header and menu

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | The looprail's name, a link to the Line map | `[metadata].name` | `File.Name` | `files[root].name` | The template's `#lm-name`; `app.ts: head()` | `--fg`, `--accent` on hover |
| H2 | The file's path and its description, the description clipped to two lines under 900 px | the file's path; `[metadata].description` | `File.Path`, `File.Description` | `files[root].path`, `.description` | `#lm-path`, `#lm-lead`; `app.ts: head()` | `--muted`, `--mono` |
| H3 | The menu: Line map, State, Setup, the page shown marked `aria-current="page"` | none (page chrome) | none | none | The template's `nav.lm-menu a[data-page]`; `app.ts: pages()`, `setPage()`; `address.ts: read()`, `write()` | `--accent`, `--on-accent`, `--line` |
| H4 | The Theme button and its dialog | none | none | none | The template's `#theme-open`; the dialog is `common/theme.ts`, carried through `render.SharedScript("common/theme.js")`, not rewritten | the shared dialog's own, in `theme.css` |
| H5 | The header names the **root** looprail when dived in; the tab's title and the footer name the one shown | as H1 | as H1 | `root`, or the folder's `file=`; the file at `at` for the title | `app.ts: head()`, with `data.ts: at()` | |

## Show bar

On the spotlight strip, ← is disabled on the first stop and → on the last. A press on ←, → or ✕ keeps the focus on the same button, or moves it to ✕ once that button is disabled.

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | The bar over the map that holds the strip; it sticks under the header where the header is sticky, else at the top of the window | none | none | none | `map.ts: draw()` writes `#lm-bar`; `app.ts: stick()` sets `--stick` | `--panel` at 93 %, `--line` |
| B3 | The glance strip: "N steps in M stages · up to K at once · G gates · W ways back · O ways on · A asks of a person · C nested looprails", zero counts left out. K counts the largest stage and what a `for_each` runs at once only when the file gives that number | counts over `[step.*]`: `kind`, `on_fail`, `for_each`, `needs`; `[limits.*].max_parallel`; `maxItems` | `len(File.Steps)`, `spec.IsGate(Step.Kind)`, `Step.OnFail`, `Step.Ahead`, `Step.Kind` | `steps[].gate`, `.on_fail`, `.kind`, `.for_each.max_items`, `.limit_keys`, `limits[]`, and the stages of `layout.ts` | `words.ts: glance()`; `spotlight.ts: drawStrip()` writes `#lm-strip`, `aria-live="polite"` | `--muted`; dashed `--line` border |
| B4 | The spotlight strip, in place of the glance while a stop is picked: "Spotlight", the stop's shape, its name, "step n of m" (or "where the line starts", "where the line ends"), then ← → ✕, each 40 by 40 px | the picked `[step.<id>]`, its place in the file | `Step.Name`, index in `File.Steps` | `steps[].name`, `.number`; the line's order of `layout.ts: of()` | `spotlight.ts: drawStrip()` writes `#lm-strip.lm-now.k-<kind>`, `.pk-n`, `.pk-i`, `.pk-w`, `.pk-b button[data-role=prev\|next\|clear]` | `--k-<kind>`, `--accent`, `--card` |

## The line

A stop is one `<button>`, words included, with `aria-pressed`: pressing it puts it in the spotlight, `sel` in the address, and pressing the picked stop ends the spotlight. On a stop the arrow keys move the focus along the line's order (`layout.ts: of()`), Home and End to the termini, and the spotlight moves with it; Escape ends it. The wide map draws when its box is at least 0.85 of its natural width, or 1000 px or wider (`map.ts: wideFits()`); the narrow map otherwise. The tracks' SVG is `aria-hidden`.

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
| L12 | Way back: a 2.6 px dashed arrow from a step to its `on_fail` target, with an arrowhead; over or under the line on a wide map, overlapping ones 20 px apart; down the left edge on a narrow one. When `on_fail` sends a gate's rejection ahead, the same arrow points forward | `[step.<id>].on_fail`, `max_loops` | `Step.OnFail`, `Step.MaxLoops`, `Step.Ahead` | `steps[].on_fail.step`, `.ahead` | `marks.ts: wayBack()`; the arrowhead from `looprail.kit.defs` | `--fail`; the shared `drift` animation of `shapes.css`, still under reduced motion |
| L13 | Nested chip under a `looprail` stop: the looprail icon, the base name of the file it runs, "N steps", " · for each item" with a `for_each`, and "Dive in ›", named "Dive in: `<child name>`, `<file>`, N steps". Where it sits and how big it is are under the table | `[step.<id>].looprail`, `for_each` | `Step.Looprail`, `Step.Child`, `len(Step.Child.Steps)` | `steps[].runs.file`, `.runs.path`, `.for_each`; `files[k].name`, `.steps.length` | `marks.ts: nestChip()`, `nests()`; `map-wide.ts: columns()`, `draw()` → `.sw.nestw > button.nest[data-nest]`; `map-narrow.ts: draw()` → `.vnest`; `app.ts: dive()` | `kit.icon("looprail")`, `--k-looprail` tint, dashed border |
| L14 | Hover and focus turn the disc's ring and the tracks that touch the stop `--accent`. A picked stop has an `--accent` ring and name; other stops dim to 40 %, its neighbours (one track or one `on_fail` away) to 80 %, the tracks that miss it to 30 %; a focused stop stays full | none | none | none | `linemap.css`; `map.ts: near()`, on `pointerover` and `focusin`; `spotlight.ts: mark()`, `neighbours()` | `--accent` |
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
| T1 | Back, "‹ Back", 40 by 40 px at least, named "Back to `<file>`" (the root's name one level down): it goes up one level | none | none | none | `trail.ts: drawBar()` → `#lm-trail button.lm-back[data-at]`; `app.ts: dive()` | `--line`, `--fg`; the bar `--k-looprail` |
| T2 | The trail: the root's name, then "step · file" for each level, each a link to its level at least 40 px high, the last bold and marked `aria-current="location"`. It wraps, one crumb per level, and never scrolls sideways; the root's name is never clipped | each level's `[step.<id>].looprail` | `Step.Name`, `Step.Looprail` | `steps[].name`, `steps[].runs.path` along the `at` path | `trail.ts: trail()` → `nav.trail`, `.crumb`, `.tr-s`, `.tr-f`, `.sep` | `--muted`, `--fg`, `--accent` on focus |
| T3 | The head of the child's Line map: "`<step>` runs `<child name>` once", or "once for each item of `<for_each>` (at most N), all at once", then the child's path, its step count and its input count | parent's `[step.<id>].for_each`, child's `[metadata].name` | `Step.ForEach`, `Step.Child.Name`, `len(Child.Steps)`, `len(Child.Static)` | parent `steps[].for_each.text`, `.max_items`; child `files[k].name`, `.path`, `.steps.length`, `.inputs[]` of `group: "static"` | `trail.ts: childHead()`, written into `#lm-mhead` by `map.ts: draw()`; `syntax.ts: text()`, `path()` | `kit.mini("looprail", 22)`, `--muted` |

## Spotlight card

The card of the stop in the spotlight (`app.ts: select()`). It moves with the spotlight: another stop, the strip's ← and →, the arrow keys on a stop, or a step link of the card. It ends, and the focus goes back to its stop, with the same stop pressed again, Escape, a tap on the empty map, the strip's ✕ or the card's ✕ (`map.ts: listen()`). Escape first closes the full card, when `card=1`, and puts the focus on "Full card". Back, Forward and a reload come back to the pick, as `sel` in the address.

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

- At 900 px and wider it is a panel under the map, `#lm-insp`, which shows the looprail's overview while nothing is picked.
- Below 900 px it is a bottom sheet over the scrim `#lm-scrim`, open only with `card=1` in the address.
- "Full card" and "TOML" on the spotlight card open it. Close, the scrim and Escape close the sheet and leave the spotlight on, with the focus on "Full card".
- The Card / TOML switch writes `view=toml` in the address, with `card=1` for a stop's card and alone for the overview, so Back, Forward and a reload come back to it.
- Every value is coloured by `syntax.ts`, each kind of token by its own `--syn-*` variable (7.11).

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | The panel under the map (≥ 900 px), or the bottom sheet, at most 78 % of the window high, over a scrim, with a sticky "Close ✕" named "Close" (< 900 px) | none | none | none | `map.ts: draw()` writes `#lm-insp`, `#lm-scrim`; `card.ts: draw()`, `button.sheet-x[data-close]` | `--bg`, `--line`, `--ink` at 35 % scrim |
| K2 | Crumbs: the root's name › each step dived through › this stop, the last `aria-current="location"` | each level's `[step.<id>].looprail` | `Step.Name`, `Step.Looprail` | `files[root].name`, the `at` path | `card.ts: crumbs()` → `nav.crumbs` | `--muted` |
| K3 | Head: name, kind pill, `for_each` pill with `#icon-foreach`, and the Card / TOML switch, each button 40 px and `aria-pressed` | `kind`, `for_each` | `Step.Kind`, `Step.ForEach` | `steps[].kind`, `.for_each` | `card.ts: head()`, `views()` → `.chead`, `h2.name`, `.pill.foreach`, `.vseg button[data-view]` | `kit.icon(kind)`, `#icon-foreach`, `--k-<kind>`, `--accent` |
| K4 | Section "Order": step n of m and its stage, needs, unlocks, at once with, fan-out ("one `<agent or run>` for each item, up to `<limit>` at once"), limit | `needs`, `for_each`, `[limits.*]` | `Step.Needs`, `Step.ForEach`, `Step.LimitKey()`, `File.Limits` | `steps[].number`, `.needs`, `.for_each`, `.limit_keys`, `limits[]` | `card.ts: order()` | `--muted` notes |
| K5 | Section "Configuration": the rows of P6, the agent's lifetime and llm rows, then `method`, `url`, `run`, `input`, `ask` and every other key of the step, each by its role; `env` and `headers` as rows of name and value, a masked value `‹hidden›` with "takes `<reference>`" | every key of `[step.<id>]` but `description`, `needs`, `outputs`, `state_update` | the matching `Step` fields; `File.NamedAgents` | `steps[].keys[]` with its `role`, `agents[]`, `env[]` | `card.ts: configuration()`, `pairs()` | every `--syn-*`; `t-hid` for a masked value; `--code` blocks |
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
| G1 | "Key to the map", folded under the map | none | none | none | `legend.ts: draw()` writes `#lm-legend details` | `--muted`, `--edge` |
| G2 | "Kinds": the shape of `inputs` and of each kind this looprail uses | `kind` | `Step.Kind` | `steps[].kind` | `legend.ts: draw()` | `kit.mini(kind, 20)` |
| G3 | "Tracks": needs, one slot of a for_each, the way past when `when` is false, on_fail | none | none | none | `legend.ts: draw()` | as L4, L10, L12 |
| G4 | "Marks": fork, join, gate, dashed ring, the number badge | none | none | none | `legend.ts: draw()` | as L6–L9 |
| G5 | "State": sets, appends, a template reads, reads the whole state file, becomes an output | none | none | none | `legend.ts: draw()` | `--accent`, `--on-accent`, `--muted`, `--edge` |

## Footer

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| Z1 | Footer: "Rendered by looprail render from `<file>`.", "A static reading of the file: what the looprail is set to do, not a run of it." and the version | the file's path | `File.Path`; `render.Version` | `files[k].path` of the looprail shown, `version` | The template's `footer.lm-foot`; `app.ts: head()` | `--muted` |
