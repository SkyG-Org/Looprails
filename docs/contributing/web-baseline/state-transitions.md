# Browser-free state transitions: a feasibility slice

This page reports the wave 2 slice of [#1988](https://github.com/SkyG-Org/LoopRail/issues/1988). It moves three interactions out of the page into pure transitions that the page still calls: the Line map's keys, dives and Escape, the run's Pause, Resume and Stop…, and the paging of a state entry's history. It then holds each one with Node tests that need no window, beside the old journeys, which are kept.

Every number was measured on 30 December 2026 on the host of [the baseline](report.md#the-machine), from base revision `9958579d`. The host was busy throughout, with a load of 35 to 58 on 32 threads from other sessions and a VM, so wall times are noisy. CPU seconds and counts are steadier.

## What moved

Each transition takes the state and one typed action, and gives the next state plus what the page does next. It reads no document, no address, no focus and no clock. The page's adapter reads the events, calls the transition, and carries out what it returns.

| Slice | Transition (production) | Adapter | New tests, no window |
| --- | --- | --- | --- |
| Map navigation | `ts/linemap/nav.ts`, `looprail.linemap.nav.step(doc, place, order, action)`. It returns a `Move`: the place, whether to draw, history `push`, `replace` or `none`, scroll `top`, `spot` or `none`, and a focus intent | `app.ts` `move` and `apply`. `map.ts` sends the keys, presses and Escape. `select`, `dive`, `setLayer` and `setTouch` go through it | `ts/linemap/nav.test.ts`, hand-written outcomes on a document whose leaf is reached by two routes. A matrix in `ts/linemap/line/line.component.ts` covers every route of every looprail `TestLineModels` draws |
| Run controls | `ts/expert/shell/live-control-model.ts`, `looprail.controlModel.step(state, action)` and `view(state, run, over)`. Actions: `toggle`, `stop`, `confirm`, `cancel`, `reply`, `shown`. Effects: post, modal `open`, `close` or `quiet`, focus `keep` or `kill` | `live-control.ts` `act`, through the existing `live.control` and `looprail.modal` | `ts/expert/shell/live-control-model.test.ts`. The replies come from the test itself, with no timer |
| History paging | `ts/expert/state/live-state-model.ts`, `PAGE`, `PAGES`, `WINDOW`, `reading(window)` and `took(window, reading, page)`. They decide what each page keeps and asks next, and refuse a stale page | `live-state.ts` `read`, which drives `content('search')` with the model's asks | `ts/expert/state/live-state-paging.test.ts`, on typed records at the real cap, against the fake search |

The fake search the live page's checks answer with, `render/testdata/checks/live-search.ts`, now indexes the record array. It keeps the place of each id and the matches of each filter, extended as records are added, and pages by binary search. `TestTheLivePreludeSearchesAsTheServerDoes` still holds it to the server's answers.

- It freezes each record it indexes. A check that changes one in place fails at the change, with a `TypeError`, instead of getting a stale answer. To change a record, a check puts a changed copy in its place, as `live-state-history.ts` now does for its two changes in one tick. No other check changes a record in place.
- At each query it compares every place it indexed with the record it indexed there, which is a comparison of references and filters nothing. It indexes again from nothing when one differs. That covers a record put in another's place, a splice or a sort, and an array that shrank, whether or not it grew back to the same length.
- Checking the filter fields of every record at each query instead costs 138 ms at 50,000 records and 319 ms at 100,000 over 50 pages. Watching the fields with accessors costs about 350 ms per 100,000 records to set up. Either costs as much as the old scan.
- `searchVisited` counts the records it reads to index them, and `searchCompared` the places it compares.

### A change to production that is not an extraction

`took` refuses a page of a read that finds the window moved since it asked, as two reads of one run at once would keep the same records twice. The `read` of `live-state.ts` before this change had kept such pages. There are two cases:

- A first read that ends to find the window already holds records forgets the pages it found, and asks after the newest kept. It leaves `c.cut` as the read that filled the window set it, since those are the records it describes. The old code had kept the pages, set `c.cut` from its own read and merged them under the records kept.
- A page that answers a cursor older than the newest kept keeps nothing, and the read asks again after the newest.

`caught` in `live-state.ts` lets one read of a run go at a time, so the page reaches neither case. Only `live-state-paging.test.ts` does, and the old jsdom journey cannot: its column in the table below says so.

## The old and new tests reject the same faults

The faults are `looprail/internal/front/render/testdata/faults.json`. Each changes one decision of the production source, with the text it replaces and its replacement, and names the Node tests that must reject it, the new Go tests and the old tests. ✓ means the test failed, so it rejected the fault. ✗ means it passed. A blank cell means it was not run.

- `looprail-dev check web` holds the Node tests to every fault: `TestTheNodeTestsRejectTheirFaults`, in `render`, puts each fault in the script the test runs, through `LOOPRAIL_FAULT` and `ts/load.ts`. The test must fail on an assertion.
  - It fails itself when a fault's text is no longer in the script once, when the test passes, or when it fails on no assertion.
  - The 18 faults, one Node process each, cost 4.6 to 6.5 CPU-s: 0.7 s of wall time locally, and 4.9 s pinned to two CPUs. Most of it is Node starting and the paging test building its 100,000 records again for each history fault. One Node process that applies the faults in turn would cost less, and is left to wave 4.
- `nix/dev/web_faults.py` gives the whole table. It puts each fault in its source, builds the page again and runs every test the fault names, Go and Chromium ones too, then puts the source back. No check runs it, as each fault costs a build and up to a minute of journeys. The tables below are its output, on this branch.

### Map navigation

New tests: `nav.test.ts`, run by `TestPageModulesInNode` and `TestTheNodeTestsRejectTheirFaults`, and the matrix in `line.component.ts`, run by `TestLineModels`. Old tests: `walk.component.ts` in jsdom (`TestLineComponents`), `testdata/checks/keys.ts` in Chromium (`TestTheKeyboardWalksTheLine`), and the `P8` row of `testdata/checks/rows.ts` (`TestEachRowIsDrawn`).

| Fault | nav.test | TestLineModels | TestLineComponents | TestTheKeyboardWalksTheLine | TestEachRowIsDrawn |
| --- | --- | --- | --- | --- | --- |
| End goes one past the last stop (endpoint clamping) | ✓ | ✓ | ✓ | ✓ | |
| Escape ends the spotlight before it closes the full card (Escape priority) | ✓ | ✓ | ✗ | ✗ | ✓ (`P8`) |
| Escape acts while a dialog is open | ✓ | not covered: the matrix sends no dialog | ✗ | ✓ | |
| A key's stop drops the steps dived through (nested address) | ✓ | ✓ | ✓ | ✗ (it walks only the root) | |
| An arrow key with Shift still moves (shortcut suppression) | ✓ | ✓ | ✓ | ✓ | |
| A dive puts the focus on the first stop, not Back | ✓ | ✓ | ✓ | ✓ | |

No old test pressed a key with a modifier, so both old walks passed the shortcut fault. `keys.ts`, which both run, now presses ArrowRight with each of Shift, Ctrl, Alt and Meta on a stop. It checks that the focus stays and that the event is left to the browser, unprevented, so the real check of shortcut suppression is kept in Chromium.

### Run controls

New test: `live-control-model.test.ts`. Old test: `expert/shell/control.component.ts`, run by `TestLiveComponents/shell`.

| Fault | live-control-model.test | control.component |
| --- | --- | --- |
| Pause posts resume (wrong action) | ✓ | ✓ |
| Stop… opens the modal while a kill is sent (missing busy guard) | ✓ | ✓ |
| Stop the run posts kill again, or with no modal open | ✓ | ✗ |
| A reply to no action, or to another action, is taken | ✓ | ✗ |

### History paging

New test: `live-state-paging.test.ts`. Old tests: `render/testdata/checks/live-state-history.ts` (`TestLiveStateViewTruncatedHistory`, in jsdom), and the web package's `TestTheLivePreludeSearchesAsTheServerDoes` for the fake.

| Fault | live-state-paging.test | TestLiveStateViewTruncatedHistory | TestTheLivePreludeSearchesAsTheServerDoes |
| --- | --- | --- | --- |
| The window doubled to 100,000 (doubled eviction cap) | ✓ | ✓ | |
| A later read asks after the oldest kept, not the newest (wrong cursor) | ✓ | ✓ | |
| A page that answers an older cursor is kept (stale reply) | ✓ | ✗ (its reads are serialized) | |
| A first read that finds the window filled meanwhile keeps its pages (stale reply) | ✓ | ✗ (its reads are serialized) | |
| Changes that share a tick count once (tied changes) | ✓ | ✓ | |
| The fake's around gives the newer side the larger half | ✓ | | ✓ |
| The fake's before cursor names the newest of the page | ✓ | ✓ | ✓ |
| The fake keeps its index when a record is put in another's place (invalidation) | ✓ | ✓ | ✗ |

In every group, each fault an old test rejects is also rejected by a new one. The `line.component.ts` matrix sends no dialog, so of the new tests only `nav.test.ts` holds Escape while a dialog is open. The new tests also reject six faults the jsdom journeys miss: Escape priority, a second kill, a stale control reply, both stale pages and Escape in a dialog.

What stays only in a browser test: real focus and `:focus-visible`, the Theme dialog, the scroll after a dive, reduced motion, where the controls sit on both hosts (`#runbar` and the served `header.top .nowbox`), the modal's focus trap, and the posts' bodies. The old tests that hold these were kept.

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

One `pinned-2cpu` warm first attempt of `looprail-dev check web` was taken on each tree, five minutes apart, with `nix/dev/web_baseline.py sample`. The samples are in `data/state-transitions/`. The branch sample predates one change to `line.component.ts`, which shares one vm context per looprail across its tests. Measured locally three times each, `TestLineModels` took 4.0 to 4.6 user-s on the base and takes 3.9 now, with the matrix.

| Tree | Clean first attempt | Wall s | CPU s | memory.peak MiB | Launches, contexts, tabs, loads | Protocol calls | Node runs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, `8ff632fa`, median of 5 | 5 of 5 | 200.62 | 357.4 | 1,579 | 6, 49, 87, 114 | 876 | 39 |
| Base, `9958579d`, clean | yes | 288.61 | 508.66 | 1,616 | 6, 49, 87, 114 | 878 | 39 |
| This branch | yes | 292.43 | 490.84 | 1,527 | 6, 49, 87, 114 | 878 | 39 |

- The base itself is 88 s and 151 CPU-s above wave 1. Main has grown since `8ff632fa`, and the host was loaded, so CPUs 2 and 3 were shared. Only the pair taken together compares the change.
- Within the pair, the CPU fell by 17.8 CPU-s and the wall rose by 3.8 s, with one sample each, so both are within this host's noise. The go call `-run ^TestLive[A-O] ./internal/front/render` fell from 110.0 to 86.4 CPU-s, the history check's saving. The linemap go call without `TestLineComponents` rose from 143.5 to 154.4 CPU-s. Inside it, `TestEachRowIsDrawn`, whose code did not change, went from 58.7 to 67.5 s, which is noise of the same size.
- No engine count changed: this slice adds Node tests to processes that already run, and no browser or page.

## Projection

- **Map:** every route of every looprail is now held with no page in 3.9 CPU-s, including the shared leaf reached by both routes. In the old jsdom walk, the per-key presses and their redraws on every nested route cost 26 to 38 of `TestLineComponents`' 113 to 151 CPU-s, measured locally with the press block removed. Replacing them with the matrix plus one press sequence per distinct file is the saving wave 4 can take. The two-CPU go call is 82 CPU-s, so the projected saving is about 20 CPU-s there.
- **Controls:** the jsdom suite is a few seconds, so the gain is coverage rather than time. Its control placement, modal, focus and post body checks stay as the small integration test.
- **History:** in the pair, the indexed fake took about 24 CPU-s off the two-CPU go call that runs the history check. The journey's large fixture, its cap and the check that ties paging to the shown truncation notice ("3 older changes not shown", "Older changes may not be shown") stay in `live-state-history.ts`.

## Recommendation: go, for the pattern, not for the target alone

- **Go:** migrate these features' remaining journeys in wave 4 with this shape. The decision goes in a pure transition with typed actions and explicit history, scroll, focus, modal and post effects. Reads and effects stay in small adapters. The transition is tested with no window, against hand-written outcomes. It needs no bundler and no module system. It is one more namespace script of the page, added to `linemap/page.go`'s list or picked up as a `live-*-model.js`.
- **Conditions:** remove an old assertion only once a new test rejects every fault it rejected. From the tables above, the matrix must cover Escape while a dialog is open before the Chromium Escape check can shrink. Keep one browser integration per group for real focus, the Theme dialog, reduced motion, both host locations of the controls, and pagination tied to the shown truncation notice.
- **Not enough alone:** this slice saves tens of CPU-seconds of a check that spends about 490 CPU-s on today's two CPUs, against a budget of 10. The browser floor and the per-process start-up costs that wave 1 measured still rule out five seconds without waves 3 and 5. Nothing found here widens the refactor beyond what #1978 plans.
- **Gaps:** one two-CPU sample per tree, on a busy host, and no CI sample. Painting is not measured apart from the jsdom page. `check web` holds only the Node side of the fault table; the old journeys' side is `nix/dev/web_faults.py`, which no check runs. The two-CPU pair predates `TestTheNodeTestsRejectTheirFaults`, which adds about 5 CPU-s to the render package.
