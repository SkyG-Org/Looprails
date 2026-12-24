# The pages in Blood

This page covers the port of `looprail/internal/front/render` to `blood/internal/front/render`. It says how the port writes the page with no template engine and keeps the text of looprails and runs where it lands. It lists what the port reads of packages not on this base, what it does otherwise than Go, how parity was checked, and the browser tests left to decide. [Where Blood differs from Go](blood-differences.md) links here.

## How the page is written

Go fills `page.html.tmpl` and `selector.html.tmpl` through `html/template`. Blood has no template engine, so `page.blood` and `selector.blood` write the same markup on `http.HtmlBuf`, a function per template.

| What lands | Where | How it is written |
| ---------- | ----- | ----------------- |
| The template's own markup | Anywhere | `raw`, as the template holds it |
| Text a looprail or a run wrote | An element's text | `t`, which is `HtmlBuf.text` with a NUL as U+FFFD, as `html/template` writes one |
| The same | A quoted attribute, `data-` ones too | `a`, which is `HtmlBuf.attr`: it refuses an `on*` name and a URL name that fails its scheme check |
| A link within the page | `href` | `href`, `#<id>` through `attr_url`; every id is a slug of `[-_.A-Za-z0-9]` and `~` |
| The update address of the live page | `href` | `attr_url`, which takes http, https and mailto and leaves the `href` out for any other scheme |
| The page's icon | `<link href>` | The page's own data URL, escaped as text, since `attr_url` refuses `data:` |
| A value drawn by `value` or `json` | Element text and `data-v` | Markup this package built on an `HtmlBuf`, each key and value escaped, inserted as it stands |
| The page's styles, scripts and sprite | `<style>`, `<script>`, inline SVG | The pack's files as they are: nothing a looprail wrote reaches them |
| The state data | `<script type="application/json">` | `std.json`'s text through `script_json`, which writes `<`, `>`, `&`, U+2028 and U+2029 as `\u` escapes, as Go's `json.Marshal` does |

- No markup is joined to an untrusted string by hand. A value that `html/template` takes as `template.HTML` in Go, a type line or a row's value, is a `str` built on an `HtmlBuf` here, and kept in a field whose name ends in `_html` or is `json`.
- The page renders no Markdown on the server, as Go's does not: a brief shows as text in a `<pre>`, and markdown-it draws agent text in the browser.
- `hostile_tests.blood` draws files whose every shown field holds quotes, angle brackets, `</script>`, comments, `javascript:` addresses, control characters, `__proto__` and long text, the Setup view's agents, pins, models and limits too. Each page holds the same elements and attributes, in the same order, as the page of the same files with tame text, and each hostile text reads back whole.
- The same tests hold every `id` to a slug and every id to one element, and read each address as a browser does, its tabs and line ends dropped: it links within the page, or is http, https or mailto. The state data holds no control character, `<`, `>`, `&`, U+2028 or U+2029, and decodes to the file's values. Refused update and selector addresses write no `href`.

## What it reads of other packages

The package calls what Go's calls, with no copy of its own.

- The state data comes from `looprail.front.design.of`, and the Setup view groups named agents by front/design's `same_llm`, Go's `reflect.DeepEqual` of their rows.
- A looprail step's passed inputs are spec's `Step.passed_inputs`, and an address is made absolute by `looprail.gostd.abs`. As in Go, a path `abs` cannot make absolute names no view.
- The walk's files hold no child, so `Builder.passed_inputs` lends the step its child for the call, and `Builder.child_limits` resolves the walk's own files where Go calls `File.ChildLimits`.
- The tests load a fixture with `spec.load` and `File.load_runs`, apply `--set @coder` with `parse_set` and `File.apply_sets`, and compare the Expert page's wait words with `looprail.front.model.wait_end`. `NoScripts`, the script check the loader needs, is the tests' own, as in other packages.

## Where it differs

- Go writes `"` as `&#34;` and `+` as `&#43;`, and Blood writes `&quot;` and `+`. A browser reads both the same.
- Go writes `href="#ZgotmplZ"` for an address it refuses, and Blood leaves the `href` out. Go percent-encodes an address, and Blood leaves that to the browser, which encodes the same characters. Only the update address can hold one.
- Go's `Version` is a package variable the executable sets. Blood has none, so `html`, `live`, `live_served` and `folder` take the version, and give no error, which only a broken template gives in Go.
- Go reads its assets once. `page_assets` decodes the pack on each call, and a missing compiled script reads as "" where Go panics. `shared_script` gives `None` where Go panics, and two compiled scripts of one base name keep one.
- `value` and `json` take a `Tree`, Go's `any` as `encoding/json` reads it back. `tree_of` builds one from `spec/schema`'s `Value`, and `toml_tree` from a TOML value, a date as its text, where Go's `json.Marshal` writes BurntSushi's time.
- An override's match or a config value is written as `spec/schema`'s `sprint` writes it, Go's `%v`, a date as its text.
- The state data is `std.json`'s text: the same value as Go's, its members in the struct's order and a schema's sorted, as [The design event in Blood](blood-design.md) says.
- Go walks a value, the looprails a file runs and a step's needs by recursion. Each walk here keeps a stack of its own.
- `json_secret` matches `token`, `secret`, `password` and `key` by hand, with Go's case folding: `k` matches U+212A and `s` U+017F.

## The tests

Each Go test is one Blood test of the same name. A Go test that drives the page in headless Chromium through `browsertest` keeps what needs no browser.

- A live scenario's test draws the live page, or the served one, for its fixture: the fixture and the looprails it runs load, each brief its design names reads, and the head holds the design, the briefs, the selector of the views, the prelude and each script.
- A static page's browser test draws the page and checks that it takes the script in its head.
- What each script then checks in the browser is not run. Those tests, and `browsertest` itself, wait for the decision on browser tests.

| Go tests that need a browser | Scripts of `testdata/` |
| ---------------------------- | ---------------------- |
| `TestLiveCore`, `Header`, `End`, `Control`, `Outputs`, `IO`, `Line`, `Operator`, `Gone`, `Title`, `Outline`, `Panel`, `Requests`, `Confirm`, `Migrate`, `MigrateEnd`, `MigrateReload`, `Ask`, `AskHuman`, `Detail` | `live-<name>.js` on ship.toml |
| `TestLiveOperatorWork`, `OperatorUpdate`, `FaviconFollowsTheRun` | `live-opwork.js`, `live-opupdate.js` and `live-favicon.js` on ship.toml |
| `TestLiveServedStatusBarHoldsTheControls`, `TestLiveServedAskOperatorIsTheSimplePagesControl`, `TestLiveServedInputsChipOpensEveryInput` | `live-served.js`, `live-opctl.js` and `live-inputs.js` on the served page |
| `TestLiveFlat`, `Keys`, `Link`, `Nodes`, `Notes`, `Records`, `Rows`, `Trail` | `live-<name>.js` on rows.toml |
| `TestLiveElementsAreFoundByTheirName`, `OpensTheNodeOfItsAddress`, `StateOnTheLineOfALooprailWithNone`, `Loops` | `live-elements.js`, `live-node-param.js` and `live-state-line.js` on rows.toml; `live-loops.js` on rows.toml and `live-loops-line.js` on ship.toml |
| `TestLiveDetailItems`, `LineSplits`, `LineLanes`, `Waits`, `Setup` | `live-detail.js` on fanout, `live-splits.js` on forks, `live-lanes.js` on atlas, `live-wait.js` on waits, `live-setup.js` on setup |
| `TestLiveState`, `StateIO`, `StateIOOfAnAgentStep`, `StateOnTheLine`, `StateView`, `StateViewTruncatedHistory`, `Modal` | `live-state*.js` and `live-modal.js` on state.toml, `StateView` on the served page |
| `TestLiveStateOfALooprailWithNone`, `StateIOOfALooprailWithNone`, `StateViewOfALooprailWithNone` | `live-state.js`, `live-state-io.js` and `live-state-view.js` on ship.toml, the last on the served page |
| `TestPageInTheBrowser`, `TestLineReturnPaths`, `TestLineSplits`, `TestSetupInTheBrowser`, `TestThePageDrawsTheStateAsTheLivePage` | `page.js`, `returns.js`, `splits.js`, `setup.js`, and `live-prelude.js` with `live-state-render.js` on the served, file and folder pages |

- That is 58 tests. None of the window sizes, the addresses' queries, reduced motion or a reload in a second tab is drawn in Blood.
- The tests of the TypeScript run the tools Go's run: `node --test`, `tsc` and `biome`. `nix/dev/shell.nix` gives all three, and `looprail-dev test blood` runs in it. Where Go skips such a test with no tool outside CI, Blood's fails.
- The lint's cases write under the repo's git-ignored `.tmp/`, as Go's do, since biome skips type inference under a folder named `.cache`.

## How parity was checked

On 2026-12-24 a Go program outside the checkout, with a `replace` of the looprail module, drew each case with Go's `render`. A throwaway Blood test drew the same cases from the same paths. A Python script parsed both pages with `html.parser` and compared their elements, attributes and text in order, and each state data as a JSON value.

- The 17 fixtures, the fixtures' folder and the state folder, the live and served pages, an update address and `--set @coder` gave the same pages: 24.
- So did the 18 looprails of `.agents/looprails` one by one and as a folder, and the 8 of `docs/examples` one by one and triage's as a folder: 28 pages.
- 700 generated looprail sets with hostile text in every field, values of every shape, nested looprails, state, limits, agents and models gave 587 pages Go loads. All were the same, but the error text of 5 broken folder entries, which the loader writes.
- The one difference is the refused update address, `#ZgotmplZ` in Go and no `href` in Blood.

A second check, by the reviewer after the swap above, drew 344 pages with a Go program and a Blood test of its own. They were the fixtures, the repo's looprails and examples, and 276 of 300 generated hostile sets. They were also files whose steps, inputs and outputs are named `__proto__`, `constructor`, `lrpick` and `theme-open`, alone and as a folder. All were the same but the update address, refused or percent-encoded in Go.

## How long a page takes

On 2026-12-24 a looprail of 10,000 shell steps, each needing up to three earlier ones, built its page in 0.2 seconds and wrote it in 0.1, about twice the time of 5,000. Go's takes 5 seconds. Three walks had cost time with the square of the steps, and each now keeps an index of its own: the layers' path, the rows' ids, and the steps of each limit key and of each needed step.

- `page_assets` decodes the pack in 3.5 ms. Each page, and each of `theme_head`, `json_style`, `json_script`, `header_style`, `simple_script` and `simple_style`, pays it once.
- That is too little to keep a copy for a page a person opens. A web front end that draws many pieces per request can hold one `Assets` from `page_assets` and read its fields.

## Traps

- `let x = v[i]` binds a view of `v`: changing `v` while `x` lives is refused as `live_view`. Write `v[i].clone()`.
- A `priv` struct of a test file still takes its name in the namespace: a package struct of the same name is a `duplicate_definition`.
- `std.r#test.TempDir.new_in` fails `Invalid argument` on a relative base: resolve it with `std.sys.Fs.resolve` first.
- A `fn` of another package with neither `pub` nor `priv` is callable, as spec's `Validator` steps are. Prefer that to a copy.
- `blood check` run by hand writes `blood/.blood/`. Run it with looprail-dev's variables, which `blood-env` in `nix/dev/looprail-dev/shared.nu` sets.
