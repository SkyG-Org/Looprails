# Browser-free state transitions: a feasibility slice

This page reports the wave 2 slice of [#1988](https://github.com/SkyG-Org/LoopRail/issues/1988). It moves three interactions out of the page into pure transitions that the page still calls: the Line map's keys, dives and Escape, the run's Pause, Resume and Stop…, and the paging of a state entry's history. It then holds each one with Node tests that need no window, beside the old journeys, which are kept.

The slice was measured on 30 December 2026 on the host of [the baseline](report.md#the-machine), from base revision `9958579d`. The host was busy throughout, with other sessions and a VM, so wall times are noisy; CPU seconds and counts are steadier. [#2032](https://github.com/SkyG-Org/LoopRail/issues/2032) checked the evidence on 31 December 2026: it ran the fault table again with each fault isolated, and recomputed the history check's CPU from the samples' trace. Every number below says whether it was measured, and how many times, or estimated.

## What moved

Each transition takes the state and one typed action, and gives the next state plus what the page does next. It reads no document, no address, no focus and no clock. The page's adapter reads the events, calls the transition, and carries out what it returns.

| Slice | Transition (production) | Adapter | New tests, no window |
| --- | --- | --- | --- |
| Map navigation | `ts/linemap/nav.ts`, `looprail.linemap.nav.step(doc, place, order, action)`. It returns a `Move`: the place, whether to draw, history `push`, `replace` or `none`, scroll `top`, `spot` or `none`, and a focus intent | `app.ts` `move` and `apply`. `map.ts` sends the keys, presses and Escape. `select`, `dive`, `setLayer` and `setTouch` go through it | `ts/linemap/nav.test.ts`, hand-written outcomes on a document whose leaf is reached by two routes. A matrix in `ts/linemap/line/line.component.ts` covers every route of every looprail `TestLineModels` draws |
| Run controls | `ts/expert/shell/live-control-model.ts`, `looprail.controlModel.step(state, action)` and `view(state, run, over)`. Actions: `toggle`, `stop`, `confirm`, `cancel`, `reply`, `shown`. Effects: post, modal `open`, `close` or `quiet`, focus `keep` or `kill` | `live-control.ts` `act`, through the existing `live.control` and `looprail.modal` | `ts/expert/shell/live-control-model.test.ts`. The replies come from the test itself, with no timer |
| History paging | `ts/expert/state/live-state-model.ts`, `PAGE`, `PAGES`, `WINDOW`, `reading(window)`, `took(window, reading, page)` and `inTurn(turn, start)`. They decide what each page keeps and asks next, and let one read of a run go at a time | `live-state.ts` `read`, which drives `content('search')` with the model's asks, and `caught`, which reads through `inTurn` | `ts/expert/state/live-state-paging.test.ts`, on typed records at the real cap, against the fake search |

The fake search the live page's checks answer with, `render/testdata/checks/live-search.ts`, now indexes the record array. It keeps the place of each id and the matches of each filter, extended as records are added, and pages by binary search. `TestTheLivePreludeSearchesAsTheServerDoes` still holds it to the server's answers.

- It freezes each record it indexes. A check that changes one in place fails at the change, with a `TypeError`, instead of getting a stale answer. To change a record, a check puts a changed copy in its place, as `live-state-history.ts` now does for its two changes in one tick. No other check changes a record in place.
- At each query it compares every place it indexed with the record it indexed there, which is a comparison of references and filters nothing. It indexes again from nothing when one differs. That covers a record put in another's place, a splice or a sort, and an array that shrank, whether or not it grew back to the same length.
- Checking the filter fields of every record at each query instead costs 138 ms at 50,000 records and 319 ms at 100,000 over 50 pages. Watching the fields with accessors costs about 350 ms per 100,000 records to set up. Either costs as much as the old scan.
- `searchVisited` counts the records it reads to index them, and `searchCompared` the places it compares.

### Extractions, not changes

`reading`, `took` and `inTurn` are the decisions of `live-state.ts`'s `read` and `caught` as they were, moved into the model: the same pages asked, the same pages kept and the same `c.cut`. The page guards against a stale reply by letting one read of a run go at a time. A read asked for while one is under way waits for it, and those asked meanwhile share one read after it, so no reply ever answers an older window. `inTurn` holds that rule, and `live-state-paging.test.ts` drives two reads of one window with replies it releases itself. `took` keeps whatever page it is given, as `read` did.

## Which tests catch which faults

The faults are `looprail/internal/front/render/testdata/faults.json`. Each changes one decision of the production source, with the text it replaces and its replacement. It names the Node tests that must catch it, the new Go tests and the old tests. For each test that catches it, it names the assertion the test fails on: a Node test by its name and the start of its assertion's message, a Go test by the test or its subtests and a line it prints.

A test's outcome is one of these. Each cell of the tables below is one.

| Outcome | Mark | Means |
| --- | --- | --- |
| caught | ✓ | It failed on each assertion the fault names for it, and on no build, syntax, panic, timeout or stale script. |
| survived | ✗ | It passed with the fault, as it did without it. |
| invalid | invalid | The run cannot say: the test fails with no fault, the fault's text is not in its source once, the test ran no test, or it failed on another assertion than the one named. |
| error | error | It failed on a build, a syntax error, an error other than an assertion, a panic, a timeout or a page's scripts older than their sources. |
| not run | not run | It skipped, a step before it failed, such as building the page with the fault, or the run was stopped. |

A blank cell is a test the fault does not name.

A failure counts as an assertion when the test threw `node:assert`'s `AssertionError`, or a plain `Error` whose message is the assertion the fault names. The check scripts' helpers, such as `want` in `keys.ts`, assert by throwing a plain `Error`. Any other error, a plain `Error` the fault does not name, or none, as a timeout, is no catch. `faults_test.go`'s `asserted` and `web_faults.py`'s `asserted` hold the same rule.

- `looprail-dev check web` holds the Node tests to all 18 faults. `TestTheNodeTestsRejectTheirFaults`, in `render`, puts each fault in the script its test runs, through `LOOPRAIL_FAULT` and `ts/load.ts`. The test must fail on the assertion the fault names, with no other error, within two minutes.
  - `TestCaughtNeedsTheAssertionTheFaultNames` holds that reading to a pass, another test's assertion, an error the fault does not name, a type or syntax error, a fault that no longer applies and a timeout.
  - The 18 faults, one Node process each, cost 3.65 to 3.72 CPU-s and 1.9 s of wall time on two CPUs, measured apart five times by `web_faults.py parts`.
- `nix/dev/web_faults.py run` gives the whole table, Go and Chromium tests too. It builds every page, keeps a copy of every generated file and runs every test the faults name with no fault first, the control. For each fault it changes the source, builds its page, runs the tests, then puts back the source and every generated file byte for byte, even when a step fails or it is stopped, and checks that they are back. Each test runs as `go test -json`, or `node --test` with the spec reporter, and is read for the assertion the fault names.
- No check runs `web_faults.py`: each fault costs a build and up to a minute of journeys. Holding the old journeys to every fault in `check web` would add about 100 CPU-s to a check whose budget is 10, so a person decided it stays an offline experiment, option A. Every fault check and journey `check web` ran stays in it.
- `nix/dev/web_faults_test.py`, which `tooling` runs, holds the outcomes, the putting back of each fault's files and its order.

The tables are `web_faults.py run`'s output, `data/state-transitions/faults.json`. It ran on 31 December 2026, starting at a one-minute load of 3.35 on 32 threads, with every control passing.

- **Its tree.** The run's tree is `763cea6f` with this change not yet committed, so the file also records the Git tree id of `looprail/`, `6a6b3aee97f4`, and of `nix/dev/`, `670643d26168`, as the run read them. The commit of this change holds the same content: `git rev-parse <commit>:looprail <commit>:nix/dev` prints those ids, and its pages, tests, faults and script are the ones that ran.
- **Its evidence.** For each fault and test the file holds the outcome, why, the exit and the time. It also holds the line each catch matched on, as the test printed it, and each failing test's first five lines, whole. `web_faults.py table data/state-transitions/faults.json` prints the tables again.
- **The logs.** Each test's whole output goes to `.tmp/web-faults/<name>.logs/`, which Git ignores, wherever the output file is. They are not published.

### Map navigation

New tests: `nav.test.ts`, run by `TestPageModulesInNode` and `TestTheNodeTestsRejectTheirFaults`, and the matrix in `line.component.ts`, run by `TestLineModels`. Old tests: `walk.component.ts` in jsdom (`TestLineComponents`), `testdata/checks/keys.ts` in Chromium (`TestTheKeyboardWalksTheLine`), and the `P8` row of `testdata/checks/rows.ts` (`TestEachRowIsDrawn`).

| Fault | nav.test | TestLineModels | TestLineComponents | TestTheKeyboardWalksTheLine | TestEachRowIsDrawn |
| --- | --- | --- | --- | --- | --- |
| End goes one past the last stop (endpoint clamping) | ✓ | ✓ | ✓ | ✓ |  |
| Escape ends the spotlight before it closes the full card (Escape priority) | ✓ | ✓ | ✗ | ✗ | invalid |
| Escape acts while a dialog is open | ✓ |  | ✗ | ✓ |  |
| A key's stop drops the steps dived through (nested address) | ✓ | ✓ | ✓ | ✗ |  |
| An arrow key with Shift still moves (shortcut suppression) | ✓ | ✓ | ✓ | ✓ |  |
| A dive puts the focus on the first stop, not Back | ✓ | ✓ | ✓ | ✓ |  |

- The `P8` row fails on Escape priority, but not on its Escape assertion, `Escape on the full card writes`. Its next click throws `missing element: #lmap-page-map .spot [data-card][data-view="toml"]` before that assertion runs, so the cell is invalid, not a catch.
- The matrix sends no dialog, so it does not hold Escape while a dialog is open. Of the new tests only `nav.test.ts` does, and of the old ones only Chromium's keyboard walk.
- No old test pressed a key with a modifier before this slice. `keys.ts`, which both walks run, now presses ArrowRight with each of Shift, Ctrl, Alt and Meta on a stop, and checks that the focus stays and that the event is left to the browser, unprevented.

### Run controls

New test: `live-control-model.test.ts`. Old test: `expert/shell/control.component.ts`, run by `TestLiveComponents/shell`.

| Fault | live-control-model.test | TestLiveComponents/shell |
| --- | --- | --- |
| Pause posts resume (wrong action) | ✓ | ✓ |
| Stop… opens the modal while a kill is sent (missing busy guard) | ✓ | ✓ |
| Stop the run posts kill again, or with no modal open | ✓ | ✗ |
| A reply to no action, or to another action, is taken | ✓ | ✗ |

### History paging

New test: `live-state-paging.test.ts`. Old tests: `render/testdata/checks/live-state-history.ts` (`TestLiveStateViewTruncatedHistory`, in jsdom), and the web package's `TestTheLivePreludeSearchesAsTheServerDoes` for the fake.

| Fault | live-state-paging.test | TestLiveStateViewTruncatedHistory | TestTheLivePreludeSearchesAsTheServerDoes |
| --- | --- | --- | --- |
| The window doubled to 100,000 (doubled eviction cap) | ✓ | ✓ |  |
| A later read asks after the oldest kept, not the newest (wrong cursor) | ✓ | ✓ |  |
| A read asked for while another of the run is under way starts at once (stale reply) | ✓ | ✗ |  |
| Reads asked for meanwhile each read again, not once | ✓ | ✗ |  |
| Changes that share a tick count once (tied changes) | ✓ | ✓ |  |
| The fake's around gives the newer side the larger half | ✓ |  | ✓ |
| The fake's before cursor names the newest of the page | ✓ | ✓ | ✓ |
| The fake keeps its index when a record is put in another's place (invalidation) | ✓ | ✗ | ✗ |

### What the earlier table got wrong

The table this page published first had `TestLiveStateViewTruncatedHistory` catch the invalidation fault. It does not: it passes with the fault. The script that made that table, `web_faults.py` at `d4724cbc`, put each source back but built the page again only for the next fault of a page.

`search-before-cursor` and `search-stale-index` change a check script, which no page builds, so they ran on the page built with `history-tied-changes`. Their stamp no longer matched the source, so `render` panicked before any test, `the page's scripts are not built`, in 0.01 s. That script counted any exit but 0 as a catch.

- That script run in faults.json's order, `history-tied-changes`, `search-before-cursor`, `search-stale-index`, had `TestLiveStateViewTruncatedHistory` fail on `search-stale-index`. The same script run on `search-stale-index` alone had it pass.
- `web_faults.py order` runs those three faults in that order, each alone, and in the reverse order. The outcome of every test was the same in all three: `data/state-transitions/faults-order.json`, `"same": true`.
- `search-before-cursor` is still caught by the jsdom journey, now on its own assertion, `the history of merged says {"truncated":true,…}`, not on the panic.

### Where the new tests hold more than the old ones

In every group, each fault an old test catches is also caught by a new one. Of the 18 faults, 6 are caught by no old test, and 2 more by one old test and missed by another. The other 10 are caught by every old test that names them.

| Fault | Old tests that catch it | Old tests that miss it |
| --- | --- | --- |
| Escape priority | None | The jsdom walk, Chromium's keyboard walk; Chromium's `P8` row fails before its Escape assertion |
| A second kill | None | The jsdom `control.component.ts` |
| A stale control reply | None | The jsdom `control.component.ts` |
| A read that does not wait its turn | None | The jsdom history journey, which passes with two reads of one run at once |
| Reads that do not share one | None | The jsdom history journey |
| The fake's index invalidation | None | The jsdom history journey, `TestTheLivePreludeSearchesAsTheServerDoes` |
| Escape while a dialog is open | Chromium's keyboard walk | The jsdom walk; of the new tests, the matrix sends no dialog |
| A key's stop in a nested address | The jsdom walk | Chromium's keyboard walk, which walks only the root |

- Escape while a dialog is open has no parity among the new Go tests: only `nav.test.ts` holds it, as the matrix, `TestLineModels`, sends no dialog. Chromium's Escape check cannot shrink until the matrix does.

- Some faults name their Node test's assertion by its test and a generated message, such as `Expected values to be strictly deep-equal:`, as the assertion gives no message of its own. The test's name still ties the catch to one test.
- What stays only in a browser test: real focus and `:focus-visible`, the Theme dialog, the scroll after a dive, reduced motion, where the controls sit on both hosts (`#runbar` and the served `header.top .nowbox`), the modal's focus trap, and the posts' bodies. The old tests that hold these were kept.

## Large histories

These are measured in Node by `live-state-paging.test.ts`, which prints them with `node --test --test-reporter=tap`. The paging transition runs at the real `PAGE` (1,000), `PAGES` (50) and `WINDOW` (50,000), on typed state records. "Records read" counts reads of a record of the array by the search. For the old fake it was counted with a proxy on the array. "Places compared" counts the indexed fake's comparisons of a place with the record it indexed there.

| Read | Pages | Old fake: search ms | Old fake: records read | Indexed: search ms | Indexed: records read | Indexed: places compared |
| --- | --- | --- | --- | --- | --- | --- |
| First read, 50,004 records | 50 back | 242.9 | 3,725,445 | 22.5 | 100,008 | 2,450,196 |
| Later read, to 100,004 records | 50 forward | 632.8 | 8,725,400 | 23.8 | 100,000 | 4,950,200 |
| First read, 100,004 records | 50 back | 505.1 | 8,675,445 | 10.4 | 0 | 5,000,200 |

- The indexed fake reads each record once to index its id and once for each filter, and freezes it. No page filters the array again. The test asserts exactly 2 reads per record. Each page compares every place once, by reference, to see that no record changed. At 100,000 records, 50 pages of that comparison take about 10 ms.
- Ingestion and eviction take little time. `took` costs 0.5 to 1.5 ms over the 50 pages of each read. One page kept costs 0.16 ms, and one that passes the window and evicts 1,000 records costs 0.71 ms.
- Painting cannot be measured apart in Node. In jsdom, `TestLiveStateViewTruncatedHistory` took 8.5 to 11.4 s wall and 10.4 to 12.3 user-s with the old fake, and 5.5 to 6.1 s and 5.3 to 6.3 user-s with the indexed one, run locally twice each. In the two-CPU pair below it fell from 7.39 s to 3.72 s.
- The rest of that check's time goes to building 100,000 records in the page, `own`'s filter of the window at each history call, and jsdom painting. Measuring each apart needs a trace inside the page.

## The whole check on two CPUs

Two pairs of `pinned-2cpu` warm first attempts of `looprail-dev check web` were taken with `nix/dev/web_baseline.py sample`, four samples in all. Each pair is a base and a branch tree, minutes apart, and every sample passed with no retry. The samples are in `data/state-transitions/`, each with the revision it recorded, `tree`.

| Sample | Pair | Tree | Revision it recorded | Changes | Load on 32 threads |
| --- | --- | --- | --- | --- | --- |
| `20261230T202215` | 1 | Base | `9958579d` | No | Not recorded; read as 35 to 58 at the time |
| `20261230T201702` | 1 | Branch, as the first review found it | `9958579d` | Yes | Not recorded; read as 35 to 58 |
| `20261230T213616` | 2 | Base: main's `looprail/` files put in place, said to be `16f8dc32` | `632018a0` | Yes | Not recorded; read as 64 to 68 |
| `20261230T213015` | 2 | Branch, with `TestTheNodeTestsRejectTheirFaults` and `inTurn` | `632018a0` | Yes | Not recorded; read as 56 to 58 |

- The samples hold no load: `web_baseline.py` recorded none then. The loads are what was read off the host at the time, and nothing in the data checks them.
- The second pair's base records the branch's revision with changes, as it was taken by putting main's files in place. That it is `16f8dc32`'s tree is the note of the person who took it, not the data's.

Wave 1 is the median and range of its five `pinned-2cpu` warm samples, from `data/samples/`, at loads of 4 to 33.

| Tree | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- |
| Wave 1, `8ff632fa`, 5 samples | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 |
| Pair 1, base | 288.61 | 508.66 | 1,616 |
| Pair 1, branch | 292.43 | 490.84 | 1,527 |
| Pair 2, base | 403.56 | 626.03 | 1,658 |
| Pair 2, branch | 338.87 | 590.23 | 1,703 |

The two bases differ by 115 s and 117 CPU-s with only main's change between them, so wall and CPU here measure the host's load, not this change. No sample of this page can be set against wave 1's for wall or CPU.

### The history check's CPU

`web_faults.py history` sums the user and system CPU of the Node runs of `TestLiveStateViewTruncatedHistory` in each sample's trace. The go call `-run ^TestLive[A-O]` holds no history: the check's name sorts after O, so it runs in `-skip ^TestLive[A-O]`. An earlier version of this page credited the history change with that call's fall from 110.0 to 86.4 CPU-s, about 24 CPU-s; that fall is of other tests and the host's load.

| Pair | Base, CPU s | Branch, CPU s | Saved, CPU s | Base, wall s | Branch, wall s |
| --- | --- | --- | --- | --- | --- |
| 1 | 6.35 | 3.10 | 3.24 | 7.38 | 3.72 |
| 2 | 11.34 | 5.72 | 5.62 | 14.05 | 7.39 |

- Each figure is one Node process of one sample. The branch took 49% and 50% of its base's CPU in the two pairs, but the pairs ran at different loads and each side is a single sample, so the saving is measured twice, not shown to repeat: 3.2 to 5.6 CPU-s.
- To compute it again: `python3 nix/dev/web_faults.py history data/state-transitions/20261230T202215-pinned-2cpu-warm.json data/state-transitions/20261230T201702-pinned-2cpu-warm.json data/state-transitions/20261230T213616-pinned-2cpu-warm.json data/state-transitions/20261230T213015-pinned-2cpu-warm.json`, with the paths under `docs/contributing/web-baseline/`.

### The engines and processes the check starts

They do not depend on load:

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | go | Compile | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median (range) | 6, 49, 87, 114 | 876 | 39 | 76 (71 to 77) | 18 (16 to 20) | 14 (14 to 16) | 22 (20 to 23) | 11 (11 to 13) | 12 (11 to 13) | 23 (22 to 23) |
| Pair 1, base | 6, 49, 87, 114 | 878 | 39 | 82 | 24 | 14 | 24 | 12 | 27 | 23 |
| Pair 1, branch | 6, 49, 87, 114 | 878 | 39 | 83 | 16 | 14 | 24 | 13 | 14 | 23 |
| Pair 2, base | 6, 49, 87, 114 | 874 | 39 | 93 | 28 | 16 | 24 | 14 | 19 | 23 |
| Pair 2, branch | 6, 49, 87, 114 | 878 | 39 | 110 | 22 | 15 | 23 | 12 | 29 | 24 |

- The launches, contexts, tabs, loads, protocol calls and the harness's Node runs come from the browser trace, and are exact. They did not change: the slice adds no browser, page or component suite.
- The distinct counts come from polling the scope's processes, about four times a second. They are lower bounds that drift with how long each process lives, as wave 1's ranges show, and a loaded host keeps processes alive longer.
- Node rose from 76 in wave 1 to 82 to 93 on the bases, from main's growth. The branch adds about 17 more Node processes against its own base, 110 against 93, and they are `TestTheNodeTestsRejectTheirFaults`' 18. The harness's count, 39, does not include them, since they start from `render`'s test binary.
- The compile count follows how much of `GOCACHE` the other sessions left warm, from 14 to 29 across samples of one tree.

## What the slice saves: measured and estimated

| Group | Kind | Saving | From |
| --- | --- | --- | --- |
| History | Measured, twice, one sample a side | 3.2 and 5.6 CPU-s on two CPUs | The trace of the four samples, above |
| Map | Estimated, not measured on two CPUs | 16 to 18 CPU-s, after wave 4 replaces the presses; an earlier version said about 20 | The local share of the presses, applied to the two-CPU call, below |
| Controls | None | Coverage, not time | The jsdom suite is a few seconds |

- **Map:** every route of every looprail is now held with no page in 3.9 CPU-s, including the shared leaf reached by both routes.
  - Locally, removing the per-key press block took 26 to 38 of `TestLineComponents`' 113 to 151 CPU-s, 23% to 25%. That share of the two-CPU call's 71.8 CPU-s in the budget's samples below is 16 to 18. Of pair 1's 82 CPU-s, on a loaded host, it is about 20.
  - No two-CPU run without the presses was taken, and wave 4 must keep one press sequence per distinct file.
- **Controls:** the suite's control placement, modal, focus and post body checks stay as the small integration test.
- **History:** the journey's large fixture, its cap and the check that ties paging to the shown truncation notice ("3 older changes not shown", "Older changes may not be shown") stay in `live-state-history.ts`.

## Go/no-go

The decision is against [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978)'s target for the complete uncached check: under 5.000 s of wall time and at most 10 CPU-s on two CPUs.

### Where the time and CPU go

`data/state-transitions/budget.json` holds five `pinned-2cpu` warm first attempts of `looprail-dev check web` at `763cea6f`, clean, taken on 31 December 2026 with `ts_toolchain.py sample pinned-2cpu warm tsc` at one-minute loads of 4.8 to 7.8. That revision holds this slice, its 18 fault checks among them. Every sample passed with no retry, in 200.1 to 200.8 s and 354.7 to 357.5 CPU-s, as wave 1's five did at `8ff632fa`, 200.6 s and 357.4 CPU-s.

- **The critical path.** On two CPUs the check runs its steps one after another, so its path is every step, as [the critical path](report.md#the-critical-path) says. Its wall time is the steps' walls plus about 0.5 s of the shell.
- **Each process counts once.** A step's CPU is its go call's process tree, so its tsc, Node and Chromium are in it. Within a step, tsc's CPU is the stand-in's record of each call, and Node's the trace's record of each run, by when each started. go generate's call ends after the next step starts, so a page build goes to it by its arguments.
- **Measured apart.** Run 1's 18 fault checks and Biome's lint start no traced process, so `web_faults.py parts` ran each in render's test binary alone, five times on the same two CPUs. They are taken out of run 1's rest, not added to the total.
- **The rest** of a step is what no record splits: Go's test binaries and their compiling, Chromium, and the site's build. The rows of each sample add up to its total.

The tables are the sample of median CPU, `20261231T010234`, with each row's range over all five. `python3 nix/dev/web_faults.py budget-table docs/contributing/web-baseline/data/state-transitions/budget.json` computes them again from the samples the file holds, and fails if they differ from the ones it records.

| Step, in order | Wall s | CPU s | tsc CPU s | Traced Node CPU s | Measured apart CPU s | The rest CPU s | CPU s, range |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `generate ./...` | 3.93 | 5.80 | 3.80 | 0.00 | – | 2.00 | 4.36 to 5.80 |
| `-run ^TestLive[A-O] ./internal/front/render` | 41.09 | 72.72 | 0.65 | 44.91 | – | 27.16 | 72.72 to 75.06 |
| `-skip ^TestLive[A-O] ./internal/front/render` | 26.90 | 46.58 | 2.52 | 14.42 | fault checks 3.70; lint 2.71 | 23.24 | 45.31 to 46.58 |
| `-run ^TestLineComponents$ ./internal/front/linemap` | 37.60 | 71.81 | 0.39 | 70.59 | – | 0.83 | 70.62 to 74.70 |
| `-skip ^TestLineComponents$ ./internal/front/linemap` | 50.95 | 94.34 | 0.38 | 61.71 | – | 32.25 | 91.58 to 96.45 |
| `./internal/browsertest` | 0.92 | 1.44 | 0.71 | 0.00 | – | 0.73 | 1.39 to 1.44 |
| `./internal/front/progress` | 0.26 | 0.31 | 0.00 | 0.00 | – | 0.31 | 0.31 to 0.31 |
| `./internal/front/web/simple` | 9.08 | 12.71 | 0.82 | 1.07 | – | 10.81 | 12.63 to 13.26 |
| `-run ^(TestRender|TestWebServesAWaitingRun|TestStatusWebPageDraws|TestStatusWebShowsWhatRunWebShows|TestStatusWebShowsAFailureAsRunWebDoes|TestStatusWebCheckScriptsTypeCheck) ./internal/cli` | 4.91 | 7.91 | 0.81 | 4.09 | – | 3.01 | 7.91 to 8.34 |
| `./sitegen/...` | 23.97 | 39.01 | 1.17 | 0.00 | – | 37.83 | 38.92 to 39.13 |
| The shell and the check's wrapping | 0.49 | 4.42 |  |  |  |  | 1.65 to 5.10 |
| **The whole check** | **200.10** | **357.05** |  |  |  |  | 354.68 to 357.45 |

| The same CPU by kind | CPU s | CPU s, range |
| --- | --- | --- |
| tsc: go generate's page builds | 3.80 | 2.83 to 3.80 |
| tsc: the tests' strict checks and suite builds | 7.45 | 6.96 to 7.45 |
| go generate's go, the stamp and the packs | 2.00 | 1.51 to 2.00 |
| Node: the traced component and journey runs | 196.79 | 196.05 to 199.90 |
| Node: the 18 fault checks, measured apart | 3.70 | 3.70 to 3.70 |
| Biome's lint and its rules, measured apart | 2.71 | 2.71 to 2.71 |
| The rest of the test steps: Go test binaries, Chromium, the site's build | 136.17 | 133.93 to 138.21 |
| The shell and the check's wrapping | 4.42 | 1.65 to 5.10 |

- **Strict TypeScript:** tsc's 9.97 to 11.25 CPU-s, 2.83 to 3.80 of it the page builds of go generate. **Lint:** 2.71 CPU-s. **Generation:** go generate's 4.36 to 5.80 CPU-s, the stamp and its packs, the offline single-file pages, among them.
- **Go and browser:** in the rest, 133.9 to 138.2 CPU-s, not split. The trace counts 6 Chromium launches, 87 tabs and 114 page loads in each sample, but not their CPU. [The floor](report.md#the-browser-floor) puts one launch and teardown at about 0.6 CPU-s.
- **Site:** `sitegen/...`, 38.9 to 39.1 CPU-s, all but 1.2 of it in the rest: the site's build in `TestMain` and its Chromium.
- **Offline artifacts:** the pages are packed by go generate's stamp and checked by `tsbuild.Fresh` and `packfs.Fresh` in each test binary. Their CPU is in go generate's and the test steps' rest, and not split from it.

### Decision

- **No-go for the target, and broad migration held.** The check takes 200.1 to 200.8 s and 354.7 to 357.5 CPU-s, 40 times the wall budget and 35 times the CPU budget. tsc alone takes 10.0 to 11.3 CPU-s, the whole budget or more, and the traced Node runs 196 to 200. What this wave measured saves 3.2 to 5.6 CPU-s, and what it estimates 16 to 18 more. No evidence here supports five seconds, so [#1992](https://github.com/SkyG-Org/LoopRail/issues/1992) and any broad migration hold until a wave measures a way under it.
- **Go for the pattern, in place.** Where a journey is migrated, its decision goes in a pure transition with typed actions and explicit history, scroll, focus, modal and post effects, with reads and effects in small adapters, tested with no window against hand-written outcomes. It needs no bundler and no module system.
- **Before an old assertion goes:** a new test must catch every fault it catches, as `web_faults.py run` shows, with every control passing. The matrix must send a dialog before the Chromium Escape check can shrink. One browser integration per group stays, for real focus, the Theme dialog, reduced motion, both host locations of the controls, and pagination tied to the shown truncation notice.
- **Before a batching gain counts,** such as Node tests sharing one process, three things must hold. The batched run finds every test the separate runs do, the same inventory, and passes them all. Each test runs as isolated as before. A stale built script fails it, as `tsbuild.Fresh` makes a test binary fail. The trial's one-process run found 408 of 465 tests and failed 7, so it earns no credit.
- **Gaps:** the history saving rests on two pairs on a busy host, one sample a side, with no load recorded in them; the map saving is an estimate. The budget's samples are local, pinned to two CPUs, not CI's. Chromium's and Go's CPU are not split from the rest, nor the offline packing from generation. The fault checks and lint are measured apart, not within the check. `check web` holds only the Node side of the fault table, as decided; the old journeys' side is `web_faults.py`.
