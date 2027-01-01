# The Simple page, the site and the CLI pages: less repeated page setup

This page reports task 4E of [#1982](https://github.com/SkyG-Org/LoopRail/issues/1982), [#1999](https://github.com/SkyG-Org/LoopRail/issues/1999), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). It follows [the decisions of #1981](build-once.md): tsc 7 and Node stay, the artifacts are built once, and a duplicate journey goes only once each of its assertions has an owner that rejects the same fault.

It moves the Simple page's update, tip, stream and pin rules, and the path chips' feedback and its expiry, into pure decisions the page calls. It boots each Simple test page once. On the site, the head script runs without its page, the search and the release label's reading of GitHub are tested from typed fixtures, and each version is built once for the suite with read-only files. It changes no CLI test, and says why below, with a fault that backs it. Every figure says how it was measured, and how often.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), from base revision `dcb9a0ef`, while other sessions ran on the host. A first draft was reviewed, and this page reports the change as it was fixed after the review.

## What moved

Each decision takes what the page found and gives back what the page does. None of them reads the document, the clock or the address. `ts/simple/page.ts` reads the page, calls the decision and carries it out. Applying a part's HTML stays in `page.ts`, which is the adapter.

| Decision, in `ts/simple/model.ts` | What it decides | Adapter in `page.ts` |
| --- | --- | --- |
| `replacement(change)` | What a part's change does. It can `reload` a page with no place for the part, `ignore` a change it shows already, or `hold` a header while a chip flashes "copied" or the title is being written. It can `keep` a part whose first change draws it as the server drew it, or else `draw` it anew | `swap`, which reads `looprail.chips.flashing` and `canon` |
| `released(flashing, titling)` | Whether a held header is drawn now | `releaseHeld`, on a chip's settle and on a focus change |
| `tipStep(tip, action)` | The estimate's tip through `press`, `outside`, `escape`, `leave` (with `redrawing`) and `drawn` | `showTip`, `unhush` and `keepOpen` |
| `streamStep(stream, action)` | What Follow live holds: each change while it is off replaces the one held, and the latest is drawn once it is on again | `streamed`, from the view stream and the Follow live switch |
| `pinFocus(unpin, before)`, `keepsPlace(name, drawnFor, pin)` | Where the focus goes after a press on a stop or on Close, and whether a Steps panel drawn anew keeps its scroll | `pin` and `swap` |
| `titleNote(reply)` | What the title's field says of the reply route's answer, or that it closes | `saveTitle` |

`ts/common/live-chips.ts` holds the path chips of both pages, the Expert page's and the Simple page's:

| Decision, in `ts/common/live-chips.ts` | What it decides | Adapter |
| --- | --- | --- |
| `copyOf(chip)`, `tipOf(chip)` | A chip copies its absolute path, and its tip shows the relative one | `copy` and `sync` |
| `flashOf(ok, now)`, `faceOf(chip, flash, now)` | A press at `now` flashes copied, or not copied, until `now + FLASH`, 1.2 s. At any time given, `faceOf` says what the chip shows and what a screen reader hears: the flash until it ends, then the chip's name and silence | `flash` and `paint`. The timer only marks the flash's end: it paints the chip at `flash.until`, then calls what the page gave `wire`, the Simple page's `releaseHeld` |

The time is an argument of each timed decision: a chip's flash (`flashOf`, `faceOf`) and a stall row's hush (`hushed`, `isHushed`). `live-chips.test.ts` holds a flash's start, its last moment and its end with no clock. `page.component.ts` still moves its fake clock 1.2 s on the chips' page. The expiry is not what it tests there: it tests that the header drawn after the flash is a new node with the held title, as only a page shows.

## Fewer page boots

### Simple

`TestSimpleComponents` runs `ts/simple/page.component.ts` in one Node process. It used to boot 6 Simple pages in jsdom. It now boots 4:

| Before | After | Where its assertions went |
| --- | --- | --- |
| The running page follows its view stream and swaps in a partial update and its title | Merged into the identical update's page | The stream's address, the partial update of `now` alone and `document.title` are asserted on the `wave_tickets` page, after its identical update. The update now sends `now` alone, as a partial change does, and every other part keeps its nodes |
| The identical update preserves every part, a change replaces only now | The same page | Unchanged |
| Copy, announce and defer the header's replacement | The same page | Unchanged, with messages on the assertions the faults name |
| The estimate opens, hushes and forgets its tip through redraws | Runs on the header's page, after the chips (`estimate`) | Every DOM assertion but one, now on the header's `single_ticket` page and its `time` part. The old case's second click that closes the tip is held by `tipStep` in `model.test.ts` alone. The adapter also checks that the time part's estimate is a new node after the redraw |
| The Expert page's modals on the Simple page | The same | Unchanged |
| Release… on the Steps panel | The same | Unchanged |

`model.test.ts` holds each decision's outcomes with no page: identical first snapshots, partial changes, several changes in a row while Follow live is off, the end of a hush, and the reply route's errors. `live-chips.test.ts` holds the end of a flash. The two replay groups, `updates` and `chips`, are unchanged, and `LOOPRAIL_BROWSER_REPLAY=updates,chips` runs them as before.

Five runs each of `TestSimpleComponents` alone, on CPUs 2 and 3 with `GOMAXPROCS=2`, from a test binary built outside the checkout:

| Tree | Wall s, median (range) | CPU s, median (range) | Node processes | Pages booted |
| --- | --- | --- | --- | --- |
| Base suite, with this change's `page.ts` | 1.05 (1.00 to 1.08) | 1.17 (1.16 to 1.20) | 1 | 6 |
| This change | 0.84 (0.83 to 0.88) | 0.97 (0.94 to 0.98) | 1 | 4 |

The gain is small in absolute terms: the suite was already cheap.

### The site

`TestThePagesInNode` runs each `testdata/node/*.test.ts` in a Node process of its own, seven in all. Each opens pages of the built site in jsdom. The Spec page is 2.6 MB, and one boot of it costs about 2.6 to 3.2 CPU-s, about half of it parsing, as a run of jsdom on it alone showed, twice with its scripts and twice without.

`theme.test.ts` opened all four pages whole to see that each one's head script puts a saved look on `<html>`, and Home twice more for the looks it ignores. The head script runs before the body is read. So `site.ts`'s `head` now runs each page's `<html>` tag and the inline scripts of its head alone. That covers every page and costs no boot of its body. Home is still opened whole once with a saved look, and from disk once. `look_test.go`'s `TestEveryPageCarriesRendersLook` holds that every page's head runs render's theme-head script before its style.

| `theme.test.ts` | Pages booted whole | Of them the Spec page | Head-only runs | CPU s, one run on CPU 2 |
| --- | --- | --- | --- | --- |
| Before | 8 | 1 | 0 | 4.56 |
| After | 4 | 0 | 8 | 0.93 |

Two faults put in `ts/expert/theme/theme-head.ts`, the script every page's head runs, were run against the old `theme.test.ts` and the new one, each with the site rebuilt with the fault:

| Fault | Old `theme.test.ts` | New `theme.test.ts` |
| --- | --- | --- |
| A saved `deuteranopia` is dropped | ✓, on `a saved look is on <html> on every page` | ✓, on the same test |
| A look style that is not a name is kept (`Bad Style!`) | ✓, on `the head script ignores a look it does not know, and a page with no storage` | ✓, on the same test |

#### The search and the release label, from typed fixtures

`site/ts/guide/guide.ts` already exported its search's decisions: `words`, `score`, `rank` and `snippet`. `rank` now takes any entry with a title, a text and a rank, so a test needs no node. `testdata/node/scripts.ts` runs the site's compiled scripts in a Node context with no document, so no script starts. Two tests use it:

- `search.test.ts` holds the search on typed entries: the words of a query, the order of the scores, which entries a query finds, the cap of 40 results and the line under a result. `guide.test.ts` still holds the search box on the built Spec page, on its real entries: what it lists, marks, picks and goes to.
- `release.test.ts` holds `read` on typed answers of GitHub: a tag without `looprail-` and its page on github.com, or no release for a page off github.com, over http or no address, an empty or missing tag, a refusal or no object. Its booted case "GitHub answers a page off github.com" went. It opened Home and then the Docs page. An answer off github.com takes the page through the same path as GitHub's refusal, the case beside it: `read` gives null, and the page keeps an empty release and shows the built one.

Five faults put in the site's scripts were run against the old tests and the new ones, each with the site built again with the fault. The old tests are `dcb9a0ef`'s `release.test.ts` and `guide.test.ts`, which this change leaves as it was:

| Fault | Old test | New test |
| --- | --- | --- |
| `read` takes a page off github.com | ✓ `release.test.ts`, the booted case "a page off github.com", on "after the answer" | ✓ `release.test.ts`, the typed answers, on "a page off github.com gives a release" |
| `read` keeps `looprail-` in the version | ✓ `release.test.ts`, "GitHub answers" and "a spoilt kept release" | ✓ The same booted cases, which the change keeps |
| `rank` keeps 50 results, not 40 | ✗ `guide.test.ts` | ✓ `search.test.ts`, "the results are not cut at 40" |
| A word the title starts after a dash scores as a part of the title | ✗ `guide.test.ts` | ✓ `search.test.ts`, "a word the title starts after a dash scores otherwise" |
| The line under a result starts at its word, not 40 characters before it | ✗ `guide.test.ts` | ✓ `search.test.ts`, "the line leaves out the word" |

The Spec page is still booted four times: by `pages.test.ts` and `telemetry.test.ts` once each, and by `guide.test.ts` twice. Each boot holds what only the served page shows: that it runs cleanly with its nav and label, the posts it sends, and the search box, contents, drawer and code tools on its real content, whose folds are read back on a second load. What the search finds among the entries a page draws, `entries`, reads the page's sections and is tested on that page alone.

Four alternating runs of `TestThePagesInNode` alone each, on CPUs 2 and 3 with `GOMAXPROCS=2`, one test binary, with the base's `testdata/node/` files and this change's in turn, at loads of 4 to 6:

| `testdata/node/` | Wall s, median (range) | CPU s, median (range) | Node processes |
| --- | --- | --- | --- |
| `dcb9a0ef`'s | 17.7 (16.1 to 18.2) | 26.4 (26.2 to 26.5) | 7 |
| This change's | 14.9 (13.8 to 15.9) | 23.3 (23.1 to 23.6) | 8 |

The CPU is the test binary's and its Node processes' user and system time. The new `search.test.ts` is the eighth process, and costs little: it boots no page.

#### One build of each version, with read-only files

`sitetest.Build` built each version once for each test binary, into the HOME `hometest.Run` made for it, then copied the build, 3.3 MB, for every test that asked for it. No test writes into its copy. `Build` now gives every test the one build, under `sitetest.Main`, which the package's `TestMain` runs inside `hometest.Run`:

- The build stays in that HOME, as before. Its files are `0444`, so a test that writes over a page, in parallel or not, fails at the write. `TestASharedBuildCannotBeChanged` holds that, and that the build is under the HOME.
- Its folders keep their modes. So whatever removes the HOME removes the build without changing a mode: `hometest.Run`'s own removal, or `rm -rf` after a binary that was killed or panicked before its cleanup.
- `Main` takes a digest of each build, every file's path, length and bytes, when it is made. Once the tests end, it checks each build again, fails the binary if one changed, and removes it. A file written, added or removed changes the digest, even one root writes over a read-only file, as `TestTheDigestSeesEveryChange` holds. A forced write into a build, in a test run once and removed, made the binary fail and left nothing behind.
- A test binary with no `Main` or no such HOME, such as `sitegen`'s, builds afresh into a temp folder of the test.
- `TestTwoBuildsGiveTheSameBytes` still calls `BuildFresh` twice, and so still makes two builds of its own from the checkout's `site/`.

The copies cost little, about 80 MB of writes in all, so the saving is in disk writes, not time. What matters is the guard.

### The CLI's status pages: no duplicate found

`internal/cli` boots the pages `status --web` serves in jsdom 7 times, in 4 Node processes, and in Chromium once. Each boot checks a page that its own `status --web` server served, fed that server's snapshot and records, so each is a contract between the server and the page. The data contracts are already asserted directly in Go, with no page:

| Test | Pages booted | Its page contract | The data asserted in Go before the page boots |
| --- | --- | --- | --- |
| `TestStatusWebShowsWhatRunWebShows` | 1, `status.ts` | The trail's episodes, rows fetched through search, the notes, the items by name and the question to answer on this page | `agreed`: the status page's snapshot, views and records are the run page's |
| `TestStatusWebShowsAFailureAsRunWebDoes` | 1, `status-failure.ts` | The failure bar's row, the failure modal opened on its own and from the stop's button, with the error, the output, the log and the choices | The failure question's output, log folder, error and three choices, then `agreed` |
| `TestStatusWebPageDrawsARunWhoseFileIsGone` | 2 in jsdom, `status-gone.ts` and `status-simple-switch.ts`, and 1 in Chromium, `status-header.ts` | The Line and Setup drawn from the design event, the switch from Expert to Simple, and the header at 390px | The served page's selector links the Expert page |
| `TestStatusWebPageDrawsTheRecordedStateRun` | 3, render's `live-state-io.ts` and `live-state-view.ts`, and `status-state-line.ts` | The State part of In and out, the State view and the Line's state chips, of the recorded run | `recordedStates`: each start state of the snapshot, from `content?of=state` |

No two boots check the same assertion on the same page, and none checks what Go already asserts of the data.

A fault backs this for the failure. With `internal/front/model/requests.go` giving a failed step's question no failure, `TestStatusWebShowsAFailureAsRunWebDoes` failed twice.

First in Go, at `statusweb_parity_test.go:534`, "the status page's failure question", before any page boots. Then in its page, "the page draws it", where `status-failure.ts` found no failure to show. The data has its owner in Go, and the page its own contract. So this task leaves them as they are. The three boots of the state run share one fixture but run three check scripts. Folding them into one boot needs the testkit to run several checks on one page, which it does not do. That is left to wave 5's inventory, below.

## Which tests catch which faults

The faults are the `simple` group of `looprail/internal/front/render/testdata/faults.json`, 12 in all. Ten change `ts/simple/model.ts`, and two, `chips-copy-rel` and `chips-flash-never`, change `ts/common/live-chips.ts`. `looprail-dev check web` holds the Node tests to every one, through `TestTheNodeTestsRejectTheirFaults`, which now requires a fault of the `simple` group too. [The state transitions' page](state-transitions.md#which-tests-catch-which-faults) says what each outcome means.

Each fault names its new tests and its old ones. The new Go test is this change's `TestSimpleComponents`, the merged suite of four pages. The old ones are the base's `TestSimpleComponents`, the suite of six pages, and the journeys this change leaves as they were: the replay groups `chips` and `updates`, `TestPressingAStopInThePage` and the Expert page's `TestLiveHeader`. So the table comes from two runs of `nix/dev/web_faults.py run`, on the same production code, this change's. `LOOPRAIL_FAULT_KINDS` names the kinds of test each runs.

| Run | Tests | Test files | Output | Git tree of `looprail/` as the run read it |
| --- | --- | --- | --- | --- |
| New | `node,new`: the Node tests and the merged suite | This change's | `data/simple-decisions/faults-new.json` | `2fa34880d687` |
| Old | `old`, with `LOOPRAIL_BROWSER_REPLAY=updates,chips` so the replay groups run | `dcb9a0ef`'s `ts/simple/page.component.ts` and `web/simple/page_test.go` put in place | `data/simple-decisions/faults-old.json` | `5516ea35e793` |

Both ran on 1 January 2027, at loads of 4.8 and 5.3, on `2db0bae2` with the fixes not yet committed. Every control passed. Each output lists the files its tree changed from `2db0bae2`, and the old run's list shows the two test files. Only docs changed after them. `web_faults.py table data/simple-decisions/faults-new.json data/simple-decisions/faults-old.json` prints the table again, with a column for each kind of `TestSimpleComponents`.

| Fault | model.test | TestSimpleComponents (new) | TestSimpleComponents (old) | replay `chips` | replay `updates` | TestPressingAStopInThePage | live-chips.test | TestLiveHeader |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A header is drawn anew while a chip flashes "copied" (premature replacement) | ✓ | ✓ | ✓ | ✓ |  |  |  |  |
| A first change that draws a part as the server drew it draws it anew (identical snapshot) | ✓ | ✓ | ✓ |  | ✓ |  |  |  |
| The estimate's hush ends as the time part is drawn anew (lost hush) | ✓ | ✓ | ✓ |  |  |  |  |  |
| The focus a redraw takes ends the estimate's hush | ✓ | ✗ | ✗ |  |  |  |  |  |
| A header held while a chip flashed is never drawn (wrong title) | ✓ | ✓ | ✓ | ✓ |  |  |  |  |
| A held header is drawn while a chip still flashes | ✓ | ✗ | ✗ | ✗ |  |  |  |  |
| Follow live on draws the first change it held, not the latest (rapid updates) | ✓ | ✗ | ✗ |  |  |  |  |  |
| A Steps panel drawn for another pin keeps the last one's scroll | ✓ |  |  |  |  | ✓ |  |  |
| Close sends the focus to a panel, not back to the stop | ✓ |  |  |  |  | ✓ |  |  |
| The title's field hides why the run refused the title | ✓ | ✗ | ✗ |  |  |  |  |  |
| A path chip copies the relative path its tip shows (copied wrong path) |  |  |  |  |  |  | ✓ | ✓ |
| A chip's "copied" never ends (feedback expiry) |  |  |  |  |  |  | ✓ | ✓ |

- The merged suite catches each fault the base's suite catches, and misses each one it misses. So merging its six pages into four lost no catch.
- Every fault an old test catches, a new one catches too. 4 of the 12 are caught by no old test: a hush ended by the focus a redraw takes, a held header drawn while a chip still flashes, Follow live's latest change, and the title's field. The jsdom window fires no `focusout` as a redraw removes the focused estimate. The old tests release the header only when the flash ends, when `released` is right either way. No test held Follow live or the title's field before.
- `chips-copy-rel` and `chips-flash-never` change `ts/common/live-chips.ts`, which `web_faults.py` builds into the Expert page only. So their old test is the Expert page's `TestLiveHeader`, which checks the copied path and the chip reading its name again in Chromium.
- The premature replacement, the identical snapshot, the lost hush and the wrong title are each caught by the base's suite, the merged suite and, but for the hush, a replay group in Chromium. DOM identity and cross-page navigation stay with those page tests, and with `TestPressingAStopInThePage` in Chromium.
- A Node test's assertion is named by the start of its message. A Go test's is named by a line it prints. The merged suite's is named by `AssertionError [ERR_ASSERTION]:` and the message. The base's suite had no message on three of those assertions, so each is named by its failing test's line, `✖` and the test's name, and by its assertion's line, such as `Expected values to be strictly deep-equal`. A replay group's is named by the line its check writes.

## The whole check on two CPUs

Pairs of `pinned-2cpu` warm first attempts of `looprail-dev check web` were taken by `ts_toolchain.py sample pinned-2cpu warm tsc`. The base is `dcb9a0ef`. The change was applied and taken off as one patch between samples, as [build-once.md](build-once.md#run-it) does. Every sample, the warm-ups too, passed with no retry. `data/simple-decisions/samples.json` holds each one, with the load when it started. Its `draft` holds the first draft's samples.

This change, after a warm-up of it, `20270101T033420`, in two pairs:

| Sample | Pair | Tree | Load, 1 min | Wall s | CPU s | memory.peak MiB | Compile processes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `20270101T033743` | 1 | Base | 6.1 | 205.06 | 347.05 | 1,641 | 30 |
| `20270101T034111` | 1 | Change | 5.8 | 188.17 | 328.52 | 1,574 | 13 |
| `20270101T034432` | 2 | Base | 7.8 | 191.04 | 332.70 | 1,593 | 11 |
| `20270101T034746` | 2 | Change | 7.3 | 191.58 | 333.33 | 1,619 | 11 |
| Wave 1, `8ff632fa`, 5 samples, median (range) | | | 4 to 33 | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 | 12 (11 to 13) |

- Pair 1's base compiled 30 times, against 13: the Go cache held less of it, and its CPU and wall hold that compiling. Pair 2, with 11 compiles each, shows no difference: 191.0 s and 332.7 CPU-s against 191.6 s and 333.3. So no saving of the whole check is claimed. What this change saves was measured apart, above: about 0.2 CPU-s in `web/simple` and 3 CPU-s in `sitetest`. That is less than a sample's spread.
- Against wave 1, at loads of 6 to 8, the three samples that compiled 11 to 13 times ran 9 to 12 s and 24 to 29 CPU-s below wave 1's median. The base does as well as the change, so this is the host and main's growth since wave 1, not this change.
- The first draft's three pairs, at loads of 8 to 54, are in `draft`. Their spread, 196 to 440 s, was the host's.

The engines and the processes:

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median (range) | 6, 49, 87, 114 | 876 | 39 | 76 (71 to 77) | 18 (16 to 20) | 14 (14 to 16) | 22 (20 to 23) | 23 (22 to 23) |
| Base, 2 samples | 6, 49, 87, 114 | 876, 873 | 39 | 74, 73 | 14, 18 | 15, 17 | 21, 18 | 23, 23 |
| Change, 2 samples | 6, 49, 87, 114 | 872, 878 | 39 | 80, 81 | 16, 17 | 15, 16 | 21, 18 | 22, 23 |

- The launches, contexts, tabs, loads and the harness's Node runs come from the browser trace, and are exact. They do not change: the Simple suite and the site's Node tests each still run in the processes they ran in, and jsdom's page boots are inside them.
- The change adds about 7 distinct Node processes. `TestTheNodeTestsRejectTheirFaults` starts one for each of its 12 new faults, as the [state transitions' page](state-transitions.md#the-engines-and-processes-the-check-starts) says of its 18, and the site's `search.test.ts` is one more. The distinct counts are lower bounds, from polling the scope's processes.

## Handed to wave 5: what stays in a browser

These tests still need Chromium, for layout, real focus, native modals or the served page. This task removes none of them.

| Package | Test | What needs the browser |
| --- | --- | --- |
| `internal/front/web/simple` | `TestTheExpertModalsAnswerTheRunOnThePage` | The Expert page's modals on the Simple page at a phone's and a desktop's width: the native value viewer over a modal, the +N chip above the failure modal, the legends and a tall modal's head and foot |
| | `TestTheHeaderAtAPhonesWidthAndADesktops` | The header's rows, sizes and wrapping, in both themes, at two widths |
| | `TestAValueOpensInTheViewer`, `TestTheRunDetailsCardAndEveryInput` | The native value viewer, where the focus goes back, and the card at a phone's width |
| | `TestThePageAtADesktopsWidthAndAPhones` | The panel's width and the prose's measure |
| | `TestPressingAStopInThePage` | Real focus after a pin and after Close, the panel's scroll, and the times in the viewer's zone |
| | `TestSetupAndStateFromTheSimplePageOpenTheExpertPage`, `TestTheOperatorsControl`, `TestTheThemeDialogPostsTheLook`, `TestTheGenViewAtAPhonesWidthInEachTheme` | Cross-page navigation to the Expert page, the Ask Operator control, the Theme dialog's post, and the Gen view's layout |
| | `TestSimpleComponents`, replay `updates` and `chips` | Off unless `LOOPRAIL_BROWSER_REPLAY` names them: the old browser probes of the first update and the header's chips |
| `sitegen/sitetest` | `TestThePagesInTheBrowser` | Home wide and on a phone in each theme, and the Spec page: the served pages, their scripts' order and their layout |
| `internal/cli` | `TestStatusWebPageDrawsARunWhoseFileIsGone`, "the header fits at 390px" | The header of the page `status --web` serves at a phone's width |

## What stays unmeasured

- CI, and a cold `GOCACHE`.
- What the Spec page's search finds among the entries a page draws, `entries`, and the nav's links. They are still tested on the booted pages, by `guide.test.ts` and `pages.test.ts`.
- The CLI's page boots, as the section above says. Only the failure's data was backed by a fault.

## Run it

From the root of the checkout, in `nix develop`, the new run, then the old one with the base's two test files in place, and the table:

```sh
ids="simple-flash-hold simple-first-same simple-hush-redraw simple-hush-redrawing \
  simple-release-never simple-release-flash simple-follow-latest simple-pin-place \
  simple-pin-focus simple-title-error chips-copy-rel chips-flash-never"
out=docs/contributing/web-baseline/data/simple-decisions
LOOPRAIL_FAULT_KINDS=node,new python3 nix/dev/web_faults.py run $out/faults-new.json $ids
for f in looprail/internal/front/ts/simple/page.component.ts looprail/internal/front/web/simple/page_test.go; do
  git show dcb9a0ef:$f > $f
done
LOOPRAIL_BROWSER_REPLAY=updates,chips LOOPRAIL_FAULT_KINDS=old python3 nix/dev/web_faults.py run $out/faults-old.json $ids
git checkout -- looprail/internal/front/ts/simple/page.component.ts looprail/internal/front/web/simple/page_test.go
python3 nix/dev/web_faults.py table $out/faults-new.json $out/faults-old.json
```

The two-CPU samples alternate base and change as [build-once.md](build-once.md#run-it) says, with the patch of `looprail/`, `nix/` and `site/` taken against `dcb9a0ef` and the change detected by `export function replacement` in `ts/simple/model.ts`.
