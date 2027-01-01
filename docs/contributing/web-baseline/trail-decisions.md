# The trail's decisions without the page

This page reports task 4C of [#1982](https://github.com/SkyG-Org/LoopRail/issues/1982), [#1997](https://github.com/SkyG-Org/LoopRail/issues/1997), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). It moves what the trail, its keys, its flat view, its links to the margin notes and the notes decide into models the page calls, holds them with Node tests that need no window, and boots each jsdom journey of those groups once instead of twice.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), from base revision `485888b5`. Other sessions shared the host, and two of them took their own two-CPU samples on the same CPUs through the day.

## What moved

Each model reads no document and keeps no state. The page's script reads the events and the page, asks the model, and does what it answers.

| Decision | Model (production) | Adapter | New tests, no window |
| --- | --- | --- | --- |
| The keys: `press`, the chords of gg and za, `motion` and `target`, where j, k, gg, G, [ and ] move the selection | `ts/expert/trail/live-trail-model.ts`, `looprail.trailModel` | `live-trail-keys.ts` `key`; `live-trail.ts` `go`, `step` and `move` | `live-trail-walk.test.ts`, on a fake clock |
| The search's walk: `walk`, `begin`, `seek`, `asking` and `took`, the pages n and N ask and the replies kept, a reply to an older search dropped | The same | `live-trail-keys.ts` `run`, `ask`, `next` and `clear` | The same, against a fake server that pages as the server does and answers when the test says |
| The selection and the body: `pickOf`, `nearBy`, `inSight`, `scrolled`, `atEnd` and `paused`, follow-live over scrolls | The same | `live-trail.ts` `selOf`, `near`, `inSight`, `scrolled` and `draw` | The same |
| The bounds: `PER`, `STEP`, `BUDGET`, `KIDS`, `PAGE`, `HOLD`, `CAP` and `wants` | The same | `live-trail.ts` `frame` and its fetches | The same, with records heard twice and out of order |
| The rules a width changes: `reopen`, a phone's sheet raised from its peek bar, and `wide`, 640 px of panel for every column | The same | `live-trail-keys.ts` `openPanel`; `live-trail-flat.ts` `fit` and `opened` | The same, at 390 and at 1440 |
| The links: `nearest`, `lit`, `marked`, `tapped`, `heard` and `moved`, what lights, what the selection marks and the phone's pin | `ts/expert/trail/live-link-model.ts`, `looprail.linkModel` | `live-link.ts` | `live-link-model.test.ts`, as sequences of taps, selections and sheet moves |
| The notes: `keyOf` and `loopOf`, the key and the run a note stands for | `ts/expert/notes/live-notes-model.ts` | `live-notes.ts` `node` and `loopOf` | `live-notes-model.test.ts` |

What stays in Chromium is unchanged: real scrolling, sticky headers, the drag, the view over a reload, hit targets and the keys' wiring to focus, in `TestLiveTrail`, `TestLiveKeys`, `TestLiveFlat`, `TestLiveLink` and `TestLiveNotes`.

## The boots each group saves

Before, `TestLiveComponents` booted each of the four scenarios at 390 and at 1440. Now each boots once, at the width whose code covers the other's. A replay of the group, `LOOPRAIL_BROWSER_REPLAY=<group>`, boots both again, by `widths` in `ts/dom.ts`, for parity.

| Group | Its width now, and why | Boots | CPU-s, one process a case, locally |
| --- | --- | --- | --- |
| keys | 390: a phone adds the sheet, and drops nothing | 2 → 1 | 4.2 + 4.3 → 3.9 to 4.2 |
| trail | 390: a phone adds the sheet and the peek bar | 2 → 1 | 4.9 + 4.9 → 4.7 to 5.0 |
| flat | 1440: jsdom lays out no panel, so it is narrow at either width; `wide` is the Node test's | 2 → 1 | 2.1 + 2.1 → 1.9 to 2.1 |
| link | 390: the phone's tap, then what a desktop checks, which no width changes | 2 → 1 | 0.9 + 1.0 → 1.1 to 1.3 |

- The base is one run a case; the change, three. Each process holds about 0.3 CPU-s of Node's start.
- As `TestLiveComponents` runs them, one Node process an area, three runs a side: `core`, keys and trail, fell from 17.4 to 17.6 CPU-s and 10.6 to 10.8 s to 8.7 to 8.9 CPU-s and 5.3 to 5.6 s. `trail`, flat and link, fell from 4.3 to 4.5 CPU-s to 2.55 to 2.58.
- On CPUs 2 and 3, with `GOMAXPROCS=2` and `CI=true`, four alternating pairs of the render test binary: `TestLiveComponents/(core|trail|notes)` took 25.8 to 30.2 s and 21.6 to 23.0 CPU-s on the base, and 14.2 to 17.4 s and 12.1 to 13.3 CPU-s with the change.
- The 17 faults below add a Node process each to `TestTheNodeTestsRejectTheirFaults`. With 16 of them it took 5.9 to 6.2 CPU-s, against 4.1 to 4.5 on the base, three runs a side. The pure batch holds the new tests at no measurable cost, about 1.6 CPU-s either way.
- **No state leaks between cases.** Each case boots a window of its own. The pure batch fails on a global left behind, and `TestThePureTestsHoldInAnyOrder` runs it reversed; both pass.

## Which tests reject which faults

The faults are the `keys`, `trail`, `flat`, `link` and `notes` groups of `looprail/internal/front/render/testdata/faults.json`. `check web` holds the Node tests to each through `TestTheNodeTestsRejectTheirFaults`, as [state-transitions.md](state-transitions.md#which-tests-catch-which-faults) says, with its marks.

`nix/dev/web_faults.py run` put each in its source alone, twice. With `LOOPRAIL_BROWSER_REPLAY=trail,keys,flat,link`, the old journeys ran: each jsdom scenario at both widths, and Chromium with every assertion, as before. Without it, the tests ran as `check web` runs them. Both runs are in `data/trail-decisions/`: `replay-*.json` and `check-*.json`.

| Column | Test |
| --- | --- |
| New: Node test | The file the fault names, in `TestTheNodeTestsRejectTheirFaults` |
| New: jsdom, one width | `TestLiveComponents/core` for keys and trail, `/trail` for flat and link, `/notes` for the notes, with no replay |
| Old: jsdom, both widths | The same under the replay; for the notes, `/notes` and `/trail`, whose link scenario reads the notes |
| Old: Chromium replay | `TestLiveKeys`, `TestLiveTrail`, `TestLiveFlat`, `TestLiveLink` or `TestLiveNotes`, under the replay |
| Chromium in `check web` | The same with no replay: what it keeps, the browser's part |

### keys

| Fault | New: Node test | New: jsdom, one width | Old: jsdom, both widths | Old: Chromium replay | Chromium in `check web` |
| --- | --- | --- | --- | --- | --- |
| ] moves to the previous episode (reversed movement) | ✓ | ✓ | ✓ | ✓ | ✗ |
| n past the matches held skips the first of the page it asked (wrong row bounds) | ✓ | ✓ | ✓ | ✓ | ✓ |
| A reply to an older search is taken (stale reply) | ✓ | ✗ | ✗ | ✗ | ✗ |
| ] has the motion of [ (the act mapped to the wrong motion) | ✓ | ✓ | ✓ | ✓ | ✗ |

### trail

| Fault | New: Node test | New: jsdom, one width | Old: jsdom, both widths | Old: Chromium replay | Chromium in `check web` |
| --- | --- | --- | --- | --- | --- |
| The trail draws 600 rows, not 300 (row bounds) | ✓ | ✓ | ✓ | ✓ | ✗ |
| A click on a row selects its header (stale selection) | ✓ | ✓ | ✓ | ✓ | ✗ |
| Scrolling down, not up, pauses follow-live | ✓ | ✗ | ✗ | ✓ | ✓ |

### flat

| Fault | New: Node test | New: jsdom, one width | Old: jsdom, both widths | Old: Chromium replay | Chromium in `check web` |
| --- | --- | --- | --- | --- | --- |
| A panel of 400 px shows every column (the width rule) | ✓ | ✗ | ✗ | ✓ | ✓ |
| The flat view opens a selected header's row, not the selected row | ✓ | ✓ | ✓ | ✓ | ✓ |

### link

| Fault | New: Node test | New: jsdom, one width | Old: jsdom, both widths | Old: Chromium replay | Chromium in `check web` |
| --- | --- | --- | --- | --- | --- |
| A node folded away lights no note above it | ✓ | ✓ | ✓ | ✓ | ✗ |
| A tap on a phone pins nothing to the peek bar | ✓ | ✓ | ✓ | ✓ | ✗ |
| A header marks the summary of another run (incorrect note scope) | ✓ | ✓ | ✓ | ✓ | ✗ |

### notes

| Fault | New: Node test | New: jsdom, one width | Old: jsdom, both widths | Old: Chromium replay | Chromium in `check web` |
| --- | --- | --- | --- | --- | --- |
| A note of many keys scopes to the first it holds, not to the subtree of all (incorrect note scope) | ✓ | ✗ | ✗ ✗ | ✗ | ✗ |
| A fold stands for the first item it hides, not for what it rolls up | ✓ | ✗ | ✗ ✗ | ✗ | ✗ |
| A note whose node shows no run stands for the first, not the step’s latest | ✓ | ✗ | ✗ ✗ | ✗ | ✗ |
| The notes are off until a stored choice turns them on | ✓ | ✓ | ✓ ✓ | ✓ | ✓ |
| A settled node's summary line names the run after its own (incorrect note scope) | ✓ | ✓ | ✓ ✓ | ✗ | ✗ |

- In every group, each fault an old test rejects is rejected by a new test too, and by what `check web` runs now.
- Four faults no old test rejects: a stale search reply, which no journey answers out of turn, and three notes rules no journey reaches, a many-key note's scope, a fold of one item and a node that shows no run of a step run twice.
- Follow-live paused by scrolling and the 640 px rule need a layout, so of the old tests only Chromium rejects them, and it still does in `check web`.
- The data faults Chromium rejected only under the replay are the ones the one-width jsdom boot and the Node tests reject now.

## The whole check on two CPUs

Samples of `looprail-dev check web` taken with `nix/dev/web_baseline.py sample pinned-2cpu warm`, each a first attempt, alternating base and change. The base is `485888b5`'s `looprail/` and `nix/`, put in place by taking the change off as one patch, so each sample records `c32ae240` with changes.

| Sample | Side | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- | --- |
| `20270101T095504` | Change | 199.3 | 346.8 | 1,612 |
| `20270101T095828` | Base | 231.3 | 408.5 | 1,590 |
| `20270101T103400` | Base | 223.8 | 396.8 | 1,639 |
| `20270101T104221` | Change | 216.1 | 375.4 | 1,610 |
| Wave 1, `8ff632fa`, 5 samples | | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 |

- **What was left out.** A base warm-up, which compiled its binaries, and four samples that another scope overlapped on CPUs 2 and 3. Each kept sample started after a minute with no other scope and a load under 12. No other scope was seen during the last two, though the host's load rose to 32 and 35 during them. Another one started in the last second of `095828`.
- **Against wave 1.** The change's two samples took 199.3 and 216.1 s and 346.8 and 375.4 CPU-s, against wave 1's 200.62 s and 357.4 CPU-s. Their base took 223.8 and 231.3 s and 396.8 and 408.5 CPU-s the same morning. So the host ran slower than on wave 1's day, and only a base of the same session can be compared with the change.
- **The host's share.** The base's samples took 34 to 35 CPU-s more than the change's in the line map's `TestLineComponents` step, which the change does not touch. Run apart, twice a side on CPUs 2 and 3, it took 71.5 to 73.1 CPU-s on the base and 71.9 to 74.6 with the change. That gap is the host's load, not the change, and no whole-check difference is credited to it.

| Step, CPU s | Base | Change |
| --- | --- | --- |
| `-run ^TestLive[A-O] ./internal/front/render`, `TestLiveComponents` among it | 76.7, 67.0 | 62.9, 61.5 |
| `-skip ^TestLive[A-O] ./internal/front/render`, the unit tests and the fault checks | 49.8, 41.1 | 43.9, 41.3 |
| `-run ^TestLineComponents$ ./internal/front/linemap`, untouched | 110.6, 108.8 | 75.5, 74.6 |
| `-skip ^TestLineComponents$ ./internal/front/linemap`, untouched | 102.6, 103.6 | 97.6, 125.5 |
| `./sitegen/...`, untouched | 40.4, 40.7 | 38.1, 38.6 |

| Processes | Wave 1, median (range) | Base | Change |
| --- | --- | --- | --- |
| Launches, contexts, tabs, loads | 6, 49, 87, 114 | 6, 49, 87, 114 | 6, 49, 87, 114 |
| Protocol calls | 876 | 877, 878 | 877, 875 |
| Node runs of the harness | 39 | 39 | 39 |
| Node, distinct | 76 (71 to 77) | 74, 73 | 84, 83 |
| Chromium browsers, distinct | 18 (16 to 20) | 21, 19 | 16, 17 |
| Test binaries, go, compile, tsc | 14, 11, 12, 22 | 15, 16, 14, 18 and 15, 17, 12, 21 | 15, 16, 15, 20 and 18, 17, 13, 20 |
| Peak processes at once | 23 (22 to 23) | 23, 23 | 23, 24 |

- The browser trace is exact: the change starts no other browser, context, tab or load. The jsdom windows `TestLiveComponents` boots for these groups fall from 8 to 4, in the same Node processes, which the harness counts once an area.
- The distinct counts are lower bounds from polling, as [state-transitions.md](state-transitions.md#the-engines-and-processes-the-check-starts) says. The change's ten more Node processes are the 17 fault checks, less the processes polling misses.
- **What is credited.** What holds in both pairs: the step that holds `TestLiveComponents` falls 5.5 to 13.8 CPU-s, as the targeted pairs above measure about 10. The fault checks cost about 2 CPU-s more. The whole check's wall and CPU fell in both pairs, but by more than these, with the host's share above.
- **Thin evidence.** Two pairs, on a shared host. The stretch targets of under 5 s and 10 CPU-s are not approached.

## Run it

From the root of a checkout, in `nix develop`:

- The Node tests and the fault checks: `go test -count=1 -run 'TestPageModulesInNode|TestTheNodeTestsRejectTheirFaults' ./internal/front/render` in `looprail/`.
- The old journeys: the same with `LOOPRAIL_BROWSER_REPLAY=trail,keys,flat,link` and `-run '^TestLiveComponents$|^TestLive(Trail|Keys|Flat|Link|Notes)$'`.
- The fault tables: `python3 nix/dev/web_faults.py run OUT ID...` with and without that replay, then `web_faults.py table OUT`.
- A sample: `python3 nix/dev/web_baseline.py sample pinned-2cpu warm DIR`, once no other `web-baseline-*` scope runs, then `web_baseline.py publish DIR DEST`.
