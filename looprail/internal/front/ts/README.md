# The pages' TypeScript

This folder holds the TypeScript of the two web pages `--web` serves (the Simple and Expert pages, which `looprail render` draws too), of the line map page behind `enable_new_render`, of the MCP app (`ui://looprail/runs` and `ui://looprail/run`), and of the browser checks' shared testkit (`testkit/`). It says how the scripts are laid out, built and tested. Plain `tsc` compiles them in strict mode, with no bundler, and Git tracks no compiled script.

## The tree

| Folder | Holds |
| ------ | ----- |
| `common/` | Modules shared across pages, such as `escape.ts`, `markup.ts`, `dom.ts` (the typed DOM builder, below), `values.ts`, `json.ts`, `authorize.ts` (sign-in helpers mirroring `protocol/events`) and `events.d.ts` (held to `protocol/events` by `TestEventTypesMatchTheProtocol`). |
| `simple/` | The Simple page, with its `tsconfig.json`. |
| `linemap/` | The line map page, with its `tsconfig.json`: one script per subject, each adding to `looprail.linemap`, such as `data.ts`, `layout.ts`, `map.ts`, `spotlight.ts`, `card.ts` (the full card), `source.ts`, `syntax.ts`, `trail.ts` (the trail of a dive), `state-page.ts`, `setup-page.ts` and `app.ts`. |
| `mcpapp/` | The MCP app (`ui://looprail/runs` and `ui://looprail/run`), with its `tsconfig.json`: `model.ts` (pure JSON-RPC/payload/draft helpers) and `app.ts` (`postMessage` transport and typed DOM views under `looprail.mcpapp`). |
| `expert/<area>/` | The Expert page, one folder per area, such as `page/` and `shell/`, with one `tsconfig.json` for the page in `expert/`. An area's pure rules are a module of their own beside the script that draws, with its `*.test.ts`: `core/live-format.ts` (`looprail.runFormat`, the run bar's words and the tab's icon), `records/live-records-model.ts` (`looprail.recordsModel`, the loop paths, folds, joins, summaries and search queries) and `state/live-state-model.ts` (`looprail.stateModel`, the state's keys, tree, history and the State view's lines). `live-format.js` loads after `live.js`, which reads it only when it paints. |
| `stamp/` | The Go command `go generate` runs after `tsc`, below. |
| `tsbuild/` | The Go package `stamp` and the pages' tests read a tsconfig with: its `outDir`, and the hash of the sources it compiles. |
| `testkit/` | Shared strict TypeScript helpers (`dom.ts`, `wait.ts`, `events.ts`, `guard.ts`) for browser checks under `namespace looprailTest`, compiled on demand into temp folders by `internal/browsertest` rather than stamped into page packs. |
| [`site/ts/`](../../../../site/ts/) | Not here: the website's TypeScript, which compiles these `common/` modules with its own for their types and carries render's copy of them (`render.SharedScript`), as `sitegen/build`'s package doc says. |
| `load.ts` | Loads compiled scripts from each page's `tsconfig.json` `outDir` for unit tests (`load`), and runs a generated page's inline classic scripts in a component window's realm (`loadPage`). |
| `dom.js` | The jsdom window harness (`page`, `live`, `ship`) for component tests, `*.component.js` and `*.component.ts` alike: fresh window, fake clock, blocked network and generated fixtures. |
| `dom.d.ts` | What `dom.js` gives a strict `*.component.ts` suite: `page`, `live`, `ship`, `fixtures`, and the types `Case`, `Ship` and `ComponentWindow`. |
| `tsconfig.test.json` | Strict TypeScript config (`module: "nodenext"`, `moduleResolution: "nodenext"`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noEmit`) for `load.ts`, `dom.d.ts`, `**/*.test.ts` and `**/*.component.ts` against emitted page declarations and `@types/node`. |

Each page tsconfig takes its files by glob: its own `**/*.ts` and `../common/**/*.ts`, excluding `**/*.test.ts` and `../common/**/*.test.ts` (and, in `simple/`, `**/*.component.ts`), and emits `.d.ts` declarations beside the compiled `.js` scripts (left out of `scripts.pack`). A new file needs no change to a tsconfig. `testkit/tsconfig.json` includes only its own `**/*.ts`, and check suites such as `internal/cli/testdata/tsconfig.json` include their own `**/*.ts` plus `../../front/ts/testkit/**/*.ts`.

The types several scripts read are hand-written `.d.ts` files beside them, which `tsc` reads but never emits:

| File | Declares |
| ---- | -------- |
| `expert/core/views.d.ts` | The run's views as the server sends them, such as `LooprailRunView`, `LooprailStepView` and `LooprailRecord`. |
| `expert/core/icons.d.ts` | `looprail.icons` and `looprail.frames`, which `runIconsJS` in `render/favicon.go` puts on the root. |
| `expert/page/views.d.ts` | The steps the Line draws, `LooprailDesignStep`, and the shapes `line.ts` and `page.ts` give, such as `LooprailLine`. |
| `common/modal.d.ts` | The options and the parts of a modal of `live-modal.ts`. |
| `expert/events.d.ts` | The Expert page's events and the type of each detail, added to `LooprailEventDetails` of `common/dom.ts`. `looprail.dom.emit` and `on` send and hear them, and `addEventListener` types each as a `CustomEvent` of its detail. |
| `common/capabilities.d.ts`, `expert/capabilities.d.ts` | `looprail.Hooks`: the parts of the root a script reads only when the page carries them, such as `looprail.live`, `looprail.kit` in the MCP app or `looprail.state`. A script reads them through `const page: looprail.Hooks = looprail`, never a cast. |

## The shape

Each page file is a script, not a module, and puts what it exports in a namespace under one root, `looprail`: `looprail.format`, `looprail.lineFit`. A page carries its scripts one after another, and each adds its namespace to the one `looprail` global. Browser check helpers in `testkit/` use their own `looprailTest` namespace so they never clash with `looprail`.

- Each file of `common/` and `expert/` declares one namespace, `looprail.<name>`, named for what it does, with no `live` prefix: `live-control.ts` is `looprail.control`, `live-answer.ts` `looprail.answer`, `page/line.ts` `looprail.pageLine`. Two files may add to one namespace, as `page/design.ts` and `state/live-design.ts` do to `looprail.design`, but one file opens it once.
- A script builds its elements with `looprail.dom` (`common/dom.ts`): `el(tag, attrs, ...children)` makes an element, its properties, classes, `dataset`, attributes, style and listeners typed by its tag, and writes every string child as text; `frag(...children)` makes a fragment, so a part is drawn in one repaint with `replaceChildren(frag(...))`. Nothing it is given is parsed as markup, so it needs no escape. `svg(tag, attrs, ...children)` makes an SVG element the same way, and `looprail.kit.miniEl`, `iconEl` and `defsEl` draw a kind's pictures as nodes, the twins of the strings `mini`, `icon` and `defs`, which `common/kit-pictures.test.ts` holds to serialize alike. `looprail.markup` is left for HTML a server or markdown-it rendered, and for the markup the trail, the notes, the line map and the Line's SVG rail still build as strings ([the lint](../lint/README.md)).
- `looprail.dom` narrows what the DOM gives, so a script asks rather than casts: `asElement(x, Kind?)`, `asInput`, `target(e)`, `closest`, `one` and `all` give elements of a type, `data(e, key)` a data- attribute as a string, and `isRecord` says a value is a plain object.

- `tsc` 7, which the dev shell pins at 7.0.2, has no `amd` or `system` for `--module`, so the files cannot be modules joined by a loader.
- It removed `outFile`: a tsconfig that sets it fails with TS5102. So no page is built as one file, and each page joins its compiled files in Go.
- Every `.ts` compiles to one `.js` of the same base name, which is the name a page carries it by.

## How a page carries its scripts

`tsc` writes each page's files under its Go package, in the `outDir` of the page's `tsconfig.json`, `assets/gen/`, which Git ignores, with the paths they have under `ts/`. The tsconfig is the one place that names the folder: `stamp` writes it into the package as `builtDir`, and `load.ts` reads it.

Each package embeds its scripts as one pack, which `stamp` writes (below) and `internal/packfs` serves beside the files embedded as they are, decoding it on first use. `render` packs `assets/css/`, `assets/vendor/` and its sprite of kind icons, `assets/sprite.svg`, too, and keeps its icon as it is. `web/simple` packs `assets/page.css` too, and `linemap` `assets/linemap.css`. Text compresses far better as one stream, so the binary carries about a fifth of their bytes.

No package carries its templates, `assets/*.html.tmpl`: `go generate` writes each as a Go renderer, `tmpl_gen.go`, after the stamps (`internal/tmplgen`).

`web/simple`, `linemap` and `mcpserver` leave their compiled `common/` out of their packs: they carry `render`'s copy of those modules, through `render.SharedScript` (and `render.JSONScript` for the MCP app), so the binary holds them once. `TestThePageCarriesTheSharedModulesItCompiles` (in `web/simple` and `linemap`) and `TestTheAppCarriesTheSharedModulesItCompiles` (in `mcpserver`) fail when a page compiles them to other code than `render`, as with other compiler options.

Both tsconfigs set `removeComments`, so the compiled scripts carry no comments. A test finds a script on a page by its compiled text, not by a comment.

Two things are left out on purpose:

- The scripts are not minified. The dev shell and the nix builds hold no minifier, and the pack's compression already takes most of the gain. Stripping the whitespace of the Expert page's compiled scripts takes their gzipped size from 204 KB to 180 KB, so a minifier would add a build tool to save about 25 KB of the binary.
- The bundles are joined on first use, not in `go generate`. The Expert page and the Simple page both carry `vendor/markdown-it.min.js`. Joining them ahead would put it in the pack twice, since it is longer than gzip's 32 KB window, and add its 45 KB, gzipped, to the binary.

- The Expert page: `loadAssets` in `render/design.go` names its scripts by base name, in `pageScripts`, `stateScripts` and `theme-head.js`, and joins them in that order. It reads each from `builtDir`, and from nowhere else. The live set is `live.js`, then `live-answer.js`, which the scripts that answer a request read as they load (`liveHead`), then every other `live*.js` by base name, which `TestTheLiveScriptsLoadInTheirOrder` holds. Two compiled scripts of one base name panic.
- The line map page: `shared`, `scripts` and `sheets` in `linemap/page.go` list what it carries, in order.
  - First `common/escape.js`, `common/markup.js`, `common/dom.js`, `common/kit.js` and `common/theme.js`, through `render.SharedScript`.
  - Then `linemap/data.js`, `linemap/syntax.js`, `linemap/source.js`, `linemap/address.js`, `linemap/layout.js`, `linemap/words.js`, `linemap/marks.js`, `linemap/card.js`, `linemap/spotlight.js`, `linemap/trail.js`, `linemap/state-page.js`, `linemap/setup-page.js`, `linemap/map-wide.js`, `linemap/map-narrow.js`, `linemap/legend.js`, `linemap/map.js` and `linemap/app.js`.
  - Its styles are `render.Tokens()`, then `render.BaseStyle()`, the shared resets, focus ring and reduced motion, then `linemap/assets/linemap.css`, whose classes and ids start `lmap-`.
  - `linemap.HTML` and `linemap.Folder` write them into `linemap/assets/page.html.tmpl`, through its renderer, with the definition document as one JSON block, `#looprail-definition`, which `data.ts` reads.
  - It is a file, not a served page: it fetches nothing, and its Content-Security-Policy allows no host.
  - It carries no script of `expert/` but `theme-head`, and none of the old render's page sheets; `TestThePageCarriesNothingOfTheOldPage` in `linemap` holds both. It leaves its compiled `common/` out of its pack, as `web/simple` does.
- The Simple page: `common` and `scripts` in `web/simple/simple.go` list its compiled files in order: `common/escape.js`, `common/markup.js`, `common/dom.js`, `common/format.js`, `common/kit.js`, `common/values.js`, `common/json.js`, `common/content.js`, `common/authorize.js`, `common/markdown.js`, `common/live-chips.js`, `common/live-header.js`, `common/live-modal.js`, `common/live-opctl.js` and `common/theme.js`.
  - Then come `render.SimpleScript`, markdown-it and the Expert page's live scripts that `simpleScripts` in `render/design.go` names, in the live order, as `TestTheSimplePageCarriesItsLiveScriptsInTheLiveOrder` holds. Last come `simple/model.js` and `simple/page.js`, which put what they share under `looprail.simple`, as `TestTheSimpleScriptsDefineNoGlobalButTheRoot` holds.
- `common/theme.ts` is the Theme dialog of both pages, which the Expert page carries as `theme.js` among its `pageScripts`. `expert/theme/theme-head.ts` applies a stored look before a page the server does not serve paints.
- The Simple page's body is `data-page="simple"`, which runs `live.js` headless: it follows the run's events and starts the scripts that draw the Expert page's requests, modals, controls, outputs and Ask Operator view, and paints none of the header, which the server draws.
- A shared module is carried by each page that lists it. The Expert page carries `escape.js`, `markup.js`, `dom.js` and `format.js` first, so every script after them can use them, and `values.js`, `json.js`, `content.js` and `authorize.js` after `kit.js`.
- The MCP app, `mcpserver/app.html`, carries `render.Tokens()` and `render.JSONStyle()` for styles, `escape.js`, `markup.js`, `dom.js`, `values.js` and `json.js` through `render.JSONScript()`, and `common/authorize.js` (through `render.SharedScript`) followed by `mcpapp/model.js` and `mcpapp/app.js` from its own pack, inlined as it is served.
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
| `key`, `parent` and `inside` of `expert/records/live-records-model.ts`, which `live-records.ts` gives on, the loop paths | The `progress` package, which builds the tree of loop paths, and `crumb` in `web/simple/view.go` | The replay tests of `web/simple` |
| `values.ts`: `secret`, the mask | `SecretName` and `Mask` in `render/json.go` | `TestDetailsFollowTheSharedRules` |
| `json.ts`: `value`, `lineOf`, `long`, `text`, `clip`, `words`, `summary`, `holds`, `bounded`, the value component | `Value`, `ValueLineOf`, `ValueLong`, `ValueTextOf`, `Words`, `Summary`, `Holds` and `Bounded` in `render/value.go` and `text.Clip`, the same markup, for the Run details card, the header's inputs, the Steps panel, `render/rows.go` and `render/model.go`. `json.js` opens a chip's viewer on every page | `json.test.ts` and `TestJSONFollowsTheSharedCases`, over `common/json.cases.json` |
| `json.ts`: `html`, `hide`, `parse`, a value whole as a tree | `JSON`, `HideJSON` and `ParseJSON` in `render/json.go`, the same markup. No page draws a tree on the server now: the viewer draws its tree in the browser with `html` | The same |
| `live-chips.ts`: `relative` and `runId`, the header's relative paths and run id | `relative` and `runID` in `web/simple/head.go`. The head sends each path chip's relative path in `data-rel`, so the Simple page's script computes neither | `live-chips.test.ts` and `TestTheHeaderShowsPathsAsTheExpertPageDoes`, over `common/head.cases.json` |
| `markdown.prose`, the rule `expert/detail/live-detail.ts` renders an agent's output by | `prose` in `web/simple/md.go`, which an agent step's Output in the Steps panel uses | Nothing |
| `kit.count`, the run bar's token counts | `count` in `web/simple/runbar.go`, with the meters, totals and folded line of `meters`, `tokens`, `code` and `summed` in `expert/core/live-format.ts` | `TestCountWritesNumbersAsTheExpertPage` and `TestTheRunBarShowsTheSlotsAndTotals` in `web/simple` |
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

In a test binary, `render`, `web/simple`, `linemap` and `mcpserver` recompute `builtFrom` as they first load their scripts (`tsbuild.Fresh`), and pack again what of `builtPacked` lies outside `builtDir` to compare it with those files of `builtPack` (`packfs.Fresh` with `tsbuild.Written`). The compiled scripts are held only to their sources: a `go generate` running beside the tests, as a check does, rewrites them in place.

They read the sources at `builtSources` and the package's files in the checkout the binary was compiled in, wherever it runs. They panic, saying to run `go generate`, when either changed since the build, so no test that draws a page runs on stale scripts or styles. Such tests include those of `parity`, `cli` and `sitegen/sitetest`, which also read the compiled files on disk. A released binary carries no sources and checks nothing.

`looprail-dev` runs `go generate ./...` before every command that compiles Go, in the checkout or in the staged copy a check makes. The nix packages run it before they build, with `typescript` from nixpkgs, and CI runs it before `go list` and `go test`. Nothing reaches the network.

## Unit tests

A module that decides with no page under it has its tests beside it, as `<name>.test.ts`, such as `common/format.test.ts`, and so has every module of `common/`. They run under `node --test` (using Node's native type stripping) on the compiled scripts.

- A test loads what it tests with `import { load } from '<path to ts>/load.ts'`, then calls `load('common/format')`, which runs the compiled scripts named, by their path under `ts/` without `.ts`, in one global scope, and returns the typed `looprail` namespace. It finds them in the `outDir` of the page's `tsconfig.json`: `simple/` names the Simple page's, `linemap/` the line map page's, `mcpapp/` the MCP app's, and every other the Expert page's.
- A module that draws, such as `dom.ts`, `theme.ts` or `live-modal.ts`, is tested in a jsdom window instead. `loadWindow(html, ...names)` runs the scripts in a fresh window of the page `html` and returns the window, its `looprail` on it. `run(window, ...names)` runs more in it, once a test gave the window what jsdom lacks, such as `matchMedia`. Both take jsdom from `LOOPRAIL_PAGE_MODULES`, as the component tests do. Without it, `TestPageModulesInNode` leaves out only these tests, and fails on them under `CI`.
- `TestPageModulesInNode` in `render` finds every `*.test.ts` under `ts/` and fails if `load.js` or any `*.test.js` exists, so a new test needs no change to it. A test that fails fails it.
- `common/schema.cases.json` holds the page's reading of an input's text, `kit.schema`, to the run's, `Draft.Check` in `front/confirm` and `FromText`: each case is `{name, schema, text, json | error, page?}`, and `kit.test.ts` and `TestAnInputsTextIsReadByTheSharedSchemaCases` run them all.
  - `json` is the JSON the page writes of the value, which the run reads as the same value.
  - `error` is the run's message, where the page's check fails too.
  - A case with `page: "unchecked"` has a pattern only Go reads, such as `\A`, `(?P<n>…)` or `[[:alpha:]]`: the page cannot compile it and passes over it, as it never refuses on a schema rule.
- `TestPageScriptsTypeCheck` checks `load.ts`, `dom.d.ts` and all `**/*.test.ts` and `**/*.component.ts` files with `tsc -p ../ts/tsconfig.test.json --noEmit --typeRoots "$LOOPRAIL_NODE_TYPES"` against `@types/node` pinned in `nix/dev/page-tests/package-lock.json` and the pages' emitted declarations, and `TestPageScriptsLint` lints them with Biome.

## Component tests

Run `looprail-dev test affected` in the dev shell. For a narrow run, use `looprail-dev test unit -n 1 -r 'Test(Live|Simple|Line|Row)Components$' ./internal/front/render ./internal/front/web/simple ./internal/front/linemap`. For the pages `status --web` serves, use `looprail-dev test unit -n 1 -r '^TestStatusWeb(PageDraws\w*|ShowsWhatRunWebShows|ShowsAFailureAsRunWebDoes)$' ./internal/cli`. The web check runs the same tests with the browser tests.

The shell builds jsdom and its helpers from `nix/dev/page-tests/package-lock.json`, passing that module path only to the Node child. Re-enter the shell after a dependency change; no test installs packages. CI fails if Node or the pinned modules are missing.

- Each Go test batches generated fixtures for `node --test`. Put `*.component.js`, or strict `*.component.ts` typed by `dom.d.ts`, in an Expert area, in `simple/`, in `linemap/` for walks, in `linemap/shell/` for the shell or in `linemap/rows/` for visual rows. The suite of the pages `status --web` serves is `internal/cli/testdata/status.component.js`, which runs each check script of `internal/cli` on the page and records `status --web` served.
- `dom.js` opens a fresh window per case. `loadPage` runs the inline scripts in document order, including the Expert fixture's fake stream and content server. Use `tick` to advance the window clock and `ship` to hold a reply until the test answers it.
- The component window sets `data-component` on the document element, which shared scenarios use to separate assertions. A component checks key selection, DOM node replacement and posted payloads. Keep real focus, layout, CSS, scrolling, native dialogs and history in Chromium.
- [The line map inventory](../linemap/VISUALS.md) names the walks, widths and visual row owners. A new file enters the smoke tests automatically.

### The Expert page's scenarios

A scenario of the Expert page is a strict TypeScript check of `render/testdata/checks/`, on `testkit/`, which `internal/browsertest` compiles once per test binary. `checks/prelude.d.ts` types what `render/testdata/live-prelude.js`, which runs first on a live page in place of the server, gives it, such as `check`, `until`, `send`, `push` and `pass`. Each check is one IIFE, since the checks compile as one program.

- `testScript` in `render/live_test.go` puts a check in a page's head, and `liveFile` takes one by its name, `live-core.ts`, beside the scripts of `testdata/` that are still JavaScript.
- `liveComponent` runs such a page in jsdom, by `expert/core/scenario/scenario.component.ts`, at each width it is given and with a query in its address: the scenario passes once it marks the body `data-test="passed"`. Each Go test runs its own, so a scenario keeps its test's name.
- A scenario that measures no layout runs only there. What only a browser can measure, a fit at a width, an overflow or real focus order, stays in a slim Chromium test that runs the same check, or in a Go test that reads the CSS.
- A check that also runs in Chromium guards what it measures with the page's `data-component`, which only the jsdom window sets.
- `live-state-run.ts` is no scenario: it sets `window.testStateRun` and `window.testStates`, typed by `checks/state.d.ts`, for the state scenarios after it, and for `live-modal.js` and `live-state-line.js`. `internal/cli`'s `TestStatusWebPageDrawsTheRecordedStateRun` runs `live-state-io.ts` and `live-state-view.ts` on the page `status --web` serves.

| Check | Its tests in jsdom | What stays in Chromium or in a CSS test |
| --- | --- | --- |
| `live-core.ts` | `TestLiveCore` | Nothing |
| `live-records.ts` | `TestLiveRecords` | Nothing |
| `live-loops.ts`, `live-loops-line.ts` | `TestLiveLoops` | Nothing |
| `live-rows.ts` | `TestLiveRows` | `TestLiveRowsRail`, `live-rows-rail.ts`: the rail's unused and taken on_fail paths, which the Line draws from layout |
| `live-nodes.ts`, `live-node-param.ts` | `TestLiveNodes`, `TestLiveOpensTheNodeOfItsAddress` | `TestLiveNodesReveal`, `live-nodes-reveal.ts`: an opened node scrolls into view |
| `live-detail.ts` | `TestLiveDetail`, `TestLiveDetailItems` | `TestLiveDetailInTheBrowser`: the feed's scroll, the question under Answer and contrast. `TestTheQuestionTakesARowOfItsOwn` holds the question's CSS |
| `live-elements.ts` | `TestLiveElementsAreFoundByTheirName` | Nothing |
| `live-favicon.ts` | `TestLiveFaviconFollowsTheRun`, on the fake clock | Nothing |
| `setup.ts`, `live-setup.ts` | `TestSetupInTheBrowser`, `TestLiveSetup` | `TestTheSetupCardKeepsItsFolderAndChipsInIt` and `TestTheSetupShowsInPlaceOfTheLine` hold the CSS |
| `page.ts` | `TestPageInTheBrowser` | `TestPageLayoutInTheBrowser`: colours, the return paths, the steps panel's fit and the saved look on reload |
| `live-state.ts` | `TestLiveState`, `TestLiveStateOfALooprailWithNone` | `TestTheStateChipsLookPressable` holds the chips' cursor and border |
| `live-state-history.ts` | `TestLiveStateViewTruncatedHistory` | Nothing |
| `live-state-view.ts` | `TestLiveStateViewOfALooprailWithNone` | `TestLiveStateView`, at 390, 820 and 1440: focus, themes, stacking, overflow, back and reload |
| `live-state-io.ts` | `TestLiveStateIO`, `TestLiveStateIOOfAnAgentStep`, `TestLiveStateIOOfALooprailWithNone` | `TestLiveStateIOReadsInBothThemes`: contrast and overflow |
| `live-state-render.ts` | `TestThePageDrawsTheStateAsTheLivePage` | Nothing |

### Replaying a reduction

Set `LOOPRAIL_BROWSER_REPLAY` to a comma-separated list for one uncached run. Each name adds its Chromium assertions while the component proof and the other groups keep running. For example, from the dev shell run

```sh
LOOPRAIL_BROWSER_REPLAY=trail looprail-dev test unit -n 1 -r '^TestLive(Trail|Components)$' ./internal/front/render
```

- The Expert groups are `requests`, `confirm`, `trail` and `keys`. Each selects its own live script. Trail expands earlier rows and Keys walks episodes independently. Core, Records and State history have no group: they run in jsdom alone.
- Simple has `updates` and `chips`. Run `TestSimpleComponents` to include the old browser probes, `web/simple/testdata/replay-update.ts` and `replay-header.ts`, on their original Go fixtures.
- The line map has no group: every row check of `rows.ts` runs in jsdom on every fixture, and only what the rows of its set `measured` measure runs in Chromium, on four pages. `TestWalkSelection` holds the files the walks load in Chromium.

To keep a group in Chromium, enable its name in `browsertest.Replay` independently of the environment. No runner or inventory change is needed.

### Which test covers a change

Each pair ran the original Chromium check and its replacement on the same generated fixture and temporary faulty script, after both passed before injection. **Both failed** means each rejected the named fault.

The initial comparisons used the scripts at `3562b31f` with the component proofs before removal. **Review** marks comparisons repeated or added on `4aa9cf4f` with these changes.

#### Line map

The two walks in `linemap/map_test.go` and the component suite share the control assertions in `testdata/checks/keys.ts`. The review compared the original Chromium walk at 390 px with both component widths. The visual rows below live in `linemap/testdata/checks/rows.ts`, which runs every row in jsdom and only the measures of its set `measured` in Chromium.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `keys.ts`, arrows, Home and End | `TestLineComponents`, focus and endpoints | Selected walks exercise real focus | Review, `lines.toml`, clamp to index 1. Both failed on Home. |
| `keys.ts`, stop selection and redraw | `TestLineComponents`, pressed stop and focus | All inputs pick a stop. Selected walks check focus and opacity. | Review, `lines.toml`, disable focus restoration. Both failed on the picked stop. |
| `keys.ts`, previous and next, disabled endpoints and focus transfer | `TestLineComponents`, strip | Selected walks check movement and focus on Clear | Review, `lines.toml`, previous targets itself or next stays enabled on outputs. Both failed on each fault. |
| `keys.ts`, strip and card Clear | `TestLineComponents`, both buttons | Selected walks return focus to the stop | Review, `lines.toml`, remove each button's clear attribute separately. Both failed on each button. |
| `keys.ts`, taps inside and outside the card | `TestLineComponents`, spotlight | Selected walks check the pick and focus | Review, `lines.toml`, ignore background taps or clear on card taps. Both failed on each fault. |
| `keys.ts`, plain and Ctrl-click on a step link | `TestLineComponents`, activation and default action | Selected walks check browser handling and focus | Review, `lines.toml`, disable link dispatch or intercept Ctrl-click. Both failed on each fault. |
| `keys.ts`, dive and Back | `TestLineComponents`, nested paths | All inputs dive, fit and return. Selected walks check focus and scroll. | Review, `nested/root.toml`, ignore Back. Both failed to restore focus to one. |
| `any.ts`, viewport, order and Tab. `keys.ts`, motion | Chromium retained | Both sizes, including nested and return paths | Chromium failed on a 4000 px page and on a running animation. In review it rejected an inert child and hidden stops. |
| `rows.ts`, B3 glance | `TestRowComponents`, B3 | Strip controls and fit | `lines.toml`, change polite to off. Both failed. |
| `rows.ts`, L6 fork, L7 join and L10 fan | `TestRowComponents`, same ids | Track geometry and fit | `lines.toml`, remove fork dots, join dots or thin tracks. Both failed for each id. |
| `rows.ts`, G2 kinds, G3 tracks, G4 marks and G5 state | `TestRowComponents`, same ids | Folded legend | `nested/root.toml`, remove the kind icon and corrupt the slot, fork and output labels. Both failed for all four ids. |
| `rows.ts`, T3 child heading | `TestRowComponents`, T3 | Dive, visible heading and fit | `nested/root.toml`, replace runs with stops. Both failed. |
| `rows.ts`, SP4 description and U2 temp folders | `TestRowComponents`, SP4 and U2 | State and Setup navigation and scrolling | `layers.toml`, wrong description and variable annotation. Both failed for each id. |
| `rows.ts`, V1 step source | `TestRowComponents`, V1 spans and masks | Each Source button must open visible content | `lines.toml`, advance line numbers by one. Both failed. In review Chromium also failed when Source ignored the click. |

The new layer matrix separately caught hiding state marks only when State and Facts were on together, on `layers.toml` at both widths.

#### Simple

The browser cases are in `web/simple/page_test.go`. The replacements are in `simple/page.component.ts`. A row whose Chromium test is gone retains no assertion.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `TestAnUpdateSwapsThePartsIn`, now and title | Running page, view stream and partial update; `viewURL` in `simple/model.test.ts`; `TestTheViewStreamDrawsThePinnedStop` in `front/web` | None, removed | Review, running demo, write wrong instead of the update title. Both failed. |
| `TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing`, identical first update | Identical update, mutations and node identity | Served update | `wave_tickets` at q1, bypass the first fragment comparison. Both failed on unwanted replacements. |
| Same case, changed update replaces only now | Identical update, second message | Served update | Review, `wave_tickets` at q1, discard the changed now part. Both failed on zero replacements. |
| `TestTheHeaderChipsCopyTheirPaths`, path, announcement and expiry | Copy and defer, fake clock | None, removed | `single_ticket` at line 400, copy wrong or leave copied after expiry. Both failed on each fault. |
| `TestTheHeaderKeepsItsChipsAsItIsDrawnAnew`, hover through redraw | Copy and defer, tip and identity | Served focus and blur | Review, `single_ticket` at line 400, omit chip resynchronisation. Both lost the tip. |
| Same case, defer redraw until feedback ends | Copy and defer, Second and Third titles | Served copy feedback | `single_ticket` at line 400, bypass the flashing guard. Both failed on premature replacement. |
| `TestTheEstimateExplainsItselfOnlyInItsTip`, open, hush and forget through redraws | Estimate, aria-expanded and data-hush | None, removed; that the focus shows the tip is `page.css` alone | `single_ticket` at line 400. Not compared against a faulty script; a forced failure showed the case runs to its end. |
| `TestReleaseOnThePageAsksAndPostsTheSignal`, Release… and its post | Release… on the Steps panel | None, removed | Wait on until.signal, pinned. Not compared against a faulty script; a forced failure showed the case runs to its end. |
| `TestTheExpertModalsAnswerTheRunOnThePage`, Stop, request, failure, grid, step question, sign-in and Outputs | Expert controls and requests | `web/simple/testdata/modals.ts`, below | `build` failed and asking, pinned. Not compared against a faulty script; a forced failure showed the case runs to its end. |

#### Expert

The original cases are in `render/testdata/`. `TestLiveComponents` uses `rows.toml` for Trail and Keys, at both widths, and `ship.toml` for the other cases. Core, Records and State history are now scenarios of `render/testdata/checks/` that their own tests run in jsdom alone, as above, so their Chromium assertions are gone.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `live-core.js`, replace one execution at a shared path | `TestLiveCore`, `checks/live-core.ts` in jsdom | None, removed | Keep running status at docs/stale. Both failed. |
| `live-records.js`, joins and input paths | `TestLiveRecords`, `checks/live-records.ts` in jsdom | None, removed | Review, join paths with !. Both failed on canary. |
| `live-records.js`, newest three, parent rollup and retry summary | The same | None, removed | Review, keep two rows or break the summary separator. Both failed on each fault. |
| `live-records.js`, search filter, count, pages, cursor and error | The same | None, removed | Drop the before cursor. Both failed on page one. |
| `live-records.js`, fetched rows, late count and retention | The same | None, removed | Allow stale replacement. Both failed when the older row displaced canary. |
| `live-state-history.js`, tied changes | `TestLiveStateViewTruncatedHistory`, `checks/live-state-history.ts` in jsdom | None, removed | Drop the second change at one tick. Both saw ten instead of eleven. |
| `live-state-history.js`, eviction after 50,000 records | The same | None, removed | Review, double the page limit. Both failed on missing truncation. |
| `live-trail.js`, quiet items, grouping and bound after expansion | Trail, fold and expand | Grouping, scrolling, raw value dialog and initial bound | Reverse groups or raise the budget to 600. Both failed. Review phone expansion exposed 500 browser and 498 component rows. |
| `live-keys.js`, bracket movement | Keys, next and previous episode | Search, G, scrolling and dispatch | Review, reverse the ] direction. Both failed on the first episode move. Both also caught G going to row zero. |
| `live-requests.js`, c2 Start over | `requests/ship.component.js`, checkpoint | c1 Continue and real reply journey | Send continue true. Both failed on c2. |
| `live-requests.js`, identity, refusal and handoff | `requests/ship.component.js`, refused reply and late success | q1 submit, refuse, reopen and resubmit, q6/q7 handoff, focus and Tab | Wrong id, cleared draft or late success closing the next request. Both failed on each fault. |
| `live-ask.js`, a1 confirmation, a2 choice and a4 form | `requests/ship.component.js`, agent choices | All cases, including forms, proposals, attachments, validation, focus and reopening | Send pg instead of lite or count 4 instead of 3. Both failed. |
| `live-ask-human.js`, h1 selected options, h2 default and h3 text | `requests/ship.component.js`, human answers | All cases, including file link, group order and first focus | Reverse d, b. Both failed. |
| `live-confirm.js`, c4 required field and blocked Start | `confirm/ship.component.js`, required inputs | Other validation, native controls and handoff | Change is required to required. Both failed on c4. |
| `live-confirm.js`, c2 edits, payload, busy state and refusal | `confirm/ship.component.js`, edited review | Start, Cancel, command line, scrolling and handoff | Duplicate Start, corrupt payload or clear the refused limit. Both failed on each fault. |

Requests, Ask and Ask Human still run at 390×844 and 1440×1000. Requests keeps q1 through refusal, Escape, reopen and Ctrl+Enter, the checkpoint's Continue, and the q6/q7 handoff. The component owns the c2 Start over permutation.

Confirm runs at 390×844 and 1400×1000, keeping the c2 edited review and refusal, c3 JSON editor, c6 busy dismissal, c11 checkpoint handoff, command line, inputs and Cancel. The component owns the c4 empty required field. Migration and reload retain their browser tests.

### Simple and Gen cases kept in Chromium

None of these has a matching component journey with the same fault demonstrated. The Simple tests are in `web/simple/page_test.go` and the Gen test is in `web/simple/gen_test.go`. Their checks are strict TypeScript in `web/simple/testdata/`, which `internal/browsertest` compiles with `testkit/`.

| Test | Browser obligation |
| --- | --- |
| `TestAValueOpensInTheViewer` | Inline fit, native viewer and focus return after redraw |
| `TestTheRunDetailsCardAndEveryInput` | Nested dialogs, phone fit and scroll position |
| `TestTheExpertModalsAnswerTheRunOnThePage` | Native `:modal` viewer, +N chip hit test below `.inrow`, group heading colours and tall-modal fit, at a phone's and a desktop's width |
| `TestTheGenViewAtAPhonesWidthInEachTheme` | Phone and desktop overflow, screen height and themes |

### Migration evidence and pending benchmarks

Both runners ran the same four generated cases and caught stale record replacement, a wrong clipboard path, replacement of an identical part and loss of a refused draft. Cold runs took 1.298 s with Node and 2.624 s with Jest. Jest removed no clock, response or isolation helper, so the shell supplies only the Node runner and its dependencies.

The 47-input inventory at `3562b31f` required 188 walk loads. The selection uses 94 normal loads, including 12 full walks, and eight reduced-motion loads. The walks in Chromium now load the four files of the table of walks in `linemap/VISUALS.md`, eight normal loads and four under reduced motion, and the rows load four pages, eight loads, where every input and page ran before; jsdom runs the rest on every input. Run `TestWalkSelection` and the two [walks](../linemap/VISUALS.md#representative-keyboard-walks) with `-v` to get the counts for the current tree.

The review used fresh Node processes with `--test-randomize`, seeds 1 through 30. The map and row inputs also used Python `random.Random(i).shuffle` for i from 0 through 29, reversing the width list on odd i. There were no retries or timeouts.

| Group | Cases per run | First passes | First failures |
| --- | --- | --- | --- |
| Records, Core, State History | One of each | 30/30 | 0 |
| Trail and Keys | Each at 390 and 1440 | 30/30 | 0 |
| Requests, Ask and Ask Human | Four ship cases | 30/30 | 0 |
| Confirm | Two ship cases | 30/30 | 0 |
| Simple | Three cases | 30/30 | 0 |
| Line map | 47 inputs at two widths | 30/30 | 0 |
| Visual rows | 31 files and folders at two widths | 30/30 | 0 |

After the last nested navigation changes, the 24 multi-file inputs and the visual rows passed another 30 runs each with the same order scheme. The served update and header focus tests each passed 15 Chromium runs with Go shuffle seed 33 and 15 with seed 44. A warm `TestSimpleComponents` cache hit became a fresh run after touching either `dom.js` or `load.js`.

The local web samples ran on a 32-CPU host with uncontrolled cache and load. Each passed on the first attempt with no retries or timeouts. The review run used the shell's Node and the Nix output for the pinned modules, with `LOOPRAIL_PAGE_MODULES` set explicitly because the shell predated the lock file.

| Local sample | Web | Render | Line map excluding walks | Keyboard | Reduced motion | Walks combined | Simple | CPU time | Peak child RSS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Original | 177.63 s | 62.028 s | 32.889 s | 15.025 s | 13.040 s | 28.065 s | 7.283 s | 698.73 s | Unrecorded |
| Before review | 81.20 s | 21.647 s | 20.067 s | 9.258 s | 1.417 s | 10.675 s | 7.670 s | 491.58 s | 1,308,976 KiB |
| Review | 95.02 s | 21.472 s | 34.141 s | 9.144 s | 1.474 s | 10.618 s | 7.410 s | 640.06 s | 1,234,924 KiB |

The review run kept 102 browser walk loads, with the added time over the earlier migration sample concentrated in the line map outside the browser walks. The component suite exercises the spotlight at both widths and renders 16 layer combinations, batching inputs into four Go subtests that reuse layer coverage for identical file definitions within each batch. CPU time rose from the earlier migration sample and remained below the original local sample.

Performance graduation is deferred until ten alternating pairs of the original and integrated revisions run on the same slow-runner class. Keep the site matrix, five-minute Go timeout and single check retry unchanged. Use each revision's dev shell with matching load and cache conditions.

For each `looprail-dev check web`, save any `.tmp/checks/web.flaky` or `web.failure` before the next run. Record first failures, retries, timeouts, package and total times, both walks and their sum, navigations, CPU time and peak memory. Report incomplete attempts separately.

Compare completed medians against the 25% web and 35% combined walk targets. Check render against 240 seconds and investigate any increase in first-attempt failures or resource use. Local timings alone cannot establish these results.

## The root

The pages define one global of their own, `looprail`, and every script reads another's namespace from it: `looprail.kit`, `looprail.live`, `looprail.modal`.

- It is one because a script, not a module, can share only through the global scope, and one root keeps the page's names out of `window`, where a name of the browser's or of a test's could clash with them.
- It is a namespace, so `tsc` types each read: a script that calls what another does not export fails the build, which a `window` global typed by hand would not catch.
- A page carries some scripts only some of the time: `live*.js` only on the live page, `state-file.js` only on a page `looprail render` wrote. A script that must know which page it is on checks the root at run time, as `kit.ts` checks `looprail.live`.
- The browser tests read the root too. `TestPageScriptsTypeCheck` checks their calls against the declarations `tsc` emits from this tree, and `TestPagesDefineNoGlobalButTheRoot` fails a page whose scripts define a `window` global of their own.
