# The Expert shell's transitions without a page

This page reports task 4D of wave 4, [#1998](https://github.com/SkyG-Org/LoopRail/issues/1998), in the bounded scope a person chose for it. It finishes the control and history slices of [#1988](state-transitions.md) for the run's title, its Outputs, the live page's Store and the Ask Operator badge. It also replaces the two document events the Line's rows used only among their own scripts. Faults show which old tests and which replacements reject each decision, before and after the duplicates were retired.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine). The faults ran against this change's tree, and against its test files as they were at `4efbfea0`, where the branch began. The two-CPU pairs ran against `7799adf7`, the origin/main the branch merged. Other sessions shared the host throughout.

## What moved

Each model takes a state and one typed action, or what a paint sees, and gives the next state and the effects its adapter carries out. It holds no element. The adapter keeps the elements, hears the clicks and keys, and calls the model.

| Group | Decisions (production) | Adapter | New tests, no window |
| --- | --- | --- | --- |
| Title | `ts/expert/shell/live-retitle-model.ts`, `looprail.retitleModel.step` and `view`. Actions: `open`, `cancel`, `submit`, `reply`, `shown`. Effects: the title to post, and the value to put in the field, with the focus | `live-retitle.ts` `act`. It keeps the header whose field is open, the one element the state points to | `live-retitle-model.test.ts`: refusal, the title posted once, a stale reply, the same title that posts nothing, and the field that closes once the title is no longer offered |
| Outputs | `ts/expert/shell/live-outputs-model.ts`, `looprail.outputsModel.step`, `sub`, `agentTexts` and `agentSaid`. Effects: draw again, close quietly, queue to open by itself | `live-outputs.ts` `paint`, through the shell's `looprail.modal` and its queue | `live-outputs-model.test.ts`: run completion, no-op paints, stale outputs, one open per page, and which output renders as Markdown |
| Core | `ts/expert/core/live.ts`, `Store`, unchanged | None changed | `live.test.ts`: record retention and order, a reconnect after a gap, the latch that the page saw the run go, and a state view that changed nothing |
| Badge | `ts/common/live-opctl.ts`, `unread` and `firstSeen`, unchanged | None changed | `live-opctl.test.ts`, as it was |
| Rows | `looprail.live.onRows`, `rowsChanged`, `onRowsDrawn` and `rowsDrawn`, in `live.ts` | `line/live-rows.ts`, `live-runs.ts`, `live-nodes.ts`, `live-io.ts`, `shell/live-operator.ts` and `state/live-state-line.ts` | `live.test.ts`: each change and each draw reach their listeners in the order they registered |

The Simple page carries `live-outputs-model.js` right before `live-outputs.js`, as `simpleScripts` in `render/design.go` lists it.

### The events

- `looprail-rows` and `looprail-rows-drawn` were plain document events that only the Line's scripts sent and heard. No check and no other feature listened to them. They are now the typed subscriptions above, and no document event is sent for them.
- The same scripts hear a change, in the order they registered, as they heard the event. The replacement saves no paint: it takes the coordination off the document, so a test drives it with no window.
- Every other internal event has a consumer outside its feature, and stays. The checks hear `looprail-state-open`, `looprail-state-trace` and `looprail-card-shown`. The trail hears `looprail-moved`, and the notes, the trail and the requests hear `looprail-update`, `looprail-line-drawn` and `looprail-navigation`.

### Not in this change

A person bounded the scope. The presentation of the state view, the state line, the Line, the page, the detail and the operator view stays in their jsdom and Chromium checks. Moving it into model tests, and retiring their duplicates, is a follow-up.

## Which tests catch which faults

The faults are the 18 of `looprail/internal/front/render/testdata/faults.json` in the groups `title`, `outputs`, `core`, `badge` and `rows`. They follow the format and the outcomes of [state-transitions.md](state-transitions.md#which-tests-catch-which-faults). `TestTheNodeTestsRejectTheirFaults` holds the Node tests to every fault in `looprail-dev check web`.

Two runs of `nix/dev/web_faults.py run` give the tables, every control passing in each. A blank cell is a test the fault does not name.

- **After**, `data/shell-transitions/faults.json`: the committed tree, with the Git tree ids of `looprail/`, `a2a19cd442b4`, and of `nix/dev/`, `fae219359ed5`.
- **Before**, `data/shell-transitions/faults-before.json`: the same tree with five test files taken from `4efbfea0`, the ones this change retired assertions from. They are `retitle.component.ts`, `outputs.component.ts`, `opctl.component.ts`, `render/testdata/checks/live-records.ts` and `live-state.ts`, and the tree of `looprail/` is `46349e63457e`.
  - It ran the 16 faults of the first four groups with `web_faults.py run OUT --faults data/shell-transitions/faults-before-spec.json`.
  - That file differs from `faults.json` only in the assertions the old tests fail on, as they were before.

### How a page test holds wiring and not a decision

A page test that checks a decision's result catches a fault in the decision, as its Node test does, so the two hold it twice. Where the page still owns the wiring, its test now reads the expected result from the page's own model and checks that the page shows it. A fault in the model then changes both sides alike, and only the Node test fails.

- `opctl.component.ts` checks that the badge shows what `looprail.opctl.unread` counts of the control's marks and the stored mark, at each of its four steps.
- `retitle.component.ts` checks, after the refusal, that the reply reached the field and that the field and its note show what `looprail.retitleModel.view` makes of the field's state. The state is read through `looprail.retitle.held()`.
- `live-records.ts` counts the calls of its summary among the records `live.js` handed on, not among those the check fed. Its check of `records()` after a thousand records asks that the newest comes last, not that 50 are kept.

### Title

Old test: `retitle.component.ts`, run by `TestLiveComponents/shell`.

| Fault | live-retitle-model.test | TestLiveComponents/shell, before | after |
| --- | --- | --- | --- |
| A refusal closes the field (refused edit) | ✓ | ✓ | ✗ |
| The title shown now posts again (no-op update) | ✓ | ✓ | ✗ |
| Enter while a title is sent posts it again (missing busy guard) | ✓ | ✗ | ✗ |
| A reply to another title is taken (stale reply) | ✓ | ✗ | ✗ |

### Outputs

Old tests: `outputs.component.ts`, run by `TestLiveComponents/shell`, and `render/testdata/checks/live-outputs.ts`, run by `TestLiveOutputs` in Chromium, which missed every fault in both runs.

| Fault | live-outputs-model.test | TestLiveComponents/shell, before | after |
| --- | --- | --- | --- |
| The outputs show while the run goes | ✓ | ✗ | ✗ |
| A paint that sees the same outputs draws them again (no-op update) | ✓ | ✗ | ✗ |
| The modal queues to open by itself again once its outputs change | ✓ | ✓ | ✗ |
| A page opened on a run already over opens the modal by itself | ✓ | ✓ | ✗ |

### Core

Old tests: `render/testdata/checks/live-records.ts` (`TestLiveRecords`), `live-core.ts` (`TestLiveCore`) and `live-state.ts` (`TestLiveState`) in jsdom, `live-state-view.ts` (`TestLiveStateView`) in Chromium, and `TestLiveComponents/shell`. `TestLiveCore` and `TestLiveStateView` missed every fault in both runs, so they are left out below.

| Fault | live.test | TestLiveRecords, before | after | TestLiveComponents/shell, before | after | TestLiveState, before | after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A record heard again is handed on again (stale records) | ✓ | ✓ | ✗ |  |  |  |  |
| The page holds twice RECORDS records | ✓ | ✓ | ✗ |  |  |  |  |
| A reconnect that shares records with the page begins its records again (disconnection) | ✓ | ✗ | ✗ |  |  |  |  |
| A record event is not handed on (broken stream wiring) | ✓ | ✓ | ✓ |  |  |  |  |
| A run that starts and ends before a step came is not watched (run completion) | ✓ |  |  | ✗ | ✗ |  |  |
| A state view the page held is handed on again (no-op update) | ✓ |  |  |  |  | ✓ | ✗ |

`live-records.ts` checks `records()` and `since()`, the two the other scripts read, as before. Neither check catches a fault of the Store's decisions: `records()` is checked against the records handed on, and `since()` after a gap, where the reconnect fault changes nothing.

### Badge

Old test: `op/opctl.component.ts`, run by `TestLiveComponents/op`.

| Fault | live-opctl.test | TestLiveComponents/op, before | after |
| --- | --- | --- | --- |
| The update the browser saw counts as new (incorrect badge count) | ✓ | ✓ | ✗ |
| A browser that never opened the operator counts no new update in the backlog | ✓ | ✓ | ✗ |

### Rows

Old tests: `TestLiveRows`, `TestLiveLoops` and `TestLiveStateOnTheLine` in jsdom, and `TestLiveStateOnTheLineInTheBrowser` in Chromium. None of them changed, so only the after run holds them.

| Fault | live.test | TestLiveRows | TestLiveLoops | TestLiveStateOnTheLine | TestLiveStateOnTheLineInTheBrowser |
| --- | --- | --- | --- | --- | --- |
| A change of the rows reaches no script that draws on them (broken subscription) | ✓ | ✓ | ✓ | ✗ |  |
| Rows drawn anew reach no script that adds to them (broken subscription) | ✓ |  |  | ✗ | ✗ |

### What the old tests catch

- The new tests catch all 18 faults. Before the retirements the old tests caught 10 of the 16 faults of the first four groups. Nine of them are now the Node tests' alone, and the tenth is the broken stream wiring of a record event, below.
- After, the old tests catch 2 faults and miss 16. The 2 are the broken stream wiring of a record event and of a change of the rows. Each stops what the page draws, so the stream-to-page journeys the task keeps fail on it.
  - `TestLiveRecords` fails on `the records were handed on as`.
  - `TestLiveRows` and `TestLiveLoops` fail on waits of their own that run out: `timed out waiting for the earlier run`, and `timed out waiting for loop 1 open`.

## The assertions retired

| Old assertion | Its fault, caught before | Replacement |
| --- | --- | --- |
| `retitle.component.ts`: the same title posts nothing and closes the field | The title shown now posts again | `live-retitle-model.test.ts`: `the title it shows now posts nothing…` |
| `retitle.component.ts`: an empty title posts as empty, and the field closes once it is taken | None of the faults | The same test, and `Enter posts the title trimmed, once…` |
| `retitle.component.ts`: a refusal keeps the field open and shows its reason | A refusal closes the field | `live-retitle-model.test.ts`: `a refusal keeps the field open with its reason…`. The page shows what the view makes of the state |
| `outputs.component.ts`: the case `a run that starts and ends with no paint between still opens the modal by itself`, one window | None of the faults | `live.test.ts`: `the page sees the run end only once a message said it was not done…`, and `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |
| `outputs.component.ts`: with outputs again, the modal does not open by itself a second time | The modal queues to open by itself again | `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |
| `outputs.component.ts`: a page opened on a run already over opens no modal and queues none | A page opened on a run already over opens the modal by itself | The same test |
| `live-records.ts`: the snapshot handed on its records, a record repainted nothing, and a reconnect handed on only what it had not | Stale records | `live.test.ts`: the record, reconnect and snapshot tests |
| `live-records.ts`: the script and `records()` hold at most 50 records | The page holds twice RECORDS records | `live.test.ts`: `the page holds the newest records…` |
| `live-state.ts`: a snapshot of the views held told no listener | A state view the page held is handed on again | `live.test.ts`: `a state view the page already held…` |
| `opctl.component.ts`: the badge reads `1 new`, then hides, then shows | Both badge faults | `live-opctl.test.ts`. The page shows what `looprail.opctl` counts |

What stays only in a page: the pencil's place and icon, the keys and clicks that open and close the field, its focus and the post's body. The Outputs button in both run bars stays too, with the modal's dialog, Copy, Copy all, masking and the shell's queue. So do the records' and the rows' stream-to-page wiring, `records()`, `since()`, and the badge's wiring and storage.

## What it costs

Five pairs of `pinned-2cpu` warm first attempts of `looprail-dev check web` were taken with `nix/dev/web_baseline.py sample`, base and branch alternating, each pair started by the other side from the pair before. The base ran from a detached worktree of `7799adf7`, and the branch from this checkout after every change to `looprail/` and `nix/dev/`. Each tree's test binaries were compiled once before. Every sample passed with no retry, and each is `data/shell-transitions/<id>.json`, with its `tree`.

CPUs 2 and 3 are not the check's alone: another session's work on them stretches every step at once. So each sample also gives the CPU of the go calls this change cannot touch, `sitegen`, `web/simple`, `linemap`, `progress` and `browsertest`. It is 113.7 to 117.6 CPU-s in six samples, the quiet ones, and 124.7 to 143.5 in the other four. The loads are those `environment.json` recorded as each sample began.

| Pair | Tree | Sample | Load | Wall s | CPU s | Untouched calls, CPU s | render's calls, CPU s | memory.peak MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | Wave 1, `8ff632fa`, median of 5 | | 4 to 33 | 200.62 | 357.4 | | | 1,579 |
| 1 | Base | `20270101T100219` | 18.93 | 138.29 | 234.01 | 116.1 | 107.2 | 1,327 |
| 1 | Branch | `20270101T100438` | 8.96 | 161.26 | 271.29 | 143.5 | 109.8 | 1,376 |
| 2 | Branch | `20270101T100725` | 37.66 | 156.42 | 258.44 | 125.0 | 122.6 | 1,323 |
| 2 | Base | `20270101T101002` | 13.73 | 149.03 | 244.35 | 116.6 | 110.9 | 1,316 |
| 3 | Base | `20270101T101235` | 10.12 | 141.53 | 240.24 | 117.6 | 111.9 | 1,423 |
| 3 | Branch | `20270101T101457` | 9.87 | 141.54 | 239.93 | 113.9 | 113.6 | 1,409 |
| 4 | Branch | `20270101T101735` | 7.53 | 277.89 | 268.43 | 131.5 | 126.0 | 1,349 |
| 4 | Base | `20270101T102213` | 11.43 | 170.19 | 241.21 | 113.7 | 114.0 | 1,443 |
| 5 | Base | `20270101T102520` | 7.39 | 275.89 | 263.80 | 124.7 | 123.8 | 1,382 |
| 5 | Branch | `20270101T102956` | 11.11 | 172.92 | 244.69 | 114.8 | 117.0 | 1,344 |

- Pair 3 is the one pair whose two samples were both quiet, at one load, 10.12 and 9.87. Its wall times are 141.53 and 141.54 s, and its CPU 240.24 and 239.93 CPU-s.
- Over the quiet samples, the base's four took 138.29 to 170.19 s and 234.01 to 244.35 CPU-s, and the branch's two 141.54 and 172.92 s and 239.93 and 244.69 CPU-s.
- render's calls, which hold every test this change added or retired, took 107.2 to 114.0 CPU-s in the base's quiet samples and 113.6 and 117.0 in the branch's. That is about 2 to 6 CPU-s more, of which the 18 fault checks are about 2, as [below](#the-suites-this-change-touched).
- Against wave 1, both trees take about 50 to 60 s and 115 CPU-s less in their quiet samples, from the waves merged before this one. This change moves neither by more than the host's noise.
- The contended samples, the four whose untouched calls took 124.7 CPU-s or more, were three of the branch's and one of the base's. One of each side took about 276 s.

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | go | Compile | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median | 6, 49, 87, 114 | 876 | 39 | 76 | 18 | 14 | 22 | 11 | 12 | 23 |
| Base, 5 samples | 6, 49, 87, 114 | 875 to 878 | 39 | 89 to 106 | 15 to 25 | 15 to 17 | 7 to 14 | 12 to 15 | 11 to 17 | 22 to 23 |
| Branch, 5 samples | 6, 49, 87, 114 | 874 to 878 | 39 | 98 to 119 | 15 to 20 | 15 to 16 | 8 to 9 | 12 to 14 | 10 to 15 | 23 |

- The browser's work, from the trace, is the same on every tree: no browser test was added or removed.
- The distinct counts come from polling the scope's processes, so they are lower bounds that drift with how long each process lives, as [state-transitions.md](state-transitions.md#the-engines-and-processes-the-check-starts) says. The branch's 18 more fault checks each start a Node process, which is most of its higher Node count.

### The suites this change touched

The CPU seconds of each Node run, user and system, from the trace of the six quiet samples:

| Test | Base, 4 samples | Branch, 2 samples |
| --- | --- | --- |
| `TestLiveComponents/shell` | 2.69 to 3.03 | 2.74, 2.80 |
| `TestLiveComponents/op` | 3.06 to 3.37 | 3.37, 3.52 |
| `TestLiveRecords` | 0.65 to 0.72 | 0.68, 0.65 |
| `TestLiveState` | 0.78 to 0.92 | 0.78, 0.80 |
| `TestLiveStateOnTheLine` | 1.06 to 1.18 | 1.04, 1.18 |

- `TestLiveComponents/shell` lost one window, the retired Outputs case. The others keep their journeys and lose only assertions in them. Each suite's branch samples lie within 0.2 CPU-s of the base's range.
- `TestTheNodeTestsRejectTheirFaults` starts one Node process a fault, outside the trace. Before the merge of origin/main it was timed alone on CPUs 2 and 3 with `GOMAXPROCS=2`, three times a tree. 18 faults took 4.1 to 4.2 CPU-s and 36 took 6.1 to 6.2, so this change's 18 cost about 2 CPU-s.

In all, the change saves no measurable time and adds about 2 CPU-s of fault checks. What it changes is where each decision is held: the Node tests alone catch every fault of a decision. The page tests fail only on the stream wiring they are there to hold.
