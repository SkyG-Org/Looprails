# The Expert shell's transitions without a page

This page reports task 4D of wave 4, [#1998](https://github.com/SkyG-Org/LoopRail/issues/1998), in the bounded scope a person chose for it. It finishes the control and history slices of [#1988](state-transitions.md) for the run's title, its Outputs, the live page's Store and the Ask Operator badge. It also replaces the two document events the Line's rows used only among their own scripts. Faults show which old tests and which replacements reject each decision, before and after the duplicates were retired.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), against base revision `4efbfea0`. Other sessions shared the host throughout, so wall times are noisy and CPU seconds less so.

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

- **After**, `data/shell-transitions/faults.json`: the committed tree, with the Git tree ids of `looprail/`, `9e9b41b38f80`, and of `nix/dev/`, `4cdf492cb3b6`.
- **Before**, `data/shell-transitions/faults-before.json`: the same tree with five test files taken from `4efbfea0`, the ones this change retired assertions from. They are `retitle.component.ts`, `outputs.component.ts`, `opctl.component.ts`, `render/testdata/checks/live-records.ts` and `live-state.ts`, and the tree of `looprail/` is `c6814d687b90`.
  - It ran the 16 faults of the first four groups with `web_faults.py run OUT --faults data/shell-transitions/faults-before-spec.json`.
  - That file differs from `faults.json` only in the assertions the old tests fail on, as they were before.

### Title

Old test: `retitle.component.ts`, run by `TestLiveComponents/shell`.

| Fault | live-retitle-model.test | TestLiveComponents/shell, before | after |
| --- | --- | --- | --- |
| A refusal closes the field (refused edit) | ✓ | ✓ | ✓ |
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
| A page opened on a run already over opens the modal by itself | ✓ | ✓ | ✓ |

### Core

Old tests: `render/testdata/checks/live-records.ts` (`TestLiveRecords`), `live-core.ts` (`TestLiveCore`) and `live-state.ts` (`TestLiveState`) in jsdom, `live-state-view.ts` (`TestLiveStateView`) in Chromium, and `TestLiveComponents/shell`. `TestLiveCore` and `TestLiveStateView` missed every fault in both runs, so they are left out below.

| Fault | live.test | TestLiveRecords, before | after | TestLiveComponents/shell, before | after | TestLiveState, before | after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A record heard again is handed on again (stale records) | ✓ | ✓ | ✓ |  |  |  |  |
| The page holds twice RECORDS records | ✓ | ✓ | ✓ |  |  |  |  |
| A reconnect that shares records with the page begins its records again (disconnection) | ✓ | ✗ | ✗ |  |  |  |  |
| A record event is not handed on (broken stream wiring) | ✓ | ✓ | ✓ |  |  |  |  |
| A run that starts and ends before a step came is not watched (run completion) | ✓ |  |  | ✗ | ✗ |  |  |
| A state view the page held is handed on again (no-op update) | ✓ |  |  |  |  | ✓ | ✗ |

- Before, `TestLiveRecords` caught the stale records on `the reconnect handed on`, an assertion now retired. After, it still catches them, later, on `the summary is`, whose count of calls takes in a record handed on twice.
- `TestLiveRecords` catches the record cap on `the script holds`, and the broken stream wiring on `the records were handed on as`. Both assertions stay.

### Badge

Old test: `op/opctl.component.ts`, run by `TestLiveComponents/op`, which catches both faults before and after in its one case, which stays.

| Fault | live-opctl.test | TestLiveComponents/op, before | after |
| --- | --- | --- | --- |
| The update the browser saw counts as new (incorrect badge count) | ✓ | ✓ | ✓ |
| A browser that never opened the operator counts no new update in the backlog | ✓ | ✓ | ✓ |

### Rows

Old tests: `TestLiveRows`, `TestLiveLoops` and `TestLiveStateOnTheLine` in jsdom, and `TestLiveStateOnTheLineInTheBrowser` in Chromium. None of them changed, so only the after run holds them.

| Fault | live.test | TestLiveRows | TestLiveLoops | TestLiveStateOnTheLine | TestLiveStateOnTheLineInTheBrowser |
| --- | --- | --- | --- | --- | --- |
| A change of the rows reaches no script that draws on them (broken subscription) | ✓ | ✓ | ✓ | ✗ |  |
| Rows drawn anew reach no script that adds to them (broken subscription) | ✓ |  |  | ✗ | ✗ |

`TestLiveRows` and `TestLiveLoops` catch a broken change on a wait of their own that runs out: `timed out waiting for the earlier run`, and `timed out waiting for loop 1 open`.

### What the old tests catch

The new tests catch all 18 faults. The old tests, as they are now, catch 8 and miss 10. Before the retirements they caught 10 of the 16 faults of the first four groups. The two they no longer catch, the same title posting again and the modal queueing twice, are caught by the new tests.

## The assertions retired

| Old assertion | Its fault, caught before | Replacement |
| --- | --- | --- |
| `retitle.component.ts`: the same title posts nothing and closes the field | The title shown now posts again | `live-retitle-model.test.ts`: `the title it shows now posts nothing…` |
| `retitle.component.ts`: an empty title posts as empty, and the field closes once it is taken | None of the faults | The same test, and `Enter posts the title trimmed, once…` |
| `outputs.component.ts`: the case `a run that starts and ends with no paint between still opens the modal by itself`, one window | None of the faults | `live.test.ts`: `the page sees the run end only once a message said it was not done…`, and `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |
| `outputs.component.ts`: with outputs again, the modal does not open by itself a second time | The modal queues to open by itself again | `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |
| `live-records.ts`: the snapshot handed on its records, a record repainted nothing, `records()` holds them, a reconnect handed on only what it had not, and since after a gap | Stale records, which a later assertion still catches | `live.test.ts`: the record, reconnect and snapshot tests |
| `live-state.ts`: a snapshot of the views held told no listener | A state view the page held is handed on again | `live.test.ts`: `a state view the page already held…` |
| `opctl.component.ts`: back on the Line, the badge counts `1 new` again | None of the faults | `live-opctl.test.ts` |

What stays only in a page: the pencil's place and icon, the keys and clicks that open and close the field, its focus and the post's body. The Outputs button in both run bars stays too, with the modal's dialog, Copy, Copy all, masking and the shell's queue. So do the records' stream-to-page wiring, the badge's first count and its storage.

## What it costs

Two pairs of `pinned-2cpu` warm first attempts of `looprail-dev check web` were taken with `nix/dev/web_baseline.py sample`, base and branch alternating. Each tree's test binaries were compiled once before. The base ran from a detached worktree of `4efbfea0`, and the branch from this checkout after every change to `looprail/` and `nix/dev/`. Every sample passed with no retry, and each is `data/shell-transitions/<id>.json`, with its `tree`.

| Pair | Tree | Sample | One-minute load on 32 threads | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- | --- | --- | --- |
| | Wave 1, `8ff632fa`, 5 samples | | 4 to 33 | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 |
| 1 | Base, `4efbfea0` | `20270101T092253` | 51.36 | 207.95 | 353.66 | 1,596 |
| 1 | Branch | `20270101T092625` | 10.09 | 245.59 | 347.57 | 1,571 |
| 2 | Base, `4efbfea0` | `20270101T093034` | 8.37 | 364.75 | 370.84 | 1,575 |
| 2 | Branch | `20270101T093639` | 11.30 | 360.64 | 367.25 | 1,575 |

- The loads are those `environment.json` recorded as each sample began, which the published samples do not hold.
- Within each pair the branch took 6.1 and 3.6 CPU-s less. Its wall was 37.6 s more in one pair and 4.1 s less in the other. Wall swung 157 s between the two base samples of one tree, so it measures the host, not this change.
- Every CPU figure lies within 14 CPU-s of wave 1's median.

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | go | Compile | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median | 6, 49, 87, 114 | 876 | 39 | 76 | 18 | 14 | 22 | 11 | 12 | 23 |
| Base, pairs 1 and 2 | 6, 49, 87, 114 | 873, 876 | 39 | 73, 83 | 19, 25 | 15, 15 | 12, 9 | 14, 15 | 14, 15 | 23 |
| Branch, pairs 1 and 2 | 6, 49, 87, 114 | 877, 877 | 39 | 82, 98 | 17, 19 | 17, 15 | 10, 8 | 13, 14 | 12, 15 | 23 |

- The browser's work, from the trace, is the same on every tree: no browser test was added or removed.
- The distinct counts come from polling the scope's processes, so they are lower bounds that drift with how long each process lives, as [state-transitions.md](state-transitions.md#the-engines-and-processes-the-check-starts) says.

### The suites this change touched

The CPU seconds of each Node run, user and system, from each sample's trace:

| Test | Base, pair 1 | Base, pair 2 | Branch, pair 1 | Branch, pair 2 |
| --- | --- | --- | --- | --- |
| `TestLiveComponents/shell` | 3.50 | 3.30 | 2.64 | 2.96 |
| `TestLiveComponents/op` | 3.89 | 3.58 | 3.07 | 3.53 |
| `TestLiveRecords` | 0.76 | 0.69 | 0.67 | 0.74 |
| `TestLiveState` | 0.86 | 0.88 | 0.92 | 0.98 |
| `TestLiveStateOnTheLine` | 1.15 | 1.24 | 1.25 | 1.25 |

- `TestLiveComponents/shell` is the one suite that lost a window, the retired Outputs case. It took 0.86 and 0.34 CPU-s less in the two pairs.
- The other retirements take assertions out of journeys that still run, which saves no measurable time.
- `TestTheNodeTestsRejectTheirFaults` starts one Node process a fault, outside the trace. It was timed alone on CPUs 2 and 3 with `GOMAXPROCS=2`, three times a tree. The base's 18 faults took 4.4 to 4.7 s wall and 4.1 to 4.2 CPU-s, and the branch's 36 took 5.8 to 7.0 s and 6.1 to 6.2 CPU-s.

In all, the change adds about 2 CPU-s of fault checks and saves under 1 CPU-s of jsdom. What it adds is detection: 10 of its 18 faults pass every old test that runs them.
