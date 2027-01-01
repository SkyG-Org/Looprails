# The website

This page covers the website: what it publishes and from which source, the layout of `site/` and of its generator, how to build and preview it, the layout and look its pages share, the version label, the pages' telemetry, the link check, its deploy and its checks. It ends with the landing page's ride and how it keeps render's look.

## What is published

One Go program, `looprail/sitegen`, builds the four pages of the site and its `sitemap.xml` from `site/` and the code. `nix build .#looprail-site` ([`nix/packages/looprail-site.nix`](../../nix/packages/looprail-site.nix)) runs it and adds the four files it serves beside them.

| Path | Is | Built from |
| ---- | -- | ---------- |
| `index.html` | Home, the landing page | `site/templates/landing/body.html`, with `site/static/landing/` and `site/ts/landing/` |
| `docs/index.html` | Docs: Quick start, Install and the cookbook of recipes | `site/templates/docs/body.html`, with `site/static/docs/`, `site/ts/docs/`, `site/mds/quickstart.md` and `site/mds/install.md` |
| `cheatsheet/index.html` | The cheat sheet | `site/templates/cheatsheet/body.html`, with `site/static/cheatsheet/` and `site/ts/cheatsheet/` |
| `guide/index.html` | Spec: the guides, the file format, its proposals and the reference | The code and `site/mds/`, through `sitegen/guide` ([The spec page](#the-spec-page)) |
| `sitemap.xml` | The sitemap for search engines: one `<loc>` per page, its address on `https://looprails.io/` | `pages` in `sitegen/build/build.go`, so a page added or removed there is added to it or removed from it |
| `install.sh` | The install script | `nix/packages/install.sh`, copied as it is |
| `og.png` | The picture of every page's link preview, 1200 × 630 px, its `og:image` and X's `twitter:image` | `assets/og.png`, copied as it is |
| `looprail-<major>.schema.json` | The file format's JSON Schema | `looprail/looprail.schema.json`, named after the last part of its `$id` |

- The site's address is `https://looprails.io`, the address of the schema's `$id` in `looprail/internal/docgen/specdoc/spec.go`, so an editor can fetch the schema. Moving the site changes that `$id`, and the text of Home's install command a test holds to it.
- Pages serves the same files, so the schema is also at `https://skyg-org.github.io/Looprails/looprail-<major>.schema.json`. `SchemaURL` in `looprail/internal/install/tombi.go`, which `looprail install` writes into a project's `tombi.toml`, is the schema's `$id` on `https://looprails.io`, and `release_test.go` holds the two equal.
- The downloads are not on the site. They are the files of the latest GitHub release, at `https://github.com/SkyG-Org/Looprails/releases/latest/download/`, which is `base` in `install.sh`. Each binary is there compressed with gzip, as `looprail-<os>-<arch>.gz`, and `SHA256SUMS` holds the checksums of those `.gz` files. Home and Docs link each `.gz`, `SHA256SUMS` and [the releases page](https://github.com/SkyG-Org/Looprails/releases).
- `install.sh` downloads its platform's `.gz` and `SHA256SUMS`, checks the `.gz` against its checksum, and only then decompresses it into `~/.local/bin/looprail`. A missing download reports `download_failed` and a wrong checksum `checksum_failed`, and both install nothing.
- Home's install command names the host the page was served from, and the site's address when the page is opened from disk.
- Each page's head carries its title, its description and the Open Graph tags of a link preview, from `pages` in `sitegen/build/build.go`. The preview's address and picture name the site's address, `build.Address`, since a preview needs a full one.
- Each page's head names its address on `https://looprails.io/` as its canonical one, `<link rel="canonical">`, with a folder's trailing slash. So search engines count `index.html` addresses and the Pages copy as that page, while the links between pages stay relative.
- Home's head also describes the project as `SoftwareApplication` structured data, a `<script type="application/ld+json">` in `layout.html`, whose `sameAs` is the repository, `build.Repo`.

## The layout

| Path | Holds |
| ---- | ----- |
| `site/templates/layout.html` | The head, with the canonical address, the link previews' tags, Home's structured data and render's theme-head script, which applies the saved look, the header and the footer of every page |
| `site/templates/<page>/body.html` | A page's body, where `<page>` is `landing`, `docs`, `cheatsheet` or `guide` |
| `site/static/site.css` | The site's own look on every page, after render's: the rails, the code's colours, the header and the footer |
| `site/static/<page>/` | A page's own CSS |
| `site/ts/` | The pages' strict TypeScript, each script a namespace under `looprail.site`: `release.ts`, `telemetry.ts` and `snippets.ts` on every page, and `site/ts/<page>/` on that page alone |
| `looprail/sitegen/build/assets/gen/` | What `go generate` compiles of `site/ts/`. Git ignores it |
| `site/mds/` | The hand-written guides, in Markdown. [Updating the docs](updating-docs.md#1-find-the-file-to-edit) says which page shows each |
| `site/out/` | The built site. Git ignores it |
| `looprail/sitegen/main.go` | The command: its flags, and the files it declares served beside the pages |
| `looprail/sitegen/build` | Builds the pages from the site folder: the layout, the bodies, the static files, the compiled scripts and the template functions. Its package doc says how to add to a page |
| `looprail/sitegen/guide` | Builds the spec page's body from the code and the checkout |
| `looprail/sitegen/guide/pages/` | The templates of the reference: the command line, a command, the MCP server, the stdio protocol and telemetry |
| `looprail/sitegen/highlight` | Colours code blocks into `tk-*` spans at build time |
| `looprail/sitegen/linkcheck` | Checks the built pages' links ([The link check](#the-link-check)) |
| `looprail/sitegen/sitetest` | The tests of the built site ([How it is checked](#how-it-is-checked)) |

The build reads, beside `site/`, the examples of `docs/examples/` and the diagrams of `assets/diagrams/`, so the Nix package gets the whole of `site/`, `docs/` and `assets/`.

The bodies of Home, Docs and the cheat sheet are hand-written in `site/templates/`, `site/static/` and `site/ts/`, and edited in place. Run `go generate ./...` in `looprail/` (or `looprail-dev gen site`, which runs it) after a change to a `.ts` file. The cookbook's first text came from the page at <https://gist.github.com/hermenix/77b448c0aabe25f7ad0bb78135e11ca1>, revision `7cd13e88`.

## Building and previewing it

| Run | Does |
| --- | ---- |
| `looprail-dev gen site` | A dev build into `site/out/`, its label `dev` |
| `looprail-dev gen site --version <YYYY.M.D>` | A release build, its label that version |
| `looprail-dev gen site --watch` | Builds, then builds again each time a file under `site_sources` of [`nix/dev/go-packages.toml`](../../nix/dev/go-packages.toml) changes, until Ctrl-C |
| `nix build .#looprail-site` | What a deploy publishes, at the commit's day ([Where the version is set](#where-the-version-is-set)) |

- Open `site/out/index.html`, or any page under `site/out/`, in a browser, and reload it after a build. Links between pages are relative, so the site works from disk, under `/` and under a sub-path such as `/Looprails/`.
- The generator itself is `go run ./sitegen` from `looprail/`, with `--version`, `--site`, `../site` by default, and `--out`, `<site>/out` by default.
- A failed build writes nothing and names each problem with its page. Under `--watch`, fix the source and the next save builds again.

## The shared layout and look

- Every page is `templates/layout.html` around its body. Both are `html/template`s given a `Data` of `sitegen/build`: the page, its title, the version, the nav and `Root`, the path back to the site's root, so a body links Docs as `{{.Root}}docs/`.
- The header holds the wordmark, the version label under it, the nav (Home, Docs, Cheatsheet, Spec) with the current page marked, the Theme button and a GitHub link after it. The footer repeats the nav.
- At 640px wide or less the header takes two rows: the wordmark with the Theme button and the GitHub link, then the nav across the whole width.
- Each page is self-contained. Its style is render's `render.Tokens()` and `render.BaseStyle()`, then `site.css`, then each `.css` of `static/<page>/` in name order. Its scripts, at the end of its body, are render's own compiled `common/escape.js`, `common/markup.js`, `common/dom.js`, `common/kit.js` and `common/theme.js` (`render.SharedScript`), then the compiled `site/ts/*.ts`, then `site/ts/<page>/*.ts`, each in name order. A `.js` under `static/` fails the build.
- `{{markdown "name.md"}}` renders `site/mds/name.md` with `lrinfo`'s renderer, keeping its relative links, such as `../guide/#steps`. `{{example "tidy/tidy.toml"}}` shows that file of `docs/examples/` as a code block.
- The build highlights every code block whose content is text into `tk-*` spans, which `site.css` colours, so no page needs a tokeniser script. A block that already holds markup is left as it is.
- The Theme button opens the run pages' Theme dialog, render's `common/theme.ts`, with three choices: Mode, Style and Colour vision. A change shows at once and is saved at once in `localStorage`, under the keys render's pages use: `looprail-theme`, `looprail-theme-style` and `looprail-color-vision`. render's theme-head script (`render.ThemeHead`), in the head, applies them before the page paints.

## The version label

The header shows the built version under the wordmark: `dev` on a dev build, and on a release build the `YYYY.M.D`. It links the latest release's GitHub page, `build.Repo` with `/releases/latest`, never a tag's: `nix build .#looprail-site` labels a commit with its day, which has no release of its own unless one was cut that day.

- It is the one request a page makes to another site. `site/ts/release.ts` asks GitHub's API for the latest release, `build.Latest`, once a visit, and swaps its tag and page into the label. The only other request a page makes is its [telemetry](#the-pages-telemetry), to its own origin.
- It keeps the answer in `sessionStorage` under `looprail-release`, so the other pages of the visit ask nothing.
- When GitHub does not answer, or refuses, as with a 403, the label keeps the built version, and nothing is logged.

## The pages' telemetry

`site/ts/telemetry.ts` posts a page view, and on Home a few clicks, to `/t/site` on the page's own origin, one JSON object per event in the form of Umami's `/api/send`. The [Telemetry](https://looprails.io/guide/#telemetry) page lists what it sends and when it sends nothing.

- It sends only from `looprails.io`, `telemetry.SiteHostname`, and never under Do Not Track, Global Privacy Control or `navigator.webdriver`. So Pages, a preview, a page opened from disk and the tests send nothing.
- Its website ID is the pages' own, `telemetry.SiteWebsite`, not the binaries'. The events it may send, and each value of their data, are the `events` of the script, which `testdata/node/telemetry.test.ts` holds to `telemetry.SiteEvents`, from which the Telemetry page lists them.
- It keeps no cookie and no storage key, sends no ID, never throws or logs, and never waits for an answer, so a collector that is down changes nothing on the page. Until the collector routes `/t/site`, the post gets a 404 and is dropped.
- `install.sh` reports `install_script` to the binaries' collector, as the Telemetry page says. Its endpoint, key and website ID are the constants of `internal/telemetry`, which `install_test.go` holds it to.

## Where the version is set

- `flake.nix` passes `version = versions.day` to `looprail-site.nix`. That is the one place it is set.
- `versions.day`, in `nix/packages/version.nix`, is the bare `YYYY.M.D` of the commit's UTC date.
- The package runs `sitegen --version "${version}"`, and the build holds no marker to replace. So two builds of one commit give the same output, and another version changes only the label and its link.

## The link check

`sitegen/linkcheck` checks the four pages before the build writes any, and the build writes nothing when it fails:

- Every link between pages and every anchor lands on a page or an id of the site. A link to a served file, `install.sh` or the schema, lands too: `served()` in `sitegen/main.go` declares them.
- No page loads anything from another site but `build.Latest`. A `<link rel="canonical">` loads nothing, so it is checked as a link a person follows, and a `<script>` of JSON, such as Home's structured data, is data no browser runs, so the URLs it holds go unchecked.
- Home's `guide/#<anchor>` links are left out, and `TestTheSpecPageHoldsItsSections` in `sitetest/guide_test.go` holds each to an anchor of the spec page instead.

## The spec page

`guide.Body` of `sitegen/guide` builds the spec page's body on every build, and `templates/guide/body.html` places it. It reads the checkout the site folder is in:

- the file format, its load rules, its kinds, the proposals of `looprail/lrp/proposals/`, the migration guides of `looprail/lrp/migrations/` and the changelog, from `specdoc.All`, the same pages `looprail spec` serves;
- the command line, from `cli.HelpDocument`, the MCP server, from `mcpserver.Catalog`, the stdio protocol, from `events.Protocol`, and telemetry, from `internal/telemetry`, each through its template in `sitegen/guide/pages/`;
- the guides of `site/mds/` that `splitGuides` and `wholeGuides` in `guide.go` name, with the diagrams of `assets/diagrams/` they draw, and each `<div data-file="path"></div>` line filled with that file of `docs/examples/`.

A link between them becomes the anchor of its target on the page. A guide may also link a page of the site by the path the spec page reaches it at, as `../docs/` for a recipe: the link stays as written, and the link check holds its anchor against that page. The build fails on:

- a link to a Markdown file the page does not hold, an in-page link with no anchor, or a relative link of a guide to a file that is not there;
- a section of a guide in no group of the contents;
- a page of `site/mds/` the page neither shows nor leaves to Docs, as `onDocs` does `quickstart.md` and `install.md`;
- a looprail of `docs/examples/` that does not load;
- a command's section that does not match its node's flags and exit codes.

The proposals, migrations and changelog keep pi as history, and the page shows it as goose: `git grep -n -w -E 'pi|pi-acp' -- site/` must find nothing.

## Deploying it

`.github/workflows/pages.yml` deploys the site to GitHub Pages:

- It runs when a release tagged `looprail-*` is published, which the release looprail does ([Releasing](development.md#releasing)). To deploy a release again, run it by hand with the tag, `looprail-<YYYY.M.D>`. It refuses any other tag.
- It checks the tag out and builds `.#looprail-site` on the self-hosted NixOS runners. It fails when the output holds a symlink or lacks a page, `sitemap.xml`, `install.sh`, `og.png` or the schema.
- The deploy job alone may write to Pages, in the `github-pages` environment, which must allow the tag pattern `looprail-*`. One deploy runs at a time, and one in progress is never cancelled.
- The release looprail publishes with a person's `gh`, so the release event starts the workflow. A release a `GITHUB_TOKEN` published would start none.

Pages serves the site at `https://skyg-org.github.io/Looprails/`, with no custom domain. `https://looprails.io` is not Pages: Caddy, on the collector's machine, serves the `looprail-site` package of its `looprail` flake input, and routes the telemetry collector's two paths, `/t/v1` for the binaries and `install.sh` and `/t/site` for the pages. That configuration is outside this repository.

To build the site a release deployed:

```sh
git checkout looprail-2026.12.2
nix build .#looprail-site
```

## The landing page

One rail runs down the page, and the one-eyed robot rides it. In the hero it rides the `change` [looprail](../../site/mds/glossary.md#looprail), is rejected once at review, goes back to code along the dashed path, and ships. Below the hero it rides to each section's chip as the reader scrolls, and its eye follows the pointer.

- The reader is in the last section whose top has passed a line 42% down the window, or the top of the hero's rail when that is higher. So the hero's tour plays at the top of the page however tall the window is. At the page's foot the reader is in the last section.
- At a chip the robot waits on the rail just above it, so its body clears the section's label and title.
- The loop's right leg keeps clear of the page's edge, so the robot, which rides outside the loop, stays on screen at a phone's width.
- The rail is redrawn when the page's width or height changes, as when the operator disclosure opens or closes. A ride in progress goes on from where the robot is to its stop on the new rail. A phone's address bar showing or hiding changes neither, so it only moves the reading line.
- The robot is drawn only when it, the lit span of track or its eye changed.

| Section | Shows |
| ------- | ----- |
| Hero | The pitch, and the `change` looprail as a rail. |
| Start | Installing, an agent starting a run through [MCP](../../site/mds/glossary.md#mcp), and `looprail run --web`. |
| Watch | The [operator](../../site/mds/glossary.md#operator), in a disclosure open by default, and a mock of the run page that loops: a failed check sends the run back, with the Trail and working Pause, Resume and Kill. Its parts keep their size as their text changes, so the page keeps its height. |
| Read | The `change` looprail as the line map, top to bottom. Eleven callouts highlight the TOML they come from: the steps, its named agents, a timeout and retry, its [run state](../../site/mds/glossary.md#run-state) and its operator, in a panel below the track. The TOML is coloured by token. |
| Why | Why a looprail beats a skill, a card per feature. |
| Spec | A card per part of the spec, each a link into the guide. |

- The `change` looprail was written for the page. A test loads it, so it stays a valid file.
- With `prefers-reduced-motion`, nothing drifts, pulses or rides, and the mock holds its first steps. The robot still makes the hero's tour and goes to each chip as the reader scrolls, but in hops. It appears at the next stop, and the track it skipped stays lit until the next hop. The stops pass, run and fail as in the full ride, and it waits at each stop as long as the ride there would have taken.
- The TOML's tokens take render's kind colours: `--k-decision-model` for table headers, `--k-inputs` for keys, `--k-api` for strings, `--accent` for `{{ }}` templates, `--k-human` for numbers and `--k-mcp` for booleans. Each reads at 4.5:1 or more on `--code` in both themes. The tokens are spans inside the callouts' spans, so the text loads as it is.
- On a phone the header and the figure are not sticky, and the figure scrolls sideways in its own box.

## Render's look

Every page carries the look and the scripts of the pages `looprail render` writes, rather than copies of them, and tests hold it so:

- Every page's style starts with `render.Tokens()` and `render.BaseStyle()`, its head runs `render.ThemeHead()` before its style, and its body carries render's escape, markup, dom, kit and theme modules. Each icon it draws, and its favicon, are render's (`TestEveryPageCarriesRendersLook` in `sitetest/look_test.go`).
- `site.css` and the pages' sheets copy none of render's: no style or colour-vision block, no Theme dialog style, no rule of a state's or a kind's class, no state's or kind's token, and none of render's keyframes (`TestTheSiteCopiesNoneOfRendersLook` in `sitetest/tokens_test.go`). Where render's base sheet would change the site, `site.css` says so and sets it back, as for the margins of headings and paragraphs.
- The site compiles none of render's shared modules: `site/ts/tsconfig.json` references their project, `looprail/internal/front/ts/common`, and reads the declarations of its one build, and the pages carry render's copy (`TestTheSiteCarriesTheOneBuildOfTheSharedModules` in `sitegen/build`).
- Home's mock tags its Trail's records as the run page's Trail does.

## How it is checked

The `web` check runs the tests of `looprail/sitegen/...`, and the `nix-build` check builds `looprail-site` when what it is built from changes ([Repository checks](checks.md)). The tests in `looprail/sitegen/sitetest` build the four pages and test the built site. Its `TestMain` runs them under `sitetest.Main`, so each version is built once for the binary, in its HOME, with read-only files, and every test reads that one build. Once the tests end, `Main` checks that no build changed and removes them. `TestTwoBuildsGiveTheSameBytes` makes two builds of its own:

- Every page shares render's look, as [Render's look](#renders-look) says.
- Every page's header shows the built version's label under the wordmark, linking the latest release's page, and a GitHub link after the Theme button.
- Every page names its address on `https://looprails.io/` as canonical and gives its title and description, Home alone gives the structured data, and `sitemap.xml` lists every page's address (`site_test.go`). `TestTheSitemapFollowsThePages` in `sitegen/build` adds and removes a page of `pages` and holds `sitemap.xml` to it.
- A page asks another site for nothing but the latest release's address, which linkcheck holds to the built pages, and its own origin for nothing but its telemetry, `/t/site`. What a page may link on another site, `mayLink` limits to this repository, its `CONTRIBUTING.md`, its releases page, its latest release's page and the files of its latest release, on every page but the spec, whose guides link the agents' and tools' own docs.
- Home holds each section (hero, start, watch, read, why, spec), each with its chip.
- Home's markup is balanced, and its `change` looprail loads, its highlight tags stripped.
- Home loads nothing from another site.
- Home and the docs page link every file of the latest release and no other download. `install.sh` and the docs page's [Install](../../site/mds/install.md) download from the same address. Home's install command names the site's address, and the schema's `$id` is a plain `https` address at `/looprail-<major>.schema.json` (`release_test.go`).
- The docs page opens on Quick start, then Install, then the recipes, each with its section and a link in the list, holds no tokeniser script, cheat sheet or version marker, loads nothing from another site, and highlights its TOML and shell blocks at build time.
- The spec page holds its sections (the format, its load rules, each interface's reference and the hand-written guides), holds none of the docs page's sections, names goose and not pi, loads nothing from another site, and its TOML blocks are coloured.
- `sitetest/install_test.go` runs `install.sh` with `uname` and the release's downloads faked, against a local collector: an install, an unsupported platform, a failed download and checksum, each switch, and a collector that hangs or is not there. It also holds that a raw binary's checksum does not stand in for its `.gz`'s, and that a `.gz` that passes its checksum but does not decompress sends no event.
- Every page's TOML and shell blocks are highlighted at build time, and no script of its body holds a tokeniser (`TestEveryPagesCodeIsHighlightedAtBuildTime`). No script touches the nav, so its links and current page are the built markup's (`TestEveryPageHasTheLayout`).
- No file under `site/` or `looprail/sitegen/` is JavaScript but what `go generate` writes (`TestTheSiteHoldsNoJavaScript`). `site/ts/`, `testdata/browser/` and `testdata/node/` type-check in strict mode and pass biome's lint (`scripts_test.go`), and each `looprail.markup` call of `site/ts/` is a row of render's [`lint/README.md`](../../looprail/internal/front/lint/README.md).

What a page's scripts decide with no layout under it runs in Node, in jsdom: `TestThePagesInNode` runs each `testdata/node/*.test.ts` with `node --test` against a release build. `testdata/node/site.ts` opens a page as a visitor's browser would, its inline scripts in order and its clock fake, and stubs what the visitor's browser says and answers: `fetch`, `navigator`, the screen, the storage, `matchMedia` and the clipboard. Its `head` runs a page's `<html>` tag and its head's inline scripts alone, for what a page does before it reads its body.

`testdata/node/scripts.ts` runs the site's compiled scripts with no page at all, for what they decide from typed fixtures.

- `telemetry.test.ts` serves every page as `looprails.io` and holds the body of every post. Each page posts its view and its GitHub link, and Home what each event is sent for and nothing for what none is.
  - Each post keeps the `utm_` parameters alone and the referrer's origin, and is a keepalive JSON POST without credentials. No cookie or storage key is set, and nothing is thrown or logged, and no page requests anything off the site but GitHub's latest release. Home posts nothing under Do Not Track, Global Privacy Control or `navigator.webdriver`, on another host or from disk. The script's `events` are `telemetry.SiteEvents`.
- `release.test.ts`: the label shows the built version until GitHub answers, then the answer's; on a failure or a 403 it keeps the built version, with nothing logged, and a second page of the visit asks GitHub nothing. What `read` takes of GitHub's answer, a page off `github.com` among them, is tested on typed answers.
- `search.test.ts`: the spec page's search on typed entries, with no page: the words of a query, the scores, the order, the cap of 40 and the line under a result. What it finds, `entries`, is read from a small document drawn from a typed fixture: each card, heading and named row under its section, with its own text.
- `theme.test.ts`: the Theme dialog opens with focus on Mode, and Dark, Moss and Deuteranopia show at once and are saved in `localStorage`. Escape, Done and a click on the backdrop close it and give the focus back, and Reset forgets the choices. Every page's head, run alone, puts a saved look on `<html>` and ignores one it does not know, and Home opened whole with a saved look has it too.
- `landing.test.ts`: Home's rail and its stops, the chip tour, the callouts and what each highlights, the mock's loop with Pause, Resume and Kill, the mock holding still with reduced motion, and the install command naming its host.
- `guide.test.ts` and `cheatsheet.test.ts`: the spec page's search, contents, drawer, copy buttons, heading links and scrollable regions, and the cheat sheet's box, chips, copy and print.

`TestTheSiteTestsRejectTheirFaults`, in `sitetest/faults_test.go`, puts each fault of `sitetest/testdata/faults.json` in the pages `site.ts` reads and the scripts `scripts.ts` runs, through `LOOPRAIL_FAULT`. The Node tests the fault names must fail on the assertions it names. A fault of a template or a Go source names Go tests alone, which `nix/dev/web_faults.py` runs. [Simple decisions](web-baseline/simple-decisions.md#the-site-and-the-cli) says which tests reject which fault.

`TestThePagesInTheBrowser` in `sitetest/browser_test.go` keeps headless Chromium for what needs a layout, in three loads in the binary's shared profile: Home at 1280 px, light, Home at 375 px, dark and with reduced motion, and the spec page at 1280 px, light. A Content-Security-Policy on each served page blocks every request to another site.

- `testdata/browser/guard.ts` answers the one request left, GitHub's latest release, and fails on anything the page throws, logs or fetches off it.
- `testdata/browser/look.ts`, compiled with the shared testkit, checks the background the scheme gives, the rails behind the page and their mask, and the highlighted tokens' colours.
- It checks the version label's place, font and contrast, the header's rows and its sticky place, that the page does not scroll sideways, and that nothing animates with reduced motion.
- On Home it also checks the sticky figure, and on a phone its own scrolling box and swipe hint. It checks the TOML's contrast and colours, and where the Theme dialog opens: under the button, or on a phone a sheet across the bottom with 44 px controls.

The `site` workflow, `.github/workflows/site.yml`, runs on a pull request that touches `site/`, `looprail/sitegen/`, render's `assets/` folder, `docs/`, `assets/`, `flake.nix`, `nix/packages/**` or the workflow, on main, and by hand. It builds `.#looprail-site` and checks the pages the build writes:

- `vnu` validates all four pages. Its two filters drop a false report on `var()` inside `color-mix()`, and on the trailing slash on void elements the templates write.
- One step checks that no page loads a file from another site.
- Headless Chromium screenshots every page at 1200 and 375 px, light and dark, beside the landing page's whole-page shots at both widths. They are the `site-screenshots` artifact of the run.
