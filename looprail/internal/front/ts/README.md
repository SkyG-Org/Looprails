# The pages' TypeScript

This folder holds the TypeScript of the two web pages `--web` serves (the Simple and Expert pages), of the line map page `looprail render` draws, of the MCP app (`ui://looprail/runs` and `ui://looprail/run`), and of the browser checks' shared testkit (`testkit/`). It says how the scripts are laid out, built and tested. Plain `tsc` compiles them in strict mode, with no bundler, and Git tracks no compiled script. Git holds no JavaScript but the vendored `markdown-it.min.js`, as `TestRepoTracksNoRawJavaScript` holds.

## The tree

| Folder | Holds |
| ------ | ----- |
| `common/` | Its own project, built once: modules shared across pages, such as `escape.ts`, `markup.ts`, `dom.ts` (the typed DOM builder, below), `values.ts`, `json.ts`, `authorize.ts` and `events.d.ts` (held to `protocol/events` by `TestEventTypesMatchTheProtocol`). |
| `simple/` | The Simple page, with its `tsconfig.json`. |
| `linemap/` | The line map page, with its `tsconfig.json`: one script per subject, each adding to `looprail.linemap`, such as `data.ts`, `layout.ts`, `map.ts`, `spotlight.ts`, `card.ts` (the full card), `source.ts`, `syntax.ts`, `trail.ts` (the trail of a dive), `state-page.ts`, `setup-page.ts` and `app.ts`. |
| `mcpapp/` | The MCP app (`ui://looprail/runs` and `ui://looprail/run`), with its `tsconfig.json`: `model.ts` (pure JSON-RPC/payload/draft helpers) and `app.ts` (`postMessage` transport and typed DOM views under `looprail.mcpapp`). |
| `expert/<area>/` | The Expert page, one folder per area, such as `page/` and `shell/`, with one `tsconfig.json` for the page in `expert/`. An area's pure rules may be a module of their own, with its `*.test.ts`, as below. |
| `stamp/` | The Go command `go generate` runs: it builds a page with `tsc` and stamps it, below. |
| `tsbuild/` | What `stamp` and the pages' tests read a tsconfig with: its `outDir`, its references, the hash of its sources, and whether its last build passed and is of them. |
| `testkit/` | Shared strict TypeScript helpers (`dom.ts`, `wait.ts`, `events.ts`, `guard.ts`) for browser checks under `namespace looprailTest`, compiled with each check suite by `internal/browsertest`, once per checkout, not stamped into page packs. |
| [`site/ts/`](../../../../site/ts/) | Not here: the website's TypeScript. It references the `common/` project, reads the declarations of its one build, compiles none of it, and carries render's copy (`render.SharedScript`), as `sitegen/build`'s package doc says. |
| `load.ts`, `batch.ts` | `load` runs compiled scripts from each page's tsconfig `outDir`, `withFault` gives a `testdata` file's path, both applying `LOOPRAIL_FAULT`, and `fixture` a frozen JSON fixture. `prepare` and `runPrepared` run a page's inline scripts. `batch.ts` guards and reports the unit tests' batches. |
| `dom.ts` | The jsdom window harness of the component tests, `*.component.ts`: `page`, `live`, `ship` and `fixtures`, with the types `Case`, `Ship` and `ComponentWindow`. Each case gets a fresh window, a fake clock, a blocked network and the fixtures the Go test drew. |
| `tsconfig.test.json` | Strict config (`nodenext`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noEmit`) for `load.ts`, `dom.ts`, `batch.ts`, `**/*.test.ts`, `**/*.component.ts`, `render/testdata/pure/` and `internal/cli/testdata/*.component.ts` against emitted page declarations and `@types/node`. |

Each page tsconfig references `../common` and takes its files by glob: its own `**/*.ts` and `../common/**/*.ts` (read as declarations), excluding `**/*.test.ts` and `../common/**/*.test.ts` (and, in `simple/`, `linemap/` and `expert/`, `**/*.component.ts`), and emits `.d.ts` declarations beside the compiled `.js` scripts (left out of `scripts.pack`). A new file needs no change to a tsconfig. `testkit/tsconfig.json` includes only its own `**/*.ts`, and a check suite, as `render/testdata/checks/tsconfig.json`, includes its own `**/*.ts` plus the testkit's.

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
- A script builds its elements with `looprail.dom` (`common/dom.ts`): `el(tag, attrs, ...children)` makes an element, its properties, classes, `dataset`, attributes, style and listeners typed by its tag, and writes every string child as text; `frag(...children)` makes a fragment, so a part is drawn in one repaint with `replaceChildren(frag(...))`. Nothing it is given is parsed as markup, so it needs no escape.
- `svg(tag, attrs, ...children)` makes an SVG element the same way. `looprail.kit.miniEl`, `iconEl` and `defsEl` draw a kind's pictures as nodes, the twins of the strings `mini`, `icon` and `defs`, which `common/kit-pictures.test.ts` holds to serialize alike.
- `looprail.markup` is left for HTML a server or markdown-it rendered, and for the markup the line map and the Line's SVG rail still build as strings ([the lint](../lint/README.md)).
- What a script decides with no page under it goes in a pure module beside it, `live-<name>-model.ts`, under `looprail.<name>Model`, with its own `*.test.ts`. It reads no document, and loads right before the script that draws with it, since `-` sorts before `.`. The Simple page carries it when it carries that script (`simpleScripts`).
  - They are `notes/live-notes-model.ts`, `trail/live-trail-model.ts` (`looprail.trailModel`), `trail/live-link-model.ts` (`looprail.linkModel`), `op/live-op-model.ts` (`looprail.opModel`), `shell/live-control-model.ts` (`looprail.controlModel`), `shell/live-retitle-model.ts` (`looprail.retitleModel`), `shell/live-outputs-model.ts` (`looprail.outputsModel`), `records/live-records-model.ts`, `state/live-state-model.ts`, `confirm/live-confirm-model.ts` and `live-migrate-model.ts`.
  - Also `requests/live-requests-model.ts`, `live-ask-model.ts`, `live-failure-model.ts`, `live-signal-model.ts` and `live-grid-model.ts`, which adds to `looprail.grid`.
- The run bar's words and the tab's icon are `core/live-format.ts`, `looprail.runFormat`, with its `*.test.ts`. It loads after `live.js`, which reads it only when it paints.
- `looprail.dom` narrows what the DOM gives, so a script asks rather than casts: `asElement(x, Kind?)`, `asInput`, `target(e)`, `closest`, `one` and `all` give elements of a type, `data(e, key)` a data- attribute as a string, and `isRecord` says a value is a plain object.
- `tsc` 7, which the dev shell pins at 7.0.2, has no `amd` or `system` for `--module`, so the files cannot be modules joined by a loader. It removed `outFile`: a tsconfig that sets it fails with TS5102. So no page is built as one file, and each page joins its compiled files in Go.
- Every `.ts` compiles to one `.js` of the same base name, which is the name a page carries it by.

## How a page carries its scripts and styles

`tsc` writes each page's files under its Go package, in the `outDir` of the page's `tsconfig.json`, `assets/gen/`, which Git ignores, with the paths they have under `ts/`. The tsconfig is the one place that names the folder: `stamp` writes it into the package as `builtDir`, and `load.ts` reads it.

Each package embeds its scripts as one pack, which `stamp` writes (below) and `internal/packfs` serves beside the files embedded as they are, decoding it on first use. `render` packs `assets/css/`, `assets/vendor/` and its sprite of kind icons, `assets/sprite.svg`, too, and keeps its icon as it is. `web/simple` packs `assets/page.css` too, and `linemap` `assets/linemap.css`. Text compresses far better as one stream, so the binary carries about a fifth of their bytes.

No package carries its templates, `assets/*.html.tmpl`: `go generate` writes each as a Go renderer, `tmpl_gen.go`, after the stamps (`internal/tmplgen`).

`web/simple`, `linemap`, `mcpserver` and the site compile none of `common/`: they read the declarations of its one build, in `render`'s `outDir`, and carry `render`'s copy, through `render.SharedScript` (and `render.JSONScript` for the MCP app), so the binary holds them once. `TestThePageCarriesTheOneBuildOfTheSharedModules` (in `web/simple` and `linemap`) and its twins in `mcpserver` and `sitegen/build` fail on a page that does not reference `../common`, or holds a copy of its scripts.

Both tsconfigs set `removeComments`, so the compiled scripts carry no comments. A test finds a script on a page by its compiled text, not by a comment.

Two things are left out on purpose:

- The scripts are not minified. The dev shell and the nix builds hold no minifier, and the pack's compression already takes most of the gain. Stripping the whitespace of the Expert page's compiled scripts takes their gzipped size from 204 KB to 180 KB, so a minifier would add a build tool to save about 25 KB of the binary.
- The bundles are joined on first use, not in `go generate`. The Expert page and the Simple page both carry `vendor/markdown-it.min.js`. Joining them ahead would put it in the pack twice, since it is longer than gzip's 32 KB window, and add its 45 KB, gzipped, to the binary.

- The Expert page: `loadAssets` in `render/design.go` names its scripts by base name, in `pageScripts` and `theme-head.js`, and joins them in that order. It reads each from `builtDir`, and from nowhere else. The live set is `live.js`, then `live-answer.js`, which the scripts that answer a request read as they load (`liveHead`), then every other `live*.js` by base name, which `TestTheLiveScriptsLoadInTheirOrder` holds. Two compiled scripts of one base name panic.
- The line map page: `shared`, `scripts` and `sheets` in `linemap/page.go` list what it carries, in order.
  - First `common/escape.js`, `common/markup.js`, `common/dom.js`, `common/kit.js` and `common/theme.js`, through `render.SharedScript`.
  - Then `linemap/data.js`, `linemap/syntax.js`, `linemap/source.js`, `linemap/address.js`, `linemap/nav.js`, `linemap/layout.js`, `linemap/words.js`, `linemap/marks.js`, `linemap/card.js`, `linemap/spotlight.js`, `linemap/trail.js`, `linemap/state-page.js`, `linemap/setup-page.js`, `linemap/map-wide.js`, `linemap/map-narrow.js`, `linemap/legend.js`, `linemap/map.js` and `linemap/app.js`.
  - Its styles are `render.Tokens()`, then `render.BaseStyle()`, the shared resets, focus ring and reduced motion, then `linemap/assets/linemap.css`, whose classes and ids start `lmap-`.
  - `linemap.HTML` and `linemap.Folder` write them into `linemap/assets/page.html.tmpl`, through its renderer, with the definition document as one JSON block, `#looprail-definition`, which `data.ts` reads.
  - It is a file, not a served page: it fetches nothing, and its Content-Security-Policy allows no host.
  - It carries no script of `expert/` but `theme-head`, and none of the Expert page's sheets; `TestThePageCarriesNothingOfTheExpertPage` in `linemap` holds both. It compiles none of `common/`, as `web/simple` does.
- The Simple page: `common` and `scripts` in `web/simple/simple.go` list its compiled files in order: `common/escape.js`, `common/markup.js`, `common/dom.js`, `common/format.js`, `common/kit.js`, `common/values.js`, `common/json.js`, `common/content.js`, `common/authorize.js`, `common/markdown.js`, `common/live-chips.js`, `common/live-header.js`, `common/live-modal.js`, `common/live-opctl.js` and `common/theme.js`.
  - Then come `render.SimpleScript`, markdown-it and the Expert page's live scripts that `simpleScripts` in `render/design.go` names, in the live order, as `TestTheSimplePageCarriesItsLiveScriptsInTheLiveOrder` holds. Last come `simple/model.js` and `simple/page.js`, which put what they share under `looprail.simple`, as `TestTheSimpleScriptsDefineNoGlobalButTheRoot` holds.
- `common/theme.ts` is the Theme dialog of both pages, which the Expert page carries as `theme.js` among its `pageScripts`. `expert/theme/theme-head.ts` applies a stored look before a page the server does not serve paints.
- The Simple page's body is `data-page="simple"`, which runs `live.js` headless: it follows the run's events and starts the scripts that draw the Expert page's requests, modals, controls, outputs and Ask Operator view, and paints none of the header, which the server draws.
- A shared module is carried by each page that lists it. The Expert page carries `escape.js`, `markup.js`, `dom.js` and `format.js` first, so every script after them can use them, and `values.js`, `json.js`, `content.js` and `authorize.js` after `kit.js`.
- The MCP app, `mcpserver/app.html`, carries `render.Tokens()` and `render.JSONStyle()` for styles, `escape.js`, `markup.js`, `dom.js`, `values.js` and `json.js` through `render.JSONScript()`, and `common/authorize.js` (through `render.SharedScript`) followed by `mcpapp/model.js` and `mcpapp/app.js` from its own pack, inlined as it is served.
- `content.ts` names the addresses of the server's content route, which the Expert page reads through `looprail.live` and the Simple page's Steps panel on Show log.
- The Steps panel is drawn on the server, in `web/simple/steps.go` and `web/simple/assets/page.html.tmpl`, with the headings, section order and `lv-` class names of `expert/detail/live-detail.ts` and `expert/line/live-io.ts`, copied, not shared. `TestTheStepsPanelReadsAsTheExpertPage` in `web/simple` fails when one of those headings or classes is no longer in the Expert page. [What the Simple page does on the server](#what-the-simple-page-does-on-the-server) lists the rest.
- The Simple page draws its values on the server with `render.Value`, the twin of `json.ts`'s `value`. A shared module whose name starts with `live`, as `common/live-chips.ts`, the header's path chips, or `common/live-modal.ts`, is in the Expert page's live set.
- `common/live-header.ts` folds the sections of the one header the two pages share, keeps the address saying which are open, pins the title row and the status bar. It marks the current entry of the selector of the views, and on the Expert page changes the view in place from it. On the Expert page it draws the header's Ask Operator control, selector, inputs and status bar from the Simple page's changes, at `view`.
- `common/live-opctl.ts` counts the operator's new updates on the badge of the header's Ask Operator control. The server draws the control for both pages from the `op` template of `web/simple/assets/page.html.tmpl`, and the Expert page takes it from the Simple page's changes. A click on it shows the Ask Operator view of `expert/op/live-opview.ts` on either page: the Simple page shows it at `#operator`, in place of the run, from `simple/page.ts`, and the Expert page as a view of its own.
- The control works the same on both pages. `opctl.paint` gives it its label, Close Operator while the view shows, and has `looprail.header.mark` mark no entry of the selector of the views while it shows. `opctl.closeTo` picks where Close Operator returns: the page the view was opened from, else the mode last used in the browser.
- The pages' styles are plain CSS, one copy of each, carried inline. `render/assets/css/` holds the Expert page's sheets, in the order of `pageStyles` and `liveStyles` in `render/design.go`, and those every page shares.
- `render/shared.go` hands the shared sheets to the others: `Tokens()`, the colours of both themes, `BaseStyle()`, the resets, prose, kind and status shapes, then `ThemeDialogStyle()`, `DetailStyle()`, `JSONStyle()`, `HeaderStyle()` and `SimpleStyle()`. The Simple page adds `web/simple/assets/page.css`, the line map `linemap/assets/linemap.css`, and the site `site/static/*.css`. The MCP app carries `Tokens` and `JSONStyle` alone.

## What the Simple page does on the server

The Simple page's own script only swaps in the HTML the server draws, so the helpers that turn a run's progress into words are server-side only on it: Go does their work, and they stay in the Expert page's tree. The Steps panel's script uses `format.dayTime`, which writes the panel's times in the viewer's own time, and `content.output`, which names the output.log Show log reads. Each helper below is server-side only on the Simple page; the Expert page's scripts it carries draw what a person answers or does.

| The Expert page's helper | Its work on the Simple page | What holds the two alike |
| ------------------------ | --------------------------- | ------------------------ |
| `key`, `parent` and `inside` of `expert/records/live-records-model.ts`, which `live-records.ts` gives on, the loop paths | The `progress` package, which builds the tree of loop paths, and `crumb` in `web/simple/view.go` | The replay tests of `web/simple` |
| `values.ts`: `secret`, the mask | `SecretName` and `Mask` in `render/json.go` | `TestDetailsFollowTheSharedRules` |
| `json.ts`: `value`, `lineOf`, `long`, `text`, `clip`, `words`, `summary`, `holds`, `bounded`, the value component | `Value`, `ValueLineOf`, `ValueLong`, `ValueTextOf`, `Words`, `Summary`, `Holds` and `Bounded` in `render/value.go` and `text.Clip`, the same markup, for the Run details card, the header's inputs and the Steps panel. `json.js` opens a chip's viewer on the run's two pages | `json.test.ts` and `TestJSONFollowsTheSharedCases`, over `common/json.cases.json` |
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

A page's stamp builds the projects it references first, as `common/`, then the page, each with `tsc -p`, unless the record of its last build is of its sources and tsc now and its scripts are there (`tsbuild.Build`): so `common/` compiles once, and nothing while nothing changed.

Each page's package has one `//go:generate` line, `go run ../ts/stamp ../ts/<page>`, followed by the package's files it packs. The stamp builds the page, then removes each compiled script of its `outDir` that the page does not write (`tsbuild.Prune`). It writes the scripts and those files as one pack, `scripts.pack` in the `outDir`, and `ts_gen.go`, which Git ignores. `ts_gen.go` declares four constants, then `builtPack`, the pack it embeds, with `builtPacked` and `builtPackage`, what the pack holds and where:

- `run_go_generate_in_looprail_first`, which the package refers to, so a `go build` before `go generate` fails with `undefined: run_go_generate_in_looprail_first`. An undefined symbol carries no prose, so its name says the command; the comments above the `//go:generate` lines, and the panic of a script that is not built, say `the page's scripts are not built: run "go generate ./..." in looprail/ (or looprail-dev gen)`.
- `builtDir`, the `outDir` from the package's folder, where the package reads its scripts.
- `builtSources`, the page's tsconfig folder from the root of the module.
- `builtFrom`, the hash of the `tsconfig.json` and the `.ts` files it compiles (`tsbuild.Hash`), then the tsc that compiled them, by its resolved path (`tsbuild.Stamp`). A source added, changed or deleted, or another tsc on `PATH`, makes the scripts stale.

In a test binary, `render`, `web/simple`, `linemap` and `mcpserver` recompute `builtFrom` as they first load their scripts, and ask for the record of a build that passed with it (`tsbuild.Fresh`), and pack again what of `builtPacked` lies outside `builtDir` to compare it with those files of `builtPack` (`packfs.Fresh` with `tsbuild.Written`). The compiled scripts are held only to their sources: a `go generate` running beside the tests, as a check does, rewrites them in place.

They read the sources at `builtSources` and the package's files in the checkout the binary was compiled in, wherever it runs. They panic, saying to run `go generate`, when either changed since the build, so no test that draws a page runs on stale scripts or styles. Such tests include those of `parity`, `cli` and `sitegen/sitetest`, which also read the compiled files on disk. A released binary carries no sources and checks nothing.

`looprail-dev` runs `go generate ./...` before every command that compiles Go, in the checkout or in the staged copy a check makes. The nix packages run it before they build, with `typescript` from nixpkgs, and CI runs it before `go list` and `go test`. Nothing reaches the network.

## Unit tests

A module that decides with no page under it has its tests beside it, as `<name>.test.ts`, such as `common/format.test.ts`, and so has every module of `common/`. They run under `node --test` (using Node's native type stripping) on the compiled scripts, in two batches that [build-once.md](../../../../docs/contributing/web-baseline/build-once.md#the-unit-tests-batches) describes.

- A test loads what it tests with `import { load } from '<path to ts>/load.ts'`, then calls `load('common/format')`, which runs the compiled scripts named, by their path under `ts/` without `.ts`, as a page does, and returns the typed `looprail` namespace. Each load has its own root and `globalThis`: a stub, such as `document`, goes there, with `globalsOf(root)`. It finds them in the `outDir` of the page's `tsconfig.json`: `simple/` names the Simple page's, `linemap/` the line map page's, `mcpapp/` the MCP app's, and every other the Expert page's.
- A module that draws, such as `dom.ts`, `theme.ts` or `live-modal.ts`, is tested in a jsdom window instead. `loadWindow(html, ...names)` runs the scripts in a fresh window of the page `html` and returns the window, its `looprail` on it. `run(window, ...names)` runs more in it, once a test gave the window what jsdom lacks, such as `matchMedia`. Both take jsdom from `LOOPRAIL_PAGE_MODULES`, as the component tests do. Without it, `TestPageModulesInNode` leaves out only these tests, and fails on them under `CI`.
- `TestPageModulesInNode` in `render` finds every `*.test.ts` under `ts/`, so a new test needs no change to it. A test that fails fails it. `TestTheNodeTestsRejectTheirFaults` in `render` runs the tests each fault of `render/testdata/faults.json` names with `LOOPRAIL_FAULT` set to its JSON, `{file, find, replace}`. `load` and `withFault` then put that change in the one script, and the tests must fail on each assertion the fault's `fails` names, a test and the start of its message. A pass, another test's assertion, a syntax or type error, a stale script or a timeout is no catch.
- `linemap/nav.ts` (`looprail.linemap.nav`) decides the Line map's moves, with `nav.test.ts`. `expert/state/live-state-model.ts` holds the paging of the live history, `PAGE`, `PAGES`, `WINDOW`, `reading`, `took` and `inTurn`, with `live-state-paging.test.ts`.
- `common/schema.cases.json` holds the page's reading of an input's text, `kit.schema`, to the run's, `Draft.Check` in `front/confirm` and `FromText`: each case is `{name, schema, text, json | error, page?}`, and `kit.test.ts` and `TestAnInputsTextIsReadByTheSharedSchemaCases` run them all.
  - `json` is the JSON the page writes of the value, which the run reads as the same value.
  - `error` is the run's message, where the page's check fails too.
  - A case with `page: "unchecked"` has a pattern only Go reads, such as `\A`, `(?P<n>…)` or `[[:alpha:]]`: the page cannot compile it and passes over it, as it never refuses on a schema rule.
- `TestPageScriptsTypeCheck` checks `load.ts`, `dom.ts` and all `**/*.test.ts` and `**/*.component.ts` files with `tsc -p ../ts/tsconfig.test.json --noEmit --typeRoots "$LOOPRAIL_NODE_TYPES"` against `@types/node` pinned in `nix/dev/page-tests/package-lock.json` and the pages' emitted declarations, and `TestPageScriptsLint` lints them with Biome.

## Component tests

Run `looprail-dev test affected` in the dev shell. For a narrow run, use `looprail-dev test unit -n 1 -r 'Test(Live|Simple|Line|Row)Components$|TestLineModels$' ./internal/front/render ./internal/front/web/simple ./internal/front/linemap`. For the pages `status --web` serves, use `looprail-dev test unit -n 1 -r '^TestStatusWeb(PageDraws\w*|ShowsWhatRunWebShows|ShowsAFailureAsRunWebDoes)$' ./internal/cli`. The web check runs the same tests with the browser tests.

The shell builds jsdom and its helpers from `nix/dev/page-tests/package-lock.json`, passing that module path only to the Node child. Re-enter the shell after a dependency change; no test installs packages. CI fails if Node or the pinned modules are missing.

- Each Go test hands generated fixtures to `node --test`, one Node process per suite or batch, which runs with no worker threads.
- `browsertest.Split` deals a suite's inputs, largest first, into at most `browsertest.Lanes()` batches: `GOMAXPROCS`, bounded by `-test.parallel` and `MaxLanes`, 8. `browsertest.Components` waits for a slot of the test binary's lanes, so no more Node processes run at once than there are lanes.
- Put a strict `*.component.ts`, on `dom.ts`, in an Expert area, in `simple/`, in `linemap/` for walks, in `linemap/line/` for the line and page models, which run with no page or window, in `linemap/shell/` for the shell or in `linemap/rows/` for visual rows. Node runs it by stripping its types. The suite of the pages `status --web` serves is `internal/cli/testdata/status.component.ts`, which runs each check script of `internal/cli` on the page and records `status --web` served.
- `dom.ts` opens a fresh window per case. It parses only the markup `prepare` leaves, and `runPrepared` runs the cut scripts in document order, including the Expert fixture's fake stream and content server. Use `tick` to advance the window clock and `ship` to hold a reply until the test answers it.
- The component window sets `data-component` on the document element, which shared scenarios use to separate assertions. A component checks key selection, DOM node replacement and posted payloads. Keep real focus, layout, CSS, scrolling, native dialogs and history in Chromium.
- [The line map inventory](../linemap/VISUALS.md) names the walks, widths and visual row owners, and [its models](linemap/line/README.md) who owns each row and which faults each test rejects. A new file enters the models automatically, and `TestRowPageSelection` holds the pages jsdom draws to its features.
- The Expert page's scenarios are strict TypeScript checks that their tests run in jsdom, and in Chromium only for what needs a layout: [their README](../render/testdata/checks/README.md) says how they run and which test runs each.

### Replaying a reduction

Set `LOOPRAIL_BROWSER_REPLAY` to a comma-separated list for one uncached run. Each name adds its Chromium assertions while the component proof and the other groups keep running. For example, from the dev shell run

```sh
LOOPRAIL_BROWSER_REPLAY=trail looprail-dev test unit -n 1 -r '^TestLive(Trail|Components)$' ./internal/front/render
```

- The Expert groups are `trail`, `keys`, `flat` and `link`. Each selects its own live script. Trail expands earlier rows and Keys walks episodes independently. Core, Records and State history have no group: they run in jsdom alone. In jsdom each group boots once, and its replay at both widths, as [the scenarios' README](../render/testdata/checks/README.md) says.
- Simple has `updates` and `chips`. Run `TestSimpleComponents` to include the old browser probes, `web/simple/testdata/replay-update.ts` and `replay-header.ts`, on their original Go fixtures.
- The line map has no group. `TestLineModels` needs no browser and holds every row a renderer writes on every input. Every row check of `rows.ts` runs in jsdom on the seven pages of `componentRowPages`, and only what the rows of its set `measured` measure runs in Chromium, on four pages. `TestWalkSelection` holds the files the walks load, in jsdom and in Chromium.

To keep a group in Chromium, enable its name in `browsertest.Replay` independently of the environment. No runner or inventory change is needed.

### Which test covers a change

Each pair ran the original Chromium check and its replacement on the same generated fixture and temporary faulty script, after both passed before injection. **Both failed** means each rejected the named fault.

The initial comparisons used the scripts at `3562b31f` with the component proofs before removal. **Review** marks comparisons repeated or added on `4aa9cf4f` with these changes.

#### Line map

The two walks in `linemap/map_test.go` and the component suite share the control assertions in `testdata/checks/keys.ts`, on the files of the table of walks. `TestLineModels` holds the rest on every input, with no page. The review compared the original Chromium walk at 390 px with both component widths. The visual rows below live in `linemap/testdata/checks/rows.ts`, which runs every row in jsdom on `componentRowPages` and only the measures of its set `measured` in Chromium.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `keys.ts`, arrows, Home and End | `TestLineComponents`, focus and endpoints | Selected walks exercise real focus | Review, `lines.toml`, clamp to index 1. Both failed on Home. |
| `keys.ts`, stop selection and redraw | `TestLineComponents`, pressed stop and focus | The walks' files pick a stop, and `TestLineModels` holds the pick's move on every input. Selected walks check focus and opacity. | Review, `lines.toml`, disable focus restoration. Both failed on the picked stop. |
| `keys.ts`, previous and next, disabled endpoints and focus transfer | `TestLineComponents`, strip | Selected walks check movement and focus on Clear | Review, `lines.toml`, previous targets itself or next stays enabled on outputs. Both failed on each fault. |
| `keys.ts`, strip and card Clear | `TestLineComponents`, both buttons | Selected walks return focus to the stop | Review, `lines.toml`, remove each button's clear attribute separately. Both failed on each button. |
| `keys.ts`, taps inside and outside the card | `TestLineComponents`, spotlight | Selected walks check the pick and focus | Review, `lines.toml`, ignore background taps or clear on card taps. Both failed on each fault. |
| `keys.ts`, plain and Ctrl-click on a step link | `TestLineComponents`, activation and default action | Selected walks check browser handling and focus | Review, `lines.toml`, disable link dispatch or intercept Ctrl-click. Both failed on each fault. |
| `keys.ts`, dive and Back | `TestLineComponents`, nested paths | The walks' files dive, fit and return, and `TestLineModels` holds every dive and Back. Selected walks check focus and scroll. | Review, `nested/root.toml`, ignore Back. Both failed to restore focus to one. |
| `any.ts`, viewport, order and Tab. `keys.ts`, motion | Chromium retained | Both sizes, including nested and return paths | Chromium failed on a 4000 px page and on a running animation. In review it rejected an inert child and hidden stops. |
| `rows.ts`, B3 glance | `TestRowComponents`, B3 | Strip controls and fit | `lines.toml`, change polite to off. Both failed. |
| `rows.ts`, L6 fork, L7 join and L10 fan | `TestRowComponents`, same ids | Track geometry and fit | `lines.toml`, remove fork dots, join dots or thin tracks. Both failed for each id. |
| `rows.ts`, G2 kinds, G3 tracks, G4 marks and G5 state | `TestRowComponents`, same ids | Folded legend | `nested/root.toml`, remove the kind icon and corrupt the slot, fork and output labels. Both failed for all four ids. |
| `rows.ts`, T3 child heading | `TestRowComponents`, T3 | Dive, visible heading and fit | `nested/root.toml`, replace runs with stops. Both failed. |
| `rows.ts`, SP4 description and U2 temp folders | `TestRowComponents`, SP4 and U2 | State and Setup navigation and scrolling | `layers.toml`, wrong description and variable annotation. Both failed for each id. |
| `rows.ts`, V1 step source | `TestRowComponents`, V1 spans and masks | Each Source button must open visible content | `lines.toml`, advance line numbers by one. Both failed. In review Chromium also failed when Source ignored the click. |

The new layer matrix separately caught hiding state marks only when State and Facts were on together, on `layers.toml` at both widths.

#### Simple

The browser cases are in `web/simple/page_test.go`. The replacements are in `simple/page.component.ts`, which boots each of its four pages once, and in `simple/model.test.ts`, which holds the page's decisions with no page. A row whose Chromium test is gone retains no assertion. [simple-decisions.md](../../../../docs/contributing/web-baseline/simple-decisions.md#which-tests-catch-which-faults) says which of these, and of the base's suite, reject which fault.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `TestAnUpdateSwapsThePartsIn`, now and title | Identical update, then a partial update of now alone and the title, on the same page; `viewURL` and `replacement` in `simple/model.test.ts`; `TestTheViewStreamDrawsThePinnedStop` in `front/web` | None, removed | Review, running demo, write wrong instead of the update title. Both failed. |
| `TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing`, identical first update | Identical update, mutations and node identity | Served update | `wave_tickets` at q1, bypass the first fragment comparison. Both failed on unwanted replacements. |
| Same case, changed update replaces only now | Identical update, second message | Served update | Review, `wave_tickets` at q1, discard the changed now part. Both failed on zero replacements. |
| `TestTheHeaderChipsCopyTheirPaths`, path, announcement and expiry | Copy and defer, fake clock; the path, the flash and its end in `common/live-chips.test.ts`, with the time given | None, removed | `single_ticket` at line 400, copy wrong or leave copied after expiry. Both failed on each fault. |
| `TestTheHeaderKeepsItsChipsAsItIsDrawnAnew`, hover through redraw | Copy and defer, tip and identity | Served focus and blur | Review, `single_ticket` at line 400, omit chip resynchronisation. Both lost the tip. |
| Same case, defer redraw until feedback ends | Copy and defer, Second and Third titles | Served copy feedback | `single_ticket` at line 400, bypass the flashing guard. Both failed on premature replacement. |
| `TestTheEstimateExplainsItselfOnlyInItsTip`, open, hush and forget through redraws | Estimate, aria-expanded and data-hush, on the chips' page after the chips; every action's outcome in `tipStep` of `simple/model.test.ts` | None, removed; that the focus shows the tip is `page.css` alone | `single_ticket` at line 400. `simple-hush-redraw` of `faults.json`: the base's suite, the merged suite and `model.test.ts` failed. |
| `TestReleaseOnThePageAsksAndPostsTheSignal`, Release… and its post | Release… on the Steps panel | None, removed | Wait on until.signal, pinned. Not compared against a faulty script; a forced failure showed the case runs to its end. |
| `TestTheExpertModalsAnswerTheRunOnThePage`, Stop, request, failure, grid, step question, sign-in and Outputs | Expert controls and requests | `web/simple/testdata/modals.ts`, below | `build` failed and asking, pinned. Not compared against a faulty script; a forced failure showed the case runs to its end. |

#### Expert

The original cases are in `render/testdata/`. `TestLiveComponents` runs one Node process per `ts/expert/<area>/` folder, as parallel sub-tests. It runs `rows.toml` for Trail, Keys, Flat, Link and the notes, the first four once each, at the width the scenarios' README names, `waits.toml` for the wait steps, and `state.toml` with `checks/live-state-run.ts` for the shell of the modals.
It runs the page `run --web` serves of `ship.toml` for its status bar and the Ask Operator control, and `ship.toml` for the other cases. Its fixture `undesigned` serves `ship.toml` with the design held back as `window.heldDesign`, for the offer to update the files. Core, Records and State history are now scenarios of `render/testdata/checks/` that their own tests run in jsdom alone, as above, so their Chromium assertions are gone.

| Original test and assertion (file and case) | Replacement test | Retained Chromium assertion | Parity evidence (fixture and negative control) |
| --- | --- | --- | --- |
| `live-core.js`, replace one execution at a shared path | `TestLiveCore`, `checks/live-core.ts` in jsdom | None, removed | Keep running status at docs/stale. Both failed. |
| `live-records.js`, joins and input paths | `TestLiveRecords`, `checks/live-records.ts` in jsdom | None, removed | Review, join paths with !. Both failed on canary. |
| `live-records.js`, newest three, parent rollup and retry summary | The same | None, removed | Review, keep two rows or break the summary separator. Both failed on each fault. |
| `live-records.js`, search filter, count, pages, cursor and error | The same | None, removed | Drop the before cursor. Both failed on page one. |
| `live-records.js`, fetched rows, late count and retention | The same | None, removed | Allow stale replacement. Both failed when the older row displaced canary. |
| `live-state-history.js`, tied changes | `TestLiveStateViewTruncatedHistory`, `checks/live-state-history.ts` in jsdom | None, removed | Drop the second change at one tick. Both saw ten instead of eleven. |
| `live-state-history.js`, eviction after 50,000 records | The same | None, removed | Review, double the page limit. Both failed on missing truncation. |
| `checks/live-trail.ts`, quiet items, grouping and bound after expansion | Trail, fold and expand, at 390; the bounds, selection and follow-live in `trail/live-trail-walk.test.ts` | Sticky headers, the index scrolling within itself, jumps and select scrolling into sight, follow-live by scrolling, the node shown on the Line, and the native value viewer | Reverse groups or raise the budget to 600. Both failed. Review phone expansion exposed 500 browser and 498 component rows. A wrong count of the jump bar after the 300 items failed the component at both widths. |
| `checks/live-keys.ts`, bracket movement | Keys, next and previous episode, at 390; the motions, chords and the search's walk in `trail/live-trail-walk.test.ts` | The line of keys, selections in sight, gg and G scrolling, the focus, and the Line's and a step's details' own keys | Review, reverse the ] direction. Both failed on the first episode move. Both also caught G going to row zero. |
| `checks/live-flat.ts`, rows, cells, selection, step events, pill and bound | Flat, at 1440; the panel width that shows every column in `trail/live-trail-walk.test.ts` | The columns each width shows, dragging the panel, the node shown on the Line, the native value viewer, a phone's two-line rows, follow-live by scrolling and the view kept over a reload | A wrong newest row failed the replay; wrong wide heads failed Chromium. |
| `checks/live-link.ts`, note lines, scopes, peek bar and lights | Link, at 390 then what a desktop checks, with every watched node in view; the lights, marks and pin in `trail/live-link-model.test.ts` | The selected row scrolled into sight, at 1440 alone | `render/testdata/faults.json`'s `link` faults: both failed on each. |
| `live-requests.js`, every request, the failure bar and modal, handoffs and `looprail-answer` | `requests/requests.component.ts`; rows, payloads, drafts, refusals, stale replies, duplicate presses and the next request in `live-requests-model.test.ts`, and the failure modal's in `live-failure-model.test.ts` | `testdata/checks/requests.ts`: inert page, focus back on Esc, feet in view, slim failure row, output at its end, Tab trap, contrast in both themes | No faulty script compared; a forced failure showed each case runs to its end. |
| `live-ask.js` and `live-ask-human.js`, every kind, grids, the JSON editor, files, proposals and refusals | `requests/ask.component.ts`; options, defaults, answers, what was entered and proposals in `live-ask-model.test.ts`, cells and edits in `live-grid-model.test.ts` | `testdata/checks/ask.ts`: the value viewer, a native `:modal` over the request modal, which Esc closes alone | No faulty script compared; a forced failure showed each case runs to its end. |
| `live-confirm.js`, the review, its sections, edits, refusals, command line, inputs and handoffs | `confirm/confirm.component.ts`; fields, problems, command line, posts and the edits kept in `live-confirm-model.test.ts` | `testdata/checks/confirm.ts`: inert page, the foot in view with every section open, the body that scrolls on a phone, focus back on Esc | No faulty script compared; a forced failure showed each case runs to its end. |
| `live-wait.js`, the waits, their facts, and Release… and Fail… | `requests/wait.component.ts`, on `waits.toml` | None, removed | No faulty script compared; a forced failure showed the case runs to its end. |
| `live-migrate.js`, `live-migrate-end.js` and `live-migrate-reload.js`, the offer, its diffs, card, answers and the end of a run at it | `confirm/migrate.component.ts` on `undesigned`; words, diffs and the note of the end in `live-migrate-model.test.ts` | None, removed. `TestTheOfferToUpdateFollowsTheTheme` holds the dialog to the theme's card in the live CSS. | No faulty script compared; a forced failure showed each case runs to its end. |

Requests and Ask run their checks at 390×844 and 1440×1000, and Confirm at 390×844 and 1400×1000. The checks are strict TypeScript in `render/testdata/checks/`, which `internal/browsertest` compiles with `testkit/` to run after `live-prelude.ts`. `TestTheLiveChecksTypeCheck` compiles them where no browser runs, and jsdom has no modal dialog, so `migrate.component.ts` gives `<dialog>` a `showModal` and a `close` that set `open`.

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

The 47-input inventory at `3562b31f` required 188 walk loads. The selection uses 94 normal loads, including 12 full walks, and eight reduced-motion loads. The walks in Chromium now load the four files of the table of walks in `linemap/VISUALS.md`, eight normal loads and four under reduced motion, and the rows load four pages, eight loads, where every input and page ran before. jsdom walks the four files and draws the rows on seven pages. Run `TestWalkSelection` and the two [walks](../linemap/VISUALS.md#representative-keyboard-walks) with `-v` to get the counts for the current tree.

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

After the last nested navigation changes, the 24 multi-file inputs and the visual rows passed another 30 runs each with the same order scheme. The served update and header focus tests each passed 15 Chromium runs with Go shuffle seed 33 and 15 with seed 44. A warm `TestSimpleComponents` cache hit became a fresh run after touching the harness, now `dom.ts`, or the loader, now `load.ts`.

The local web samples ran on a 32-CPU host with uncontrolled cache and load. Each passed on the first attempt with no retries or timeouts. The review run used the shell's Node and the Nix output for the pinned modules, with `LOOPRAIL_PAGE_MODULES` set explicitly because the shell predated the lock file.

| Local sample | Web | Render | Line map excluding walks | Keyboard | Reduced motion | Walks combined | Simple | CPU time | Peak child RSS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Original | 177.63 s | 62.028 s | 32.889 s | 15.025 s | 13.040 s | 28.065 s | 7.283 s | 698.73 s | Unrecorded |
| Before review | 81.20 s | 21.647 s | 20.067 s | 9.258 s | 1.417 s | 10.675 s | 7.670 s | 491.58 s | 1,308,976 KiB |
| Review | 95.02 s | 21.472 s | 34.141 s | 9.144 s | 1.474 s | 10.618 s | 7.410 s | 640.06 s | 1,234,924 KiB |

The review run kept 102 browser walk loads, with the added time over the earlier migration sample concentrated in the line map outside the browser walks. The component suite exercises the spotlight at both widths and renders 16 layer combinations, batching inputs into four Go subtests that reuse layer coverage for identical file definitions within each batch. CPU time rose from the earlier migration sample and remained below the original local sample.

Performance graduation is deferred until ten alternating pairs of the original and integrated revisions run on the same slow-runner class. Keep the site matrix, five-minute Go timeout and single check retry unchanged. Use each revision's dev shell with matching load and cache conditions.

For each `looprail-dev check web`, save any `.tmp/checks/web.flaky` or `web.failure` before the next run. Record first failures, retries, timeouts, package and total times, both walks and their sum, navigations, CPU time and peak memory. Report incomplete attempts separately.

Compare completed medians against the 25% web and 35% combined walk targets. Check render against 240 seconds and investigate any increase in first-attempt failures or resource use. Local timings alone cannot establish these results; [the web baseline](../../../../docs/contributing/web-baseline/README.md) says what it measured on two CPUs and what CI still lacks.

## The root

The pages define one global of their own, `looprail`, and every script reads another's namespace from it: `looprail.kit`, `looprail.live`, `looprail.modal`.

- It is one because a script, not a module, can share only through the global scope, and one root keeps the page's names out of `window`, where a name of the browser's or of a test's could clash with them.
- It is a namespace, so `tsc` types each read: a script that calls what another does not export fails the build, which a `window` global typed by hand would not catch.
- A page carries some scripts only some of the time: `live*.js` only on the live page, which the Simple page and the MCP app carry only in part. A script that must know which page it is on checks the root at run time, as `kit.ts` checks `looprail.live`.
- The browser tests read the root too. The Expert page's checks are strict TypeScript in `render/testdata/`, which its `tsconfig.json` compiles with `testkit/` against the declarations `tsc` emits from this tree into `render/assets/gen/` (`TestTheLiveChecksTypeCheck`), and Biome lints them as it lints every other `.ts` under `front/`. `TestPageScriptsTypeCheckCatchesAnUnknownCall` holds that a strict check fails on a call the root does not have. `TestPagesDefineNoGlobalButTheRoot` fails a page whose scripts define a `window` global of their own.
- A live check runs after `render/testdata/checks/live-prelude.ts`, the fake server: it fakes `EventSource` and `fetch`, reads the test's fixture from `<meta name="looprail-test-live">` and types each fixture it puts on `window`, and `live-search.ts` answers the content route's search as the server does. Each puts the helpers the checks after it call on `globalThis`, as `checks/prelude.d.ts` declares them. The Simple page's, `cli`'s and `parity`'s checks run after it too.
