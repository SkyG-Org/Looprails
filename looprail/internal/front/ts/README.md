# The pages' TypeScript

This folder holds the TypeScript of the two web pages `--web` serves, the Simple page and the Expert page, which `looprail render` draws too, and of the line map page `looprail render` draws in its place while the feature flag `enable_new_render` is on. It says how the scripts are laid out, built and tested. Plain `tsc` compiles it in strict mode, with no bundler, and Git tracks no compiled script.

## The tree

| Folder | Holds |
| ------ | ----- |
| `common/` | The modules both pages share, such as `escape.ts` (the one `esc`), `markup.ts` (the one way in for built HTML), `values.ts` (secret names), `json.ts` (the value component) and `events.d.ts` (the `--std` events the Simple page reads). `TestEventTypesMatchTheProtocol` holds those to `protocol/events`. |
| `simple/` | The Simple page, with its `tsconfig.json`. |
| `linemap/` | The line map page, with its `tsconfig.json`: one script per subject, each adding to `looprail.linemap`, such as `data.ts`, `layout.ts`, `map.ts`, `spotlight.ts`, `card.ts` (the full card), `source.ts`, `syntax.ts`, `trail.ts` (the trail of a dive), `state-page.ts`, `setup-page.ts` and `app.ts`. |
| `expert/<area>/` | The Expert page, one folder per area, such as `page/` and `shell/`, with one `tsconfig.json` for the page in `expert/`. |
| `stamp/` | The Go command `go generate` runs after `tsc`, below. |
| `tsbuild/` | The Go package `stamp` and the pages' tests read a tsconfig with: its `outDir`, and the hash of the sources it compiles. |
| `load.js` | What the unit tests load the compiled scripts with, from the `outDir` of each page's `tsconfig.json`. |

Each tsconfig takes its files by glob: its own `**/*.ts` and `../common/**/*.ts`. A new file needs no change to a tsconfig.

The types several scripts read are hand-written `.d.ts` files beside them, which `tsc` reads but never emits:

| File | Declares |
| ---- | -------- |
| `expert/core/views.d.ts` | The run's views as the server sends them, such as `LooprailRunView`, `LooprailStepView` and `LooprailRecord`. |
| `expert/core/icons.d.ts` | `looprail.icons` and `looprail.frames`, which `runIconsJS` in `render/favicon.go` puts on the root. |
| `expert/page/views.d.ts` | The steps the Line draws, `LooprailDesignStep`, and the shapes `line.ts` and `page.ts` give, such as `LooprailLine`. |
| `common/modal.d.ts` | The options and the parts of a modal of `live-modal.ts`. |
| `expert/events.d.ts` | The events the scripts send each other with a detail. |

## The shape

Each file is a script, not a module, and puts what it exports in a namespace under one root, `looprail`: `looprail.format`, `looprail.lineFit`. A page carries its scripts one after another, and each adds its namespace to the one `looprail` global.

- `tsc` 7, which the dev shell pins at 7.0.2, has no `amd` or `system` for `--module`, so the files cannot be modules joined by a loader.
- It removed `outFile`: a tsconfig that sets it fails with TS5102. So no page is built as one file, and each page joins its compiled files in Go.
- Every `.ts` compiles to one `.js` of the same base name, which is the name a page carries it by.

## How a page carries its scripts

`tsc` writes each page's files under its Go package, in the `outDir` of the page's `tsconfig.json`, `assets/gen/`, which Git ignores, with the paths they have under `ts/`. The tsconfig is the one place that names the folder: `stamp` writes it into the package as `builtDir`, and `load.js` reads it.

Each package embeds its scripts as one pack, which `stamp` writes (below) and `internal/packfs` serves beside the files embedded as they are, decoding it on first use. `render` packs `assets/css/`, `assets/vendor/` and its sprite of kind icons, `assets/sprite.svg`, too, and keeps its icon as it is. `web/simple` packs `assets/page.css` too, and `linemap` `assets/linemap.css`. Text compresses far better as one stream, so the binary carries about a fifth of their bytes.

No package carries its templates, `assets/*.html.tmpl`: `go generate` writes each as a Go renderer, `tmpl_gen.go`, after the stamps (`internal/tmplgen`).

`web/simple` and `linemap` leave their compiled `common/` out of their packs: they carry `render`'s copy of those modules, through `render.SharedScript`, so the binary holds them once. `TestThePageCarriesTheSharedModulesItCompiles`, in each of the two, fails when a page compiles them to other code than `render`, as with other compiler options.

Both tsconfigs set `removeComments`, so the compiled scripts carry no comments. A test finds a script on a page by its compiled text, not by a comment.

Two things are left out on purpose:

- The scripts are not minified. The dev shell and the nix builds hold no minifier, and the pack's compression already takes most of the gain. Stripping the whitespace of the Expert page's compiled scripts takes their gzipped size from 204 KB to 180 KB, so a minifier would add a build tool to save about 25 KB of the binary.
- The bundles are joined on first use, not in `go generate`. The Expert page and the Simple page both carry `vendor/markdown-it.min.js`. Joining them ahead would put it in the pack twice, since it is longer than gzip's 32 KB window, and add its 45 KB, gzipped, to the binary.

- The Expert page: `loadAssets` in `render/design.go` names its scripts by base name, in `pageScripts`, `stateScripts` and `theme-head.js`, and joins them in that order. It reads each from `builtDir`, and from nowhere else. The live set is `live.js`, then `live-answer.js`, which the scripts that answer a request read as they load (`liveHead`), then every other `live*.js` by base name, which `TestTheLiveScriptsLoadInTheirOrder` holds. Two compiled scripts of one base name panic.
- The line map page: `shared`, `scripts` and `sheets` in `linemap/page.go` list what it carries, in order: `common/escape.js`, `common/markup.js`, `common/kit.js` and `common/theme.js`, through `render.SharedScript`, then `linemap/data.js`, `linemap/syntax.js`, `linemap/source.js`, `linemap/address.js`, `linemap/layout.js`, `linemap/words.js`, `linemap/marks.js`, `linemap/card.js`, `linemap/spotlight.js`, `linemap/trail.js`, `linemap/state-page.js`, `linemap/setup-page.js`, `linemap/map-wide.js`, `linemap/map-narrow.js`, `linemap/legend.js`, `linemap/map.js` and `linemap/app.js`.
  - Its one style is `render.Tokens()`, then `linemap/assets/linemap.css`.
  - `linemap.HTML` and `linemap.Folder` write them into `linemap/assets/page.html.tmpl`, through its renderer, with the definition document as one JSON block, `#looprail-definition`, which `data.ts` reads.
  - It is a file, not a served page: it fetches nothing, and its Content-Security-Policy allows no host.
  - It carries no script of `expert/` but `theme-head`, and none of the old render's page sheets; `TestThePageCarriesNothingOfTheOldPage` in `linemap` holds both. It leaves its compiled `common/` out of its pack, as `web/simple` does.
- The Simple page: `common` and `scripts` in `web/simple/simple.go` list its compiled files in order: `common/escape.js`, `common/markup.js`, `common/format.js`, `common/kit.js`, `common/values.js`, `common/json.js`, `common/content.js`, `common/markdown.js`, `common/live-chips.js`, `common/live-header.js`, `common/live-modal.js`, `common/live-opctl.js` and `common/theme.js`.
  - Then come `render.SimpleScript`, markdown-it and the Expert page's live scripts that `simpleScripts` in `render/design.go` names, in the live order, as `TestTheSimplePageCarriesItsLiveScriptsInTheLiveOrder` holds. Last comes `simple/page.js`.
- `common/theme.ts` is the Theme dialog of both pages, which the Expert page carries as `theme.js` among its `pageScripts`. `expert/theme/theme-head.ts` applies a stored look before a page the server does not serve paints.
- The Simple page's body is `data-page="simple"`, which runs `live.js` headless: it follows the run's events and starts the scripts that draw the Expert page's requests, modals, controls, outputs and Ask Operator view, and paints none of the header, which the server draws.
- A shared module is carried by each page that lists it. The Expert page carries `escape.js`, `markup.js` and `format.js` first, so every script after them can use them, and `values.js`, `json.js` and `content.js` after `kit.js`.
- The MCP app, `mcpserver/app.html`, carries `escape.js`, `markup.js`, `values.js` and `json.js`, and `json.css`, inlined as it is served, through `render.JSONScript` and `render.JSONStyle`.
- `content.ts` names the addresses of the server's content route, which the Expert page reads through `looprail.live` and the Simple page's Steps panel on Show log.
- The Steps panel is drawn on the server, in `web/simple/steps.go` and `web/simple/assets/page.html.tmpl`, with the headings, section order and `lv-` class names of `expert/detail/live-detail.ts` and `expert/line/live-io.ts`, copied, not shared. `TestTheStepsPanelReadsAsTheExpertPage` in `web/simple` fails when one of those headings or classes is no longer in the Expert page. [What the Simple page does on the server](#what-the-simple-page-does-on-the-server) lists the rest.
- The Simple page draws its values on the server with `render.Value`, the twin of `json.ts`'s `value`. A shared module whose name starts with `live`, as `common/live-chips.ts`, the header's path chips, or `common/live-modal.ts`, is in the Expert page's live set, so its static page leaves it out.
- `common/live-header.ts` folds the sections of the one header the two pages share, keeps the address saying which are open, pins the title row and the status bar. It marks the current entry of the selector of the views, and on the Expert page changes the view in place from it. On the Expert page it draws the header's Ask Operator control, selector, inputs and status bar from the Simple page's changes, at `view`.
- `common/live-opctl.ts` counts the operator's new updates on the badge of the header's Ask Operator control. The server draws the control for both pages from the `op` template of `web/simple/assets/page.html.tmpl`, and the Expert page takes it from the Simple page's changes. A click on it shows the Ask Operator view of `expert/op/live-opview.ts` on either page: the Simple page shows it at `#operator`, in place of the run, from `simple/page.ts`, and the Expert page as a view of its own.
- The control works the same on both pages. `opctl.paint` gives it its label, Close Operator while the view shows, and has `looprail.header.mark` mark no entry of the selector of the views while it shows. `opctl.closeTo` picks where Close Operator returns: the page the view was opened from, else the mode last used in the browser.

## What the Simple page does on the server

The Simple page's own script only swaps in the HTML the server draws, so the helpers that turn a run's progress into words are server-side only on it: Go does their work, and they stay in the Expert page's tree. The Steps panel's script uses `format.dayTime`, which writes the panel's times in the viewer's own time, and `content.output`, which names the output.log Show log reads. Each helper below is server-side only on the Simple page; the Expert page's scripts it carries draw what a person answers or does.

| The Expert page's helper | Its work on the Simple page | What holds the two alike |
| ------------------------ | --------------------------- | ------------------------ |
| `key`, `parent` and `inside` of `expert/records/live-records.ts`, the loop paths | The `progress` package, which builds the tree of loop paths, and `crumb` in `web/simple/view.go` | The replay tests of `web/simple` |
| `values.ts`: `secret`, the mask | `SecretName` and `Mask` in `render/json.go` | `TestDetailsFollowTheSharedRules` |
| `json.ts`: `value`, `lineOf`, `long`, `text`, `clip`, `words`, `summary`, `holds`, `bounded`, the value component | `Value`, `ValueLineOf`, `ValueLong`, `ValueTextOf`, `Words`, `Summary`, `Holds` and `Bounded` in `render/value.go` and `text.Clip`, the same markup, for the Run details card, the header's inputs, the Steps panel, `render/rows.go` and `render/model.go`. `json.js` opens a chip's viewer on every page | `json.test.js` and `TestJSONFollowsTheSharedCases`, over `common/json.cases.json` |
| `json.ts`: `html`, `hide`, `parse`, a value whole as a tree | `JSON`, `HideJSON` and `ParseJSON` in `render/json.go`, the same markup. No page draws a tree on the server now: the viewer draws its tree in the browser with `html` | The same |
| `live-chips.ts`: `relative` and `runId`, the header's relative paths and run id | `relative` and `runID` in `web/simple/head.go`. The head sends each path chip's relative path in `data-rel`, so the Simple page's script computes neither | `live-chips.test.js` and `TestTheHeaderShowsPathsAsTheExpertPageDoes`, over `common/head.cases.json` |
| `markdown.prose`, the rule `expert/detail/live-detail.ts` renders an agent's output by | `prose` in `web/simple/md.go`, which an agent step's Output in the Steps panel uses | Nothing |
| `kit.count`, the run bar's token counts | `count` in `web/simple/runbar.go`, with the meters, totals and folded line of `meters`, `tokens`, `code` and `summed` in `expert/core/live.ts` | `TestCountWritesNumbersAsTheExpertPage` and `TestTheRunBarShowsTheSlotsAndTotals` in `web/simple` |
| `kit.short` | None: the Simple page shows no short path | Nothing |
| The labels, sections and classes of `expert/detail/live-detail.ts` and `expert/line/live-io.ts` | `web/simple/steps.go` and the `detail` template of `web/simple/assets/page.html.tmpl` | `TestTheStepsPanelReadsAsTheExpertPage` |

[#1010](https://github.com/SkyG-Org/LoopRail/issues/1010) asks for the value rules to live once, in `common/`, with Go reusing them.

## Building

Run this in `looprail/`, once in a fresh clone and again after a change to a `.ts` file, to a file a page packs or to a page's template:

```sh
go generate ./...
```

`stamp` takes `-shared <folder>` before the tsconfig folder, which leaves that folder of the `outDir` out of the pack, as `web/simple` leaves `common`.

Each page's package has two `//go:generate` lines: `tsc -p ../ts/<page>`, then `go run ../ts/stamp ../ts/<page>`, followed by the package's files it packs. The stamp reads the page's `tsconfig.json` and removes each compiled script of its `outDir` whose `.ts` is gone. It writes the scripts and those files as one pack, `scripts.pack` in the `outDir`, and `ts_gen.go`, which Git ignores. `ts_gen.go` declares four constants, then `builtPack`, the pack it embeds, with `builtPacked` and `builtPackage`, what the pack holds and where:

- `run_go_generate_in_looprail_first`, which the package refers to, so a `go build` before `go generate` fails with `undefined: run_go_generate_in_looprail_first`. An undefined symbol carries no prose, so its name says the command; the comments above the `//go:generate` lines, and the panic of a script that is not built, say `the page's scripts are not built: run "go generate ./..." in looprail/ (or looprail-dev gen)`.
- `builtDir`, the `outDir` from the package's folder, where the package reads its scripts.
- `builtSources`, the page's tsconfig folder from the root of the module.
- `builtFrom`, the hash of the `tsconfig.json` and the `.ts` files it compiles (`tsbuild.Hash`).

In a test binary, `render`, `web/simple` and `linemap` recompute `builtFrom` as they first load their scripts (`tsbuild.Fresh`), and pack again what of `builtPacked` lies outside `builtDir` to compare it with those files of `builtPack` (`packfs.Fresh` with `tsbuild.Written`). The compiled scripts are held only to their sources: a `go generate` running beside the tests, as a check does, rewrites them in place.

They read the sources at `builtSources` and the package's files in the checkout the binary was compiled in, wherever it runs. They panic, saying to run `go generate`, when either changed since the build, so no test that draws a page runs on stale scripts or styles. Such tests include those of `parity`, `cli` and `sitegen/sitetest`, which also read the compiled files on disk. A released binary carries no sources and checks nothing.

`looprail-dev` runs `go generate ./...` before every command that compiles Go, in the checkout or in the staged copy a check makes. The nix packages run it before they build, with `typescript` from nixpkgs, and CI runs it before `go list` and `go test`. Nothing reaches the network.

## Unit tests

A module that decides with no page under it has its tests beside it, as `<name>.test.js`, such as `common/format.test.js`. They run under `node --test` on the compiled scripts.

- A test loads what it tests with `require('<path to ts>/load.js').load('common/format')`, which runs the compiled scripts named, by their path under `ts/` without `.ts`, in one global scope, and returns `looprail`. It finds them in the `outDir` of the page's `tsconfig.json`: `simple/` names the Simple page's, `linemap/` the line map page's, and every other the Expert page's.
- `TestPageModulesInNode` in `render` finds every `*.test.js` under `ts/`, so a new test needs no change to it. A test that fails fails it.
- `common/schema.cases.json` holds the page's reading of an input's text, `kit.schema`, to the run's, `Draft.Check` in `front/confirm` and `FromText`: each case is `{name, schema, text, json | error, page?}`, and `kit.test.js` and `TestAnInputsTextIsReadByTheSharedSchemaCases` run them all.
  - `json` is the JSON the page writes of the value, which the run reads as the same value.
  - `error` is the run's message, where the page's check fails too.
  - A case with `page: "unchecked"` has a pattern only Go reads, such as `\A`, `(?P<n>…)` or `[[:alpha:]]`: the page cannot compile it and passes over it, as it never refuses on a schema rule.
- The tests are JavaScript: the shell has no Node declarations for `tsc`.

## Component tests

Run `looprail-dev test affected` in the dev shell. For a narrow run, use `looprail-dev test unit -r 'Test(Live|Simple|Line|Row)Components$' ./internal/front/render ./internal/front/web/simple ./internal/front/linemap`. The web check runs the same tests with the browser tests.

The shell builds jsdom and its helpers from `nix/dev/page-tests/package-lock.json`. Only the Node child gets that module path. Re-enter the shell after a dependency change. No test installs packages. CI fails if Node or the pinned modules are missing.

- Each Go test batches generated fixtures for `node --test`. Put `*.component.js` in an Expert area, in `simple/`, in `linemap/` for walks or in `linemap/rows/` for visual rows.
- `dom.js` opens a fresh window per case. `loadPage` runs the inline scripts in document order, including the Expert fixture's fake stream and content server. Use `tick` to advance the window clock and `ship` to hold a reply until the test answers it.
- The component window sets `data-component` on the document element. Shared scenarios use this to separate assertions. A component can check which element a key selects, which nodes a redraw replaces and what the page posts. Keep real focus, layout, CSS, scrolling, native dialogs and history in Chromium.
- [The line map inventory](../linemap/VISUALS.md) names the walks, widths and visual row owners. A new file enters the smoke tests automatically.

### Which test covers a change

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `linemap/map_test.go`, both walks, endpoints and nested returns | `TestLineComponents` | All inputs fit in reading order at both sizes. Selected walks check focus, navigation and motion. | `lines.toml`, first stop skipped, page wider than viewport or an animation still running |
| `linemap/testdata/checks/rows.js`, B3, L6, L7 and L10 | `TestRowComponents`, strip and tracks | Strip controls, track geometry and fit | `lines.toml`, incorrect live region, missing fork or join dots and missing fan tracks |
| `linemap/testdata/checks/rows.js`, G2–G5 and T3 | `TestRowComponents`, legend and child heading | Folded legend, dive, visible heading and fit | `nested/root.toml`, missing kind icon, incorrect track, mark and state labels, and incorrect child heading |
| `linemap/testdata/checks/rows.js`, SP4 and U2 | `TestRowComponents`, state description and temp folders | State and Setup navigation, scrolling and fit | `layers.toml`, incorrect description and temp folder annotation |
| `linemap/testdata/checks/rows.js`, V1 | `TestRowComponents`, step source spans | Card view, source panel and scrolling | `lines.toml`, shifted line numbers |
| `web/simple/page_test.go`, `TestAnUpdateSwapsThePartsIn` | `simple/page.component.js`, partial update | Stream and title on the generated page | Running demo, replacement of the now part |
| `web/simple/page_test.go`, `TestTheHeaderChipsCopyTheirPaths` | `simple/page.component.js`, copy and defer | Focus, click, announcement and blur | `single_ticket` at line 400, chip stuck on copied |
| `web/simple/page_test.go`, `TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing` | `simple/page.component.js`, identical update | `TestAnUpdateSwapsThePartsIn` checks the stream and title | `wave_tickets` at q1, bypassing fragment comparison |
| `web/simple/page_test.go`, `TestTheHeaderKeepsItsChipsAsItIsDrawnAnew` | `simple/page.component.js`, copy and defer | `TestTheHeaderChipsCopyTheirPaths` checks focus and blur | `single_ticket` at line 400, copying the wrong path or redrawing during feedback |
| `render/testdata/live-core.js`, replacement of one item at a shared path | `TestLiveComponents`, core | Snapshot, live changes, item paths and reconnect | `ship.toml`, stale running status after replacement |
| `render/testdata/live-records.js`, joins, search and retention | `TestLiveComponents`, records | Initial records, no repaint and reconnect | `rows.toml`, stale fetched record replacing a newer row or missing cursor |
| `render/testdata/live-state-history.js`, ties and eviction | `TestLiveComponents`, state-history | Visible truncation, incremental changes and lag | `state.toml`, losing the second change at one timestamp |
| `render/testdata/live-trail.js`, jump groups and expanding earlier rows | `TestLiveComponents`, trail | Grouping, scrolling, raw value dialog and initial bounds | `rows.toml`, reversed groups or exceeding 300 rendered rows |
| `render/testdata/live-keys.js`, episode movement and search | `TestLiveComponents`, keys | Visible selection, scrolling and keyboard dispatch | `rows.toml`, G selecting the first row or ] stepping backwards |
| `render/testdata/live-requests.js`, checkpoint Start over, overlapping questions and refusal | `requests/ship.component.js`, Start over and refused reply | Submit, refuse, reopen and resubmit, focus and Tab order | `ship.toml`, wrong continue flag, wrong reply id, lost draft or a late success dismissing the next question |
| `render/testdata/live-ask.js`, a1 confirmation, a2 choice and a4 form | `requests/ship.component.js`, agent choices | All cases, including forms, proposals, attachments, validation, focus and reopening | `ship.toml`, sending pg instead of lite or sending count 4 instead of 3. Browser coverage unchanged. |
| `render/testdata/live-ask-human.js`, h1 selected options, h2 default and h3 text | `requests/ship.component.js`, human answers | All cases, including the file link, group order, first focus and absence of agent controls | `ship.toml`, reversing the selected values from d, b to b, d. Browser coverage unchanged. |
| `render/testdata/live-confirm.js`, required input, edits, Start, Cancel and checkpoint | `confirm/ship.component.js` | Native interactions, command line, scrolling and handoff | `ship.toml`, wrong required message, duplicate Start, wrong payload or lost limit on refusal |

Requests, Ask and Ask Human still run at 390×844 and 1440×1000. Requests keeps q1 through refusal, Escape, reopen and Ctrl+Enter, the checkpoint's Continue, and the q6/q7 handoff. The component owns the c2 Start over permutation.

Confirm runs at 390×844 and 1400×1000. It keeps the c2 edited review and refusal, c3 JSON editor, c6 busy dismissal, c11 checkpoint handoff, command line, inputs and Cancel. The component owns the c4 empty required field. Migration and reload retain their browser tests.

### Simple and Gen cases kept in Chromium

None of these has a matching component journey with the same fault demonstrated. The Simple tests are in `web/simple/page_test.go` and the Gen test is in `web/simple/gen_test.go`.

| Test | Browser obligation |
| --- | --- |
| `TestAValueOpensInTheViewer` | Inline fit, native viewer and focus return after redraw |
| `TestTheRunDetailsCardAndEveryInput` | Nested dialogs, phone fit and scroll position |
| `TestTheEstimateExplainsItselfOnlyInItsTip` | Focus, Escape and tip visibility through redraw |
| `TestTheExpertModalsAnswerTheRunOnThePage` | Simple page integration with Expert modals and controls |
| `TestReleaseOnThePageAsksAndPostsTheSignal` | Server-rendered wait, Release modal and signal post |
| `TestTheGenViewAtAPhonesWidthInEachTheme` | Phone and desktop overflow, screen height and themes |

### Migration evidence and pending benchmarks

The runner comparison used the same four generated cases for both runners. Both caught stale record replacement, a wrong clipboard path, replacement of an identical part and loss of a refused draft. Cold runs took 1.298 s with Node and 2.624 s with Jest. Jest removed no clock, response or isolation helper, so the shell supplies only the Node runner and its dependencies.

The 47-input inventory at `3562b31f` required 188 walk loads. The selection uses 94 normal loads, including 12 full walks, and eight reduced-motion loads. Run `TestWalkSelection` and the two [walks](../linemap/VISUALS.md#representative-keyboard-walks) with `-v` to get the counts for the current tree.

Each migrated component group passed 30 isolated runs with varied order. These two local web samples used a 32-CPU host. Both passed on the first attempt with no retries or timeouts. Cache and load were uncontrolled.

| Local sample | Web | Render | Line map excluding walks | Keyboard | Reduced motion | Walks combined | Simple | CPU time | Peak child RSS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Original | 177.63 s | 62.028 s | 32.889 s | 15.025 s | 13.040 s | 28.065 s | 7.283 s | 698.73 s | Unrecorded |
| Integrated | 81.20 s | 21.647 s | 20.067 s | 9.258 s | 1.417 s | 10.675 s | 7.670 s | 491.58 s | 1,308,976 KiB |

Performance graduation is deferred. Ten alternating pairs of the original and integrated revisions on the same slow-runner class remain pending. Keep the site matrix, five-minute Go timeout and single check retry unchanged. Use each revision's dev shell with matching load and cache conditions.

For each `looprail-dev check web`, save any `.tmp/checks/web.flaky` or `web.failure` before the next run. Record first failures, retries, timeouts, package and total times, both walks and their sum, navigations, CPU time and peak memory. Report incomplete attempts separately.

Compare completed medians against the 25% web and 35% combined walk targets. Check render against 240 seconds and investigate any increase in first-attempt failures or resource use. Local timings alone cannot establish these results.

## The root

The pages define one global of their own, `looprail`, and every script reads another's namespace from it: `looprail.kit`, `looprail.live`, `looprail.modal`.

- It is one because a script, not a module, can share only through the global scope, and one root keeps the page's names out of `window`, where a name of the browser's or of a test's could clash with them.
- It is a namespace, so `tsc` types each read: a script that calls what another does not export fails the build, which a `window` global typed by hand would not catch.
- A page carries some scripts only some of the time: `live*.js` only on the live page, `state-file.js` only on a page `looprail render` wrote. A script that must know which page it is on checks the root at run time, as `kit.ts` checks `looprail.live`.
- The browser tests read the root too. `TestPageScriptsTypeCheck` checks their calls against the declarations `tsc` emits from this tree, and `TestPagesDefineNoGlobalButTheRoot` fails a page whose scripts define a `window` global of their own.
