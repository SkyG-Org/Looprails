# The trail's decisions without the page

This page reports task 4C of [#1982](https://github.com/SkyG-Org/LoopRail/issues/1982), [#1997](https://github.com/SkyG-Org/LoopRail/issues/1997), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). It moves what the trail, its keys, its flat view, its links to the margin notes and the notes decide into models the page calls, holds them with Node tests that need no window, and boots each jsdom journey of those groups once instead of twice.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine). The faults and the targeted timings ran from base revision `485888b5`, the whole check's final samples from `b0b429ee`, once the rest of wave 4 had merged. Other sessions shared the host through the day.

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

Samples of `looprail-dev check web` taken with `nix/dev/web_baseline.py sample pinned-2cpu warm`, each a first attempt, alternating change and base. Each started after a minute with no other `web-baseline-*` scope and a load under 12, and a watcher saw no other scope during any of them.

### Three pairs on main with wave 4

The base is `b0b429ee`, origin/main with the rest of wave 4 merged. It was put in place by taking this change off as one patch, so each sample records the merge with changes. One warm-up a side came first and is left out. The host's load peaked at 6.5 to 7.9 during the samples.

| Sample | Side | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- | --- |
| `20270101T110839` | Change | 142.66 | 246.49 | 1,461 |
| `20270101T111205` | Base | 147.04 | 252.03 | 1,486 |
| `20270101T111538` | Change | 140.84 | 244.39 | 1,441 |
| `20270101T111903` | Base | 145.83 | 251.63 | 1,419 |
| `20270101T112241` | Change | 141.80 | 244.52 | 1,330 |
| `20270101T112606` | Base | 147.39 | 253.77 | 1,350 |

| Measure, three a side | Wave 1, `8ff632fa`, 5 samples | Base: median [min–max] | Change | Difference of medians |
| --- | --- | --- | --- | --- |
| Wall s | 200.62 [196.97–203.95] | 147.04 [145.83–147.39] | 141.80 [140.84–142.66] | −5.2, no overlap |
| CPU s | 357.4 [354.4–359.4] | 252.03 [251.63–253.77] | 244.52 [244.39–246.49] | −7.5, no overlap |
| memory.peak MiB | 1,579 | 1,419 [1,350–1,486] | 1,441 [1,330–1,461] | None shown |

Wave 1's figures are of another tree and day. Waves 3 and 4 together brought the check from about 200 s to 147, so the base of the same session measures this change, not wave 1.

| Step, CPU s | Base | Change | Difference |
| --- | --- | --- | --- |
| `-run ^TestLive[A-O] ./internal/front/render`, `TestLiveComponents` among it | 69.5, 72.3, 71.5 | 62.8, 60.2, 62.3 | −9.2 in median, no overlap |
| Its `TestLiveComponents/core`, keys and trail, in the trace | 15.1 | 8.7 | −6.4 |
| Its `TestLiveComponents/trail`, flat and link, in the trace | 4.0 | 2.3 | −1.7 |
| `-skip ^TestLive[A-O] ./internal/front/render`, the unit tests and the fault checks | 45.8, 45.5, 46.9 | 48.4, 48.1, 48.0 | +2.3, the 17 fault checks |
| `-skip ^TestLineComponents$ ./internal/front/linemap`, untouched | 62.7, 66.3, 63.0 | 66.6, 66.0, 65.9 | +3.0, the ranges overlapping |
| Every other step, untouched | 66.9, 65.9, 66.0 | 65.7, 66.5, 66.2 | None shown |

| Processes | Wave 1, median (range) | Base | Change |
| --- | --- | --- | --- |
| Launches, contexts, tabs, loads | 6, 49, 87, 114 | 6, 49, 87, 114 | 6, 49, 87, 114 |
| Protocol calls | 876 | 876, 875, 876 | 880, 877, 877 |
| Node runs of the harness | 39 | 39 | 39 |
| jsdom windows of these groups | 8 | 8 | 4 |
| Node, distinct | 76 (71 to 77) | 108, 112, 111 | 118, 118, 117 |
| Chromium browsers, distinct | 18 (16 to 20) | 17, 18, 18 | 16, 14, 16 |
| Peak processes at once | 23 (22 to 23) | 23, 23, 25 | 22, 25, 23 |

- The trace's counts are exact. The change starts no other browser, context, tab or load, and no other Node run of the harness: the jsdom windows fall from 8 to 4 in the same one Node process an area.
- **Processes that rise.** Distinct Node processes rise by 6 to 10, as each of the 17 new faults runs in a Node process of its own, as every fault of `TestTheNodeTestsRejectTheirFaults` does. Polling counts them as a lower bound, as [state-transitions.md](state-transitions.md#the-engines-and-processes-the-check-starts) says. They cost 2.3 CPU-s, a quarter of what the fewer boots save.
- Against wave 1, every count but distinct Node processes is the same or lower. The Node count rose from wave 1's 76 to the base's 108 to 112 with waves 2 to 4's fault checks and batches, before this change.
- The stretch targets of under 5 s and 10 CPU-s are not approached.

### Two pairs on the wave 3 tree

An earlier round, on `485888b5` with this change as it was then, took two pairs on a busy host, as `data/trail-decisions/samples/` holds. The change took 199.3 and 216.1 s and 346.8 and 375.4 CPU-s, and the base 231.3 and 223.8 s and 408.5 and 396.8. The step holding `TestLiveComponents` fell 5.5 to 13.8 CPU-s there too. Most of the rest was the host's: the untouched line map's `TestLineComponents` step took 35 CPU-s more in both base samples, and 71.5 to 74.6 either way run apart.

## Run it

From the root of a checkout, in `nix develop`:

- The Node tests and the fault checks: `go test -count=1 -run 'TestPageModulesInNode|TestTheNodeTestsRejectTheirFaults' ./internal/front/render` in `looprail/`.
- The old journeys: the same with `LOOPRAIL_BROWSER_REPLAY=trail,keys,flat,link` and `-run '^TestLiveComponents$|^TestLive(Trail|Keys|Flat|Link|Notes)$'`.
- The fault tables: `python3 nix/dev/web_faults.py run OUT ID...` with and without that replay, then `web_faults.py table OUT`.
- A sample: `python3 nix/dev/web_baseline.py sample pinned-2cpu warm DIR`, once no other `web-baseline-*` scope runs, then `web_baseline.py publish DIR DEST`.
