# The Expert page's requests: typed actions in place of page journeys

This page reports task 4B of [#1982](https://github.com/SkyG-Org/LoopRail/issues/1982), [#1996](https://github.com/SkyG-Org/LoopRail/issues/1996), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). It follows [the decisions of #1981](build-once.md): tsc 7 and Node stay, the artifacts are built once, and a duplicate journey goes only once each of its assertions has an owner that rejects the same fault.

It moves the decisions of the request modal, the failure modal, Release… and Fail…, the offer to update the files, the review of a new run, a question's answer and a form's grids into the pure models beside their scripts. Each takes one typed action to the next state and the effects its script carries out. Node tests drive them with replies they give themselves, with no page, no clock and no fixture. It removes the two suites of page journeys whose assertions all have another owner.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), while other sessions and a VM ran on the host. Every figure says how it was measured and how often.

## What moved

Each model reads no document. Its script reads the events, calls `step`, and carries out the effects: the post, with a token its reply must carry, the words in the foot, the busy mark, the toast, the focus and the move to the next request.

| Model and transition | What it owns | Adapter |
| --- | --- | --- |
| `requests/live-requests-model.ts`, `desk()` and `step(d, a)`: `typed`, `press`, `submit`, `reply`, `closed`, `left` | A question's draft, the refusal it showed, the requests closed, each answer on its way with its token, and Ask's and Confirm's answers, through `submit`. `handoff` and `route` pick the next request and how the modal moves to it. `taken` and `refusal` read every desk's replies | `live-requests.ts` `act`, and `submit` for `live-ask.ts` and `live-confirm.ts` |
| `requests/live-failure-model.ts`, `desk()` and `step(d, a)` | The box of Feedback and Ask and its text, the fix as edited, and the answers on their way. A failure that closes before its reply still toasts | `live-failure.ts` `run` |
| `requests/live-signal-model.ts`, `start()`, `step(s, a)` and `view(s)` | Release… and Fail…: one post, with the trimmed message, and no reply taken but the one awaited | `live-signal.ts` `act` |
| `confirm/live-migrate-model.ts`, `desk()` and `step(d, a)` | The offer seen, the dialog shut, the answer on its way and what it chose, which holds from the press, so a run that ends at the offer says you cancelled it | `live-migrate.ts` |
| `confirm/live-confirm-model.ts`, `kept()`, `keep(k, a)` and `draft(shown, k, answers)` | The review's edits and errors, across a refusal, a close and a redraw | `live-confirm.ts` |
| `requests/live-ask-model.ts`, `kept()`, `keep(k, a)` and `taking(before, after)` | What a question's controls held, its errors and its message, and that a proposal that comes or changes is drawn alone, with what was entered kept | `live-ask.ts` |
| `requests/live-grid-model.ts`, `edit(spec, sheet, a)` | A grid's edits: a cell typed or picked, an item added or removed, a column added or removed, a block pasted, Add from list | `live-grid.ts` `apply` |

`live-answer.ts` keeps what the scripts share to draw, and no longer posts.

## Fewer page boots

`TestLiveComponents/requests` and `/confirm` each run their area's component files in one Node process, and each case boots a live page in jsdom. The two `ship.component.ts` suites repeated cases of the others, so they went: the requests suite boots 4 pages fewer, and the confirm suite 2.

| Case removed | Where its assertions are held |
| --- | --- |
| `requests/ship.component.ts`: a refused reply belongs to its question and keeps its draft | The refusal, the draft after a reopen and the busy modal: `requests.component.ts`, "a question opens by itself…". A second Ctrl+Enter while the answer is on its way: moved into that case. A refusal arriving once another question is open: `live-requests-model.test.ts`, the stale reply |
| The same file: agent choices and form fields survive a refusal and reopening | `ask.component.ts`, "a choice keeps its pick and its refusal across a close…" and "a form draws a control per field…", with the same payloads |
| The same file: human answers follow display order and reject empty text | `ask.component.ts`, "a human step's typed question…" and "an empty text answer sends nothing…" |
| The same file: Start over declines the checkpoint, a late success leaves the next question open | `requests.component.ts`, "a checkpoint, a mismatch, the operator queue…" and "while an answer is on its way Esc closes the modal…", which asserts the late reply leaves the second question open |
| `confirm/ship.component.ts`: review validates edits and preserves them after refusal | `confirm.component.ts`, "each section opens in place…", "a refusal that names no field…" and "a busy review closes on Esc…". Start pressed twice: `live-requests-model.test.ts`, the Ask or Confirm answer that goes once. The edits after a redraw: `live-confirm-model.test.ts` |
| The same file: required and structured inputs validate and preserve the submitted JSON | `confirm.component.ts`, "an object or an array input is entered in the JSON editor…" |

Six runs of each suite alone, alternating, on CPUs 2 and 3 with `GOMAXPROCS=2`, from a test binary built outside the checkout, at a load of 9 to 10. The base is this change's scripts with the removed files put back. `data/request-flows/suites.json` holds each run.

| Suite | Tree | Wall s, median (range) | CPU s, median (range) | Node processes |
| --- | --- | --- | --- | --- |
| `requests` | Base | 7.05 (6.29 to 7.38) | 5.35 (5.24 to 5.48) | 1 |
| | This change | 6.45 (6.03 to 6.86) | 4.64 (4.51 to 5.01) | 1 |
| `confirm` | Base | 3.64 (3.00 to 3.75) | 2.71 (2.65 to 2.83) | 1 |
| | This change | 2.94 (2.40 to 3.35) | 2.24 (2.13 to 2.44) | 1 |

The two suites save about 1.2 CPU-s together. Every change run is below every base run in CPU.

## Which tests catch which faults

The 18 faults of the groups `requests`, `failure`, `signal`, `migrate` and `drafts` are in `render/testdata/faults.json`. `looprail-dev check web` holds the Node tests to each of them in `TestTheNodeTestsRejectTheirFaults`. `nix/dev/web_faults.py run` ran each one alone against the Node test it names and the old component suite. Its output is `data/request-flows/faults.json`, from the tree `aeb14881` with this change, whose `looprail/` is Git tree `d91c38f230ac` and whose `nix/dev/` is `90598c1cfe16`. Every control passed.

### requests

| Fault | live-requests-model.test | TestLiveComponents/requests |
| --- | --- | --- |
| A refused answer forgets what every question's box held (lost draft) | ✓ | ✗ |
| A Submit of Ask or Confirm while its answer is on its way posts again (duplicate submission) | ✓ | ✗ |
| A reply with an older token is taken (stale reply) | ✓ | ✗ |
| The modal moves on to a request the person closed (stale handoff) | ✓ | ✓ |
| A request that closes while its answer is on its way closes the modal instead of moving on (stale handoff) | ✓ | ✗ |
| A press while an answer is on its way posts again (duplicate submission) | ✓ | ✓ |

### failure

| Fault | live-failure-model.test | TestLiveComponents/requests |
| --- | --- | --- |
| A refused answer to a failure forgets the box and its text (lost draft) | ✓ | ✗ |
| The late reply to a failure that closed first says nothing (stale handoff) | ✓ | ✓ |

### signal

| Fault | live-signal-model.test | TestLiveComponents/requests |
| --- | --- | --- |
| Fail… posts the message as typed, untrimmed (wrong payload) | ✓ | ✓ |
| A reply to an older signal speaks in the modal (stale reply) | ✓ | ✗ |

### migrate

| Fault | live-migrate-model.test | TestLiveComponents/confirm |
| --- | --- | --- |
| Cancel does not hold its choice, so a run that ends at the offer does not say you cancelled it (migration cancellation) | ✓ | ✓ |
| A refusal of an older answer to the offer gives the buttons back (stale reply) | ✓ | ✗ |

### drafts

| Fault | New test | ✓ | TestLiveComponents |
| --- | --- | --- | --- |
| A refusal of Start forgets the edits of the review (lost draft) | live-confirm-model.test | ✓ | `/confirm` ✗ |
| A message shown forgets what a question's controls held (lost draft) | live-ask-model.test | ✓ | `/requests` ✗ |
| A review drawn again shows the run's text, not the edits kept (lost draft) | live-confirm-model.test | ✓ | `/confirm` ✗ |
| A proposal that comes while a person answers is not drawn (proposal edits) | live-ask-model.test | ✓ | `/requests` ✓ |
| A refusal of an Ask or Confirm answer drops the errors by field the run named (wrong payload) | live-requests-model.test | ✓ | `/requests` ✓ |
| Removing the only item of a grid leaves it no row to type in (lost draft) | live-grid-model.test | ✓ | `/requests` ✗ |

- In every group, one fault or more is rejected by both the new and the old tests.
- Where the old suite survives, it never reached the state the fault breaks: a draft only matters once the parts are drawn again, a stale reply needs one answer overtaking another, and a lost row needs the last item removed. Only the new tests hold those.
- The `requests` group's duplicate press was caught by the removed `ship.component.ts`. It is now caught by the assertion moved into `requests.component.ts`.

## The cost of the fault checks

Each fault starts one Node process in `TestTheNodeTestsRejectTheirFaults`, and this change adds 18. Two rounds of the test alone ran on CPUs 2 and 3 at a load of 4 to 7, against the base `989479d0`. The base took 3.41 and 3.84 CPU-s with 18 Node processes, and this change 5.45 and 5.62 CPU-s with 36: about 2 CPU-s and 1.2 s of wall time more. `TestPageModulesInNode` did not change: 1.36 to 1.48 CPU-s against 1.37 and 1.38. `data/request-flows/parts.json` holds those runs, and two later rounds at loads of 8 to 48, which are contended and read for nothing here.

Net of the two suites' saving, the change costs about 0.8 CPU-s more in `check web`, and buys the 11 faults only the new tests reject.

## The whole check on two CPUs

First attempts of `looprail-dev check web`, `pinned-2cpu` and `warm`, by `ts_toolchain.py sample pinned-2cpu warm tsc`. The base is `origin/main` at `7799adf7`. The change was applied and taken off as one patch between samples, as [build-once.md](build-once.md#run-it) does. Every sample passed with no retry. `data/request-flows/samples.json` holds each one, with its load when it started.

| Sample | Tree | Load, 1 min | Wall s | CPU s | Compile processes | Node, distinct |
| --- | --- | --- | --- | --- | --- | --- |
| `20270101T093013` | Change, warm-up | 7.9 | 295.08 | 289.49 | 37 | 122 |
| `20270101T093514` | Base, warm-up | 11.7 | 287.23 | 285.56 | 36 | 103 |
| `20270101T094008` | Change | 11.3 | 232.05 | 259.93 | 14 | 115 |
| `20270101T094405` | Base | 7.9 | 143.99 | 238.62 | 13 | 92 |
| `20270101T094636` | Change | 9.0 | 177.57 | 302.58 | 12 | 111 |
| `20270101T094939` | Base | 15.5 | 171.39 | 287.84 | 11 | 99 |
| `20270101T095233` | Change | 22.7 | 144.01 | 244.47 | 12 | 101 |
| Wave 1, `8ff632fa`, 5 samples, median (range) | | 4 to 33 | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 12 (11 to 13) | 76 (71 to 77) |

- Each sample ran 6 browser launches, 49 contexts, 87 tabs and 114 loads, and 39 Node runs of the harness, on both trees: this change moves no browser test.
- Past the warm-ups, the samples vary by 50 to 60 CPU-s within a tree at these loads, about 70 times the change's net cost measured apart, so they show no difference between the trees, and none is claimed.
- Against wave 1, both trees ran 55 to 119 CPU-s below wave 1's median. That is main's work since wave 1, and the host, not this change. Their wall times, 144 to 232 s, run from 57 s below wave 1's median to 31 s above it, as the load went.
- Past the warm-ups, the change's samples saw 101 to 115 distinct Node processes, and the base's 92 to 99: the 18 fault processes, short-lived, which polling catches only in part.

## What stays in a browser

These tests still need Chromium, and this task removes none of them.

| Test | What needs the browser |
| --- | --- |
| `TestLiveRequests`, `testdata/checks/requests.ts` | The page inert behind the modal, focus back on Esc, the feet in view, the slim failure row, the output at its end, the Tab trap and the contrast in both themes, at 390×844 and 1440×1000 |
| `TestLiveAsk`, `testdata/checks/ask.ts` | The native value viewer over the request modal, which Esc closes alone |
| `TestLiveConfirm`, `testdata/checks/confirm.ts` | The page inert, the foot in view with every section open, the body that scrolls on a phone, and focus back on Esc |
| `TestSimpleComponents` and `TestTheExpertModalsAnswerTheRunOnThePage` in `internal/front/web/simple` | The same scripts on the Simple page |

## What stays unmeasured

- CI, and a cold `GOCACHE`.
- The whole check on a quiet host: every sample above ran at a load of 8 to 23.
