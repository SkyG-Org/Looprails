# The Expert shell's transitions without a page

This page reports task 4D of wave 4, [#1998](https://github.com/SkyG-Org/LoopRail/issues/1998). It finishes the control and history slices of [#1988](state-transitions.md) for the run's title, its Outputs, the live page's Store and the Ask Operator badge. Each group's decisions now run with no window, under Node tests. Faults show that the old tests and their replacements reject them, and that the retired assertions are held again.

It was measured on 1 January 2027 on the host of [the baseline](report.md#the-machine), from base revision `4efbfea0`, with this change not yet committed. Other sessions shared the host throughout, so wall times are noisy and CPU seconds less so.

## What moved

Each model takes a state and one typed action, or what a paint sees, and gives the next state and the effects its adapter carries out. It holds no element. The adapter keeps the elements, hears the clicks and keys, and calls the model.

| Group | Decisions (production) | Adapter | New tests, no window |
| --- | --- | --- | --- |
| Title | `ts/expert/shell/live-retitle-model.ts`, `looprail.retitleModel.step` and `view`. Actions: `open`, `cancel`, `submit`, `reply`, `shown`. Effects: the title to post, and the value to put in the field, with the focus | `live-retitle.ts` `act`. It keeps the header whose field is open, the one element the state points to | `live-retitle-model.test.ts`: refusal, the title posted once, a stale reply, the same title that posts nothing, and the field that closes once the title is no longer offered |
| Outputs | `ts/expert/shell/live-outputs-model.ts`, `looprail.outputsModel.step`, `sub`, `agentTexts` and `agentSaid`. Effects: draw again, close quietly, queue to open by itself | `live-outputs.ts` `paint`, through the shell's `looprail.modal` and its queue | `live-outputs-model.test.ts`: run completion, no-op paints, stale outputs, one open per page, and which output renders as Markdown |
| Core | `ts/expert/core/live.ts`, `Store`, as it was | None changed | `live.test.ts`: record retention and order, a reconnect after a gap, the latch that the page saw the run go, and a state view that changed nothing |
| Badge | `ts/common/live-opctl.ts`, `unread` and `firstSeen`, as they were | None changed | `live-opctl.test.ts`, as it was |

The Simple page carries `live-outputs-model.js` right before `live-outputs.js`, as `simpleScripts` in `render/design.go` lists it.

### What did not move

- No internal document event was replaced. `looprail-moved`, `looprail-update` and the Line's events each have listeners in the trail, the notes and the Line. No measurement here ties their cost to a test, so they stay as they are.
- The state view and the Line's presentation did not change. The state's paging transition, with its faults, is [#1988's](state-transitions.md#history-paging).
- The operator's view, `op/`, draws from `looprail.opModel`, which its own tests already hold. Only the badge's count is held by faults here.

## Which tests catch which faults

The faults are the 16 of `looprail/internal/front/render/testdata/faults.json` in the groups `title`, `outputs`, `core` and `badge`. They follow the format and the outcomes of [state-transitions.md](state-transitions.md#which-tests-catch-which-faults). `TestTheNodeTestsRejectTheirFaults` holds the Node tests to every fault in `looprail-dev check web`.

The tables are `nix/dev/web_faults.py run`'s output, `data/shell-transitions/faults.json`, with every control passing. A blank cell is a test the fault does not name.

### Title

Old test: `retitle.component.ts`, run by `TestLiveComponents/shell`.

| Fault | live-retitle-model.test | TestLiveComponents/shell |
| --- | --- | --- |
| A refusal closes the field (refused edit) | ✓ | ✓ |
| The title shown now posts again (no-op update) | ✓ | ✗ |
| Enter while a title is sent posts it again (missing busy guard) | ✓ | ✗ |
| A reply to another title is taken (stale reply) | ✓ | ✗ |

### Outputs

Old tests: `outputs.component.ts`, run by `TestLiveComponents/shell`, and `render/testdata/checks/live-outputs.ts`, run by `TestLiveOutputs` in Chromium.

| Fault | live-outputs-model.test | TestLiveComponents/shell | TestLiveOutputs |
| --- | --- | --- | --- |
| The outputs show while the run goes | ✓ | ✗ | ✗ |
| A paint that sees the same outputs draws them again (no-op update) | ✓ | ✗ | ✗ |
| The modal queues to open by itself again once its outputs change | ✓ | ✗ | ✗ |
| A page opened on a run already over opens the modal by itself | ✓ | ✓ | ✗ |

### Core

Old tests: `render/testdata/checks/live-records.ts` (`TestLiveRecords`), `live-core.ts` (`TestLiveCore`), `live-state.ts` (`TestLiveState`), `live-state-view.ts` (`TestLiveStateView`), all in jsdom but the last, and `TestLiveComponents/shell`.

| Fault | live.test | TestLiveRecords | TestLiveCore | TestLiveComponents/shell | TestLiveState | TestLiveStateView |
| --- | --- | --- | --- | --- | --- | --- |
| A record heard again is handed on again (stale records) | ✓ | ✓ | ✗ |  |  |  |
| The page holds twice RECORDS records | ✓ | ✓ | ✗ |  |  |  |
| A reconnect that shares records with the page begins its records again (disconnection) | ✓ | ✗ | ✗ |  |  |  |
| A record event is not handed on (broken stream wiring) | ✓ | ✓ | ✗ |  |  |  |
| A run that starts and ends before a step came is not watched (run completion) | ✓ |  |  | ✗ |  |  |
| A state view the page held is handed on again (no-op update) | ✓ |  |  |  | ✓ | ✗ |

### Badge

Old test: `op/opctl.component.ts`, run by `TestLiveComponents/op`.

| Fault | live-opctl.test | TestLiveComponents/op |
| --- | --- | --- |
| The update the browser saw counts as new (incorrect badge count) | ✓ | ✓ |
| A browser that never opened the operator counts no new update in the backlog | ✓ | ✓ |

## The assertions retired

`data/shell-transitions/faults-before.json` ran the title and outputs faults, and the run-completion fault, with `retitle.component.ts` and `outputs.component.ts` as they were at `4efbfea0`. Its other outcomes match the tables above.

| Fault | Old suite, before | Old suite, after | New test |
| --- | --- | --- | --- |
| The title shown now posts again | Caught: `the title or its pencil opens a field…` fails on `Expected values to be strictly deep-equal:` | ✗ | ✓ |
| The modal queues to open by itself again once its outputs change | Caught: `the Outputs modal shows, copies and masks…` fails on `Expected values to be strictly equal:` | ✗ | ✓ |
| A run that starts and ends before a step came is not watched | ✗ | ✗ | ✓ |

These are the two catches of the old file that are not in the table above. `faults-before.json` marks them invalid, since `faults.json` names the assertions of the suite as it is now.

What was retired, and what holds it now:

| Old assertion | Replacement |
| --- | --- |
| `retitle.component.ts`: the same title posts nothing and closes the field | `live-retitle-model.test.ts`: `the title it shows now posts nothing…` |
| `retitle.component.ts`: an empty title posts as empty, and the field closes once it is taken | The same test, and `Enter posts the title trimmed, once…` |
| `outputs.component.ts`: the case `a run that starts and ends with no paint between still opens the modal by itself`, one window | `live.test.ts`: `the page sees the run end only once a message said it was not done…`, and `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |
| `outputs.component.ts`: with outputs again, the modal does not open by itself a second time | `live-outputs-model.test.ts`: `the modal queues to open by itself once per page…` |

What stays only in a page: the pencil's place and icon, the keys and clicks that open and close the field, its focus and the post's body. The Outputs button's place in both run bars, the modal's dialog, Copy, Copy all, masking and the shell's queue stay too, as do the tab's text with the title.

## What it costs

- The four new and extended Node test files take about 0.1 s each in `web_faults.py`'s controls, in the pure batch's one process.
- `TestLiveComponents/shell` took 2.6 and 2.3 s in the two controls after the retired case, and 2.4 s in the one before. One jsdom window less is within that noise.
- The slice saves no measured time. It adds detection, as the tables show: of the 16 faults, 8 pass every old test that runs them.

### The whole check on two CPUs

One `pinned-2cpu` warm first attempt of `looprail-dev check web` was taken with `nix/dev/web_baseline.py sample`, after every change but this page. It passed with no retry, at a one-minute load of 9.58 on 32 threads, as its `environment.json` recorded, which the published sample does not hold. The sample is `data/shell-transitions/20270101T020458-pinned-2cpu-warm.json`, with its `tree`.

| Tree | Wall s | CPU s | memory.peak MiB |
| --- | --- | --- | --- |
| Wave 1, `8ff632fa`, 5 samples | 200.62 (196.97 to 203.95) | 357.4 (354.4 to 359.4) | 1,579 |
| This change, 1 sample | 290.05 | 391.03 | 1,708 |

| Tree | Launches, contexts, tabs, loads | Protocol calls | Node runs of the harness | Node, distinct | Chromium browsers, distinct | Test binaries | tsc | go | Compile | Peak processes at once |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1, median | 6, 49, 87, 114 | 876 | 39 | 76 | 18 | 14 | 22 | 11 | 12 | 23 |
| This change | 6, 49, 87, 114 | 874 | 39 | 95 | 22 | 15 | 12 | 12 | 44 | 23 |

- The browser's work, from the trace, is the same as wave 1's: no browser test was added or removed.
- The distinct counts come from polling the scope's processes, so they are lower bounds that drift with how long each process lives and how warm `GOCACHE` is, as [state-transitions.md](state-transitions.md#the-engines-and-processes-the-check-starts) says.
- The check now starts 34 fault checks, one Node process each, from `render`'s test binary, outside the harness's count. Wave 1 had none, #1988 added 18 and this change 16.
- The rise in wall and CPU is not this change's to claim either way. The host was loaded, as for [#1988's pairs](state-transitions.md#the-whole-check-on-two-cpus), and one sample with no matched base cannot be set against wave 1.
