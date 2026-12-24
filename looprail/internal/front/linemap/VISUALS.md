# The line map page, visual by visual

Each row is one element the page draws: what it shows, where the looprail file says it, the field of the definition document it is drawn from, and the TypeScript module and function under `ts/linemap/` that draws it. The doc comment of each drawing function names the rows it draws.

`TestEachRowIsDrawn` in `page_test.go` has a sub-test per row id, run at 390 px and at 1440 px on the pages of every fixture of `testdata/`; the checks are in `testdata/checks/rows.js`, and each takes what it expects from the fixture's definition document. `TestEveryRowHasASubTest` reads the ids from the tables here and fails when one has no check, or a check no row.

Beside the rows, `map_test.go` draws every looprail file of `.agents/looprails/` and `docs/examples/` and every fixture at both widths (`TestEveryLooprailFileDraws`, `testdata/checks/any.js`), walks the line of each of them with the keyboard and holds it still under reduced motion (`TestTheKeyboardWalksTheLine`, `testdata/checks/keys.js`), and holds `testdata/kinds/kinds.toml` to a step of every kind of `spec.Kinds`.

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

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | The bar over the map that holds the strip; it sticks under the header where the header is sticky, else at the top of the window | none | none | none | `map.ts: draw()` writes `#lm-bar`; `app.ts: stick()` sets `--stick` | `--panel` at 93 %, `--line` |
| B3 | The glance strip: "N steps in M stages · up to K at once · G gates · W ways back · O ways on · A asks of a person · C nested looprails", zero counts left out. K counts the largest stage and what a `for_each` runs at once only when the file gives that number | counts over `[step.*]`: `kind`, `on_fail`, `for_each`, `needs`; `[limits.*].max_parallel`; `maxItems` | `len(File.Steps)`, `spec.IsGate(Step.Kind)`, `Step.OnFail`, `Step.Ahead`, `Step.Kind` | `steps[].gate`, `.on_fail`, `.kind`, `.for_each.max_items`, `.limit_keys`, `limits[]`, and the stages of `layout.ts` | `words.ts: glance()`; `map.ts: strip()` writes `#lm-strip`, `aria-live="polite"` | `--muted`; dashed `--line` border |

## The line

A stop is one `<button>`, words included, with `aria-pressed`: pressing it puts it in `sel` in the address, and pressing the picked stop ends the pick. On a stop the arrow keys move the focus along the line's order (`layout.ts: of()`), Home and End to the termini, and a pick moves with it; Escape ends the pick. The wide map draws when its box is at least 0.85 of its natural width, or 1000 px or wider (`map.ts: wideFits()`); the narrow map otherwise. The tracks' SVG is `aria-hidden`.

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
| L10 | Fan-out: the disc becomes a capsule and thin 2 px tracks part at a fork dot and meet at a join dot, one per slot. They count the smaller of the step's lowest `max_parallel` and `maxItems`, at most 8 and at least 2, or 3 when the file gives neither, which no text states | `[step.<id>].for_each` on a step that is not a `looprail` step; `[limits.*].max_parallel`; `maxItems` of what `for_each` names | `Step.ForEach`, `Step.ForEachRef`; `Step.LimitKey()`, `File.AgentLimitKey()`, `Step.DecisionLimitKeys()`; `Declaration.Schema` | `steps[].for_each.max_items`, `.limit_keys`, `limits[]` | `layout.ts: fanCount()`, `limit()`, `atOnce()`; `marks.ts: fan()`, `fanDots()` | `--edge` |
| L11 | Stacked ring: `for_each` over a `looprail` step; a second ring offset up and right, no fan | `for_each` and `looprail` on one step | `Step.ForEach`, `Step.Looprail` | `steps[].for_each`, `.runs` | `marks.ts: stop()`, class `each` | `--card`, `--edge` |
| L12 | Way back: a 2.6 px dashed arrow from a step to its `on_fail` target, with an arrowhead; over or under the line on a wide map, overlapping ones 20 px apart; down the left edge on a narrow one. When `on_fail` sends a gate's rejection ahead, the same arrow points forward | `[step.<id>].on_fail`, `max_loops` | `Step.OnFail`, `Step.MaxLoops`, `Step.Ahead` | `steps[].on_fail.step`, `.ahead` | `marks.ts: wayBack()`; the arrowhead from `looprail.kit.defs` | `--fail`; the shared `drift` animation of `shapes.css`, still under reduced motion |
| L14 | Hover and focus: the disc's ring turns `--accent`, and the tracks that touch the stop turn `--accent` | none | none | none | `linemap.css`; `map.ts: near()`, on `pointerover` and `focusin` | `--accent` |
| L15 | The demo's "signal" arrow. **Not shipped**: the file does not say who sends a signal, so no arrow, row or key entry is drawn | none | none | none | none | none |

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
