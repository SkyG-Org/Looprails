# The Simple page, the site and the CLI pages: less repeated page setup

This page reports task 4E of [#1982](https://github.com/SkyG-Org/LoopRail/issues/1982), [#1999](https://github.com/SkyG-Org/LoopRail/issues/1999), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). It follows [the decisions of #1981](build-once.md): tsc 7 and Node stay, the artifacts are built once, and a duplicate journey goes only once each of its assertions has an owner that rejects the same fault.

It moves the Simple page's update, tip, stream and pin rules into pure decisions the page calls. It boots each Simple test page once. On the site, the head script runs without its page, and each version is built once for the suite, read-only. It changes no CLI test, and says why below. Every figure says how it was measured, and how often.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), from base revision `dcb9a0ef`, while other sessions ran on the host.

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

`ts/common/live-chips.ts` gains `copyOf` and `tipOf`: a chip copies its absolute path, and its tip shows the relative one. The Expert page's chips and the Simple page's chips both use them.

The clock does not enter these decisions, and neither do timers. A chip's flash still ends on `live-chips.ts`'s timer, which then calls `releaseHeld`. A stall row's hush already took the time as an argument (`hushed`, `isHushed`).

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

`model.test.ts` holds each decision's outcomes with no page: identical first snapshots, partial changes, several changes in a row while Follow live is off, the end of a hush and a flash, and the reply route's errors. The two replay groups, `updates` and `chips`, are unchanged, and `LOOPRAIL_BROWSER_REPLAY=updates,chips` runs them as before.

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

Five runs of `TestThePagesInNode` alone, on CPUs 2 and 3 with `GOMAXPROCS=2`, took 27.9 CPU-s in median (27.7 to 29.1) before the change and 25.0 (24.4 to 25.9) after, user and system time of the test binary and its Node processes. The host was busy: wall time ran from 20.3 to 36.9 s before and 16.8 to 17.6 s after, and measures the host as much as the change. The other six files still boot the Spec page four times: `pages.test.ts` once, `telemetry.test.ts` once and `guide.test.ts` twice, as its folds are read back from storage on a second load.

#### One build of each version, read-only

`sitetest.Build` built each version once for each test binary, then copied the build, 3.3 MB, for every test that asked for it. No test writes into its copy. `Build` now gives every test the one build, read-only, under `sitetest.Main`, which the package's `TestMain` runs:

- The build's files are `0444` and its folders `0555`, so a test that writes, in parallel or not, fails at the write. `TestASharedBuildCannotBeChanged` holds that.
- `Main` takes a digest of each build when it is made. Once the tests end, it checks each build again and fails the binary if one changed: root ignores the file modes, and the digest does not. It then makes the folders writable again and removes them. A test binary that runs its tests without `Main`, such as `sitegen`'s, builds afresh into a temp folder of the test.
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

No two boots check the same assertion on the same page, and none checks what Go already asserts of the data. A wrong failure datum fails `TestStatusWebShowsAFailureAsRunWebDoes` in Go before its page boots. So this task leaves them as they are. The three boots of the state run share one fixture but run three check scripts. Folding them into one boot needs the testkit to run several checks on one page, which it does not do. That is left to wave 5's inventory, below.

## Which tests catch which faults

The faults are the `simple` group of `looprail/internal/front/render/testdata/faults.json`, 11 of them, and `chips-copy-rel`. Each changes one decision. `looprail-dev check web` holds the Node tests to every one, through `TestTheNodeTestsRejectTheirFaults`, which now requires a fault of the `simple` group too. [The state transitions' page](state-transitions.md#which-tests-catch-which-faults) says what each outcome means.

The table is `nix/dev/web_faults.py run`'s output, `data/simple-decisions/faults.json`. It ran on 1 January 2027 at a load of 4.41, with `LOOPRAIL_BROWSER_REPLAY=updates,chips` so the two replay groups ran, and every control passed. Its tree is `dcb9a0ef` with this change not yet committed, and it records the Git tree ids of `looprail/` and `nix/dev/` it ran. `TestSimpleComponents` is the jsdom suite; its two subtests are the replay groups in Chromium.

| Fault | model.test | TestSimpleComponents | replay `chips` | replay `updates` | TestPressingAStopInThePage | live-chips.test | TestLiveHeader |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A header is drawn anew while a chip flashes "copied" (premature replacement) | ✓ | ✓ | ✓ |  |  |  |  |
| A first change that draws a part as the server drew it draws it anew (identical snapshot) | ✓ | ✓ |  | ✓ |  |  |  |
| The estimate's hush ends as the time part is drawn anew (lost hush) | ✓ | ✓ |  |  |  |  |  |
| The focus a redraw takes ends the estimate's hush | ✓ | ✗ |  |  |  |  |  |
| A header held while a chip flashed is never drawn (wrong title) | ✓ | ✓ | ✓ |  |  |  |  |
| A held header is drawn while a chip still flashes | ✓ | ✗ | ✗ |  |  |  |  |
| Follow live on draws the first change it held, not the latest (rapid updates) | ✓ | ✗ |  |  |  |  |  |
| A Steps panel drawn for another pin keeps the last one's scroll | ✓ |  |  |  | ✓ |  |  |
| Close sends the focus to a panel, not back to the stop | ✓ |  |  |  | ✓ |  |  |
| The title's field hides why the run refused the title | ✓ | ✗ |  |  |  |  |  |
| A path chip copies the relative path its tip shows (copied wrong path) |  |  |  |  |  | ✓ | ✓ |

- Every fault an old test catches, a new one catches too. 5 of the 11 are caught by no old test. No test held Follow live or the title's field before, and the jsdom window fires no `focusout` when a redraw removes the focused estimate.
- A held header drawn while a chip still flashes survives both old tests. They release the header only when the flash ends, when `released` is right either way.
- `chips-copy-rel` changes `ts/common/live-chips.ts`, which `web_faults.py` builds into the Expert page only. So its old test is the Expert page's `TestLiveHeader`, which checks the copied path in Chromium.
- The premature replacement, the identical snapshot, the lost hush and the wrong title are each caught by the jsdom suite and by the replay group that held them in Chromium. DOM identity and cross-page navigation stay with those page tests, and with `TestPressingAStopInThePage` in Chromium.
- A Node test's assertion is named by the start of its message. A Go test's is named by a line it prints: the jsdom suite's by `AssertionError [ERR_ASSERTION]:` and the message, and a replay group's by the line its check writes.

## The whole check on two CPUs

Three pairs of `pinned-2cpu` warm first attempts of `looprail-dev check web`, after a warm-up of each tree, were taken by `ts_toolchain.py sample pinned-2cpu warm tsc`. The base is `dcb9a0ef`. The change was applied and taken off as one patch between samples, as [build-once.md](build-once.md#run-it) does. Every sample, the warm-ups too, passed with no retry. `data/simple-decisions/samples.json` holds each one, with the load when it started.

| Sample | Pair | Tree | Load, 1 min | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- | --- | --- | --- |
| `20270101T024304` | 1 | Change | 53.5 | 254.64 | 433.23 | 1,565 |
| `20270101T024729` | 1 | Base | 17.7 | 212.57 | 367.07 | 1,569 |
| `20270101T025109` | 2 | Base | 10.7 | 439.54 | 434.41 | 1,580 |
| `20270101T025836` | 2 | Change | 11.6 | 218.24 | 379.44 | 1,550 |
| `20270101T030221` | 3 | Change | 11.9 | 195.96 | 338.72 | 1,665 |
| `20270101T030543` | 3 | Base | 8.4 | 239.45 | 423.43 | 1,578 |
| Wave 1, `8ff632fa`, 5 samples, median (range) | | | 4 to 33 | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 |

- The change's median is 218.2 s and 379.4 CPU-s, and the base's 239.4 s and 423.4 CPU-s. The two sides' ranges overlap, and the pair order does not explain the spread: the base's second sample took 439.5 s for 434.4 CPU-s, with other work on CPUs 2 and 3. So no saving of the whole check is claimed. What this change saves was measured apart, above: about 0.2 CPU-s in `web/simple` and 3 CPU-s in `sitetest`. That is less than a sample's spread here.
- Against wave 1, the change's quietest sample, `20270101T030221`, took 196.0 s and 338.7 CPU-s, inside wave 1's wall range and below its CPU. One sample at a load of 11.9 shows what the change allows, not what it saves.

The engines and the processes:

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | Compile | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median (range) | 6, 49, 87, 114 | 876 | 39 | 76 (71 to 77) | 18 (16 to 20) | 14 (14 to 16) | 22 (20 to 23) | 12 (11 to 13) | 23 (22 to 23) |
| Base, 3 samples | 6, 49, 87, 114 | 874 to 878 | 39 | 76, 82, 76 | 18, 24, 16 | 15, 17, 17 | 19, 21, 20 | 11, 16, 12 | 23, 22, 23 |
| Change, 3 samples | 6, 49, 87, 114 | 875 to 878 | 39 | 88, 87, 82 | 19, 21, 17 | 15, 15, 15 | 20, 20, 20 | 14, 14, 13 | 23, 22, 23 |

- The launches, contexts, tabs, loads and the harness's Node runs come from the browser trace, and are exact. They do not change: the Simple suite and the site's Node tests each still run in the processes they ran in, and jsdom's page boots are inside them.
- The change adds about 6 to 12 distinct Node processes. `TestTheNodeTestsRejectTheirFaults` starts one for each of its 11 new faults, as the [state transitions' page](state-transitions.md#the-engines-and-processes-the-check-starts) says of its 18. The distinct counts are lower bounds, from polling the scope's processes.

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
- The site's Spec page search, navigation and content links. They are still tested on the booted Spec page, as `guide.test.ts` does. Testing them from typed fixtures needs the search moved out of `site/ts/guide/guide.ts`, which this task did not do.
- The CLI's page boots, as the section above says.

## Run it

From the root of the checkout, in `nix develop`:

```sh
LOOPRAIL_BROWSER_REPLAY=updates,chips python3 nix/dev/web_faults.py run \
  docs/contributing/web-baseline/data/simple-decisions/faults.json \
  simple-flash-hold simple-first-same simple-hush-redraw simple-hush-redrawing \
  simple-release-never simple-release-flash simple-follow-latest simple-pin-place \
  simple-pin-focus simple-title-error chips-copy-rel
python3 nix/dev/web_faults.py table docs/contributing/web-baseline/data/simple-decisions/faults.json
```

The two-CPU samples alternate base and change as [build-once.md](build-once.md#run-it) says, with the patch taken against `dcb9a0ef` and the change detected by `export function replacement` in `ts/simple/model.ts`.
