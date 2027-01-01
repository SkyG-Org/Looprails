# The web check's baseline

This folder measures `looprail-dev check web` on a stated revision: how long it takes from entry to exit, what CPU and memory it uses, and which run, test, browser page or Node process pays for it. It also holds the ledger of every assertion group the check runs. It measures the check and changes none of it; [one-browser.md](one-browser.md) records the wave that changed how the check runs.

The [results](report.md) describe the check at the revision they name, wave 1's baseline, with its ten runs; one-browser.md gives the three it runs now. The [ledger](ledger.md) describes the check at its samples', with what changed since. [The line map's models](../../../looprail/internal/front/ts/linemap/line/README.md) give #1995's line-map costs against that baseline.

| File | Holds |
| --- | --- |
| [report.md](report.md) | The results: the whole check, each run of `checks.web`, the critical path, the browser floor and what stays unmeasured |
| [ledger.md](ledger.md) | What the columns of `ledger.tsv` mean, and the missing controls and overlaps it flags |
| [toolchain.md](toolchain.md) | The trial of TypeScript compilers on the whole check, and its decision |
| [state-transitions.md](state-transitions.md) | Wave 2's slice of #1988: the map's, the run controls' and the history's transitions moved out of the page, which tests catch which faults, the large-history timings, two two-CPU pairs against the base, and what the slice saves, measured apart from estimated |
| [decision.md](decision.md) | Wave 2's go/no-go against #1978's target: the check's two-CPU budget by step and by kind of process, what each part could save at most, and the decision |
| [shell-transitions.md](shell-transitions.md) | Task 4D of #1998, in its bounded scope: the title and Outputs models, the rows' events made subscriptions, and the Store's and badge's Node tests. Which old and new tests catch each fault, before and after the retirements, and five two-CPU pairs against the base and wave 1 |
| [build-once.md](build-once.md) | Task 3A of #1981: what is built once, what makes a product stale, the artifact interface, the unit tests' two batches, and four rounds of alternating two-CPU samples against the base |
| [simple-decisions.md](simple-decisions.md) | Task 4E of #1999: the Simple page's and the chips' decisions moved out of the page, the page boots saved, the site's typed tests and shared builds, the CLI's boots kept, which tests catch which faults, two-CPU pairs, and wave 5's browser inventory |
| `data/simple-decisions/faults-new.json`, `faults-old.json` | What `web_faults.py run` wrote for [simple-decisions.md](simple-decisions.md)'s fault table: the new tests on this change's test files, and the old ones on the base's, with the replay groups on |
| `data/simple-decisions/site-faults-new.json`, `site-faults-old.json` | The same for the site's and the CLI's faults, the old run with the base's `sitetest/testdata/node/` in place |
| `data/simple-decisions/samples.json` | [simple-decisions.md](simple-decisions.md)'s two-CPU samples, base and change, the warm-ups marked, each with its load, wall, CPU, memory, browser counts and distinct processes, and the first draft's under `draft` |
| [request-flows.md](request-flows.md) | Task 4B of #1996: the Expert page's requests, failures, signals, offer, review, answers and grids moved into typed transitions, the two duplicate suites removed, which tests catch which faults, the suites and fault checks timed apart, and two-CPU samples |
| `data/request-flows/faults.json` | What `web_faults.py run` wrote for [request-flows.md](request-flows.md)'s fault table: its tree, the control, and for each fault the new Node test and the old component suite |
| `data/request-flows/suites.json`, `parts.json` | The component suites timed alone, base and change alternating, and the changed test steps timed alone, each run with its load |
| `data/request-flows/samples.json` | [request-flows.md](request-flows.md)'s two-CPU samples of the whole check, base and change, the warm-ups marked, each with its load, wall, CPU, browser counts and distinct processes |
| [one-browser.md](one-browser.md) | Task 5A of #1983, #2000: the check in one browser that `browserd` serves, its three runs, the tab pool and the looks that merged 16 loads. What keeps the tests apart, its teardown, the faults old and new tests reject, the tests it runs, and two-CPU samples against its base and wave 1 |
| `data/one-browser/` | Its data: `base/` and `change/`, the pairs' samples, `no-shuffle/` and `two-at-once/`, one trial each, `faults.json` and `looks-faults.json` with their specs, and `discovery.json`, the tests each side ran |
| [trail-decisions.md](trail-decisions.md) | Task 4C of #1982, #1997: the trail's, keys', flat view's, links' and notes' decisions moved out of the page, the boots saved, which old and new tests reject which faults, and alternating two-CPU pairs of the whole check against its base and wave 1 |
| `data/trail-decisions/` | Its data: `web_faults.py run`'s fault results, `replay-*.json` with the old journeys and `check-*.json` as `check web` runs, `samples-merged/`, the whole check's three pairs on `b0b429ee`, and `samples/`, its earlier two pairs |
| `data/state-transitions/<id>.json` | Those two pairs' four samples, base and branch, each with its `tree`. They record no load |
| `data/state-transitions/faults.json` | What `nix/dev/web_faults.py run` wrote for the fault tables: its tree, with the Git tree ids of `looprail/` and `nix/dev/` it ran, and its load, the control, and for each fault and test the outcome, why, the exit, the time, the line its catch matched and each failing test's first lines |
| `data/shell-transitions/faults.json`, `faults-before.json`, `faults-before-spec.json` | What `web_faults.py run` wrote for [shell-transitions.md](shell-transitions.md): the 18 faults of the title, Outputs, core, badge and rows groups against the committed tree, and 16 of them against its retired test files as they were, with the faults file that names their assertions then |
| `data/shell-transitions/<id>.json` | Its five pairs' ten `pinned-2cpu` warm samples, base and branch, each with its `tree`. Their loads are in the page, as `environment.json` recorded them |
| `data/state-transitions/faults-order.json` | What `web_faults.py order` wrote: three history faults run in order, each alone and in reverse, and whether every outcome was the same |
| `data/state-transitions/budget.json` | What `web_faults.py budget` wrote for [decision.md](decision.md): five two-CPU warm samples of the check at `763cea6f`, their steps, Node runs and tsc calls, the fault checks and lint measured apart, and each sample's CPU split so its rows add up to its total |
| `data/state-transitions/split/<id>.json` | What `web_faults.py split` wrote: three two-CPU runs of the check, each process's name, parent and CPU, read every 20 ms, and the scope's total |
| `ledger.tsv` | One row per Go test, component suite, page-module unit test, check script, visual row and replay group |
| `data/samples/<id>.json` | One sample each: the scope's CPU and memory, every go call, the go test events and the browser and Node trace. These predate `tree`, below, so they do not record their revision |
| `data/summary.json` | The distributions `web_baseline.py summary` computes from the samples |
| `data/probe/<id>.json`, `data/probe.json` | Three two-CPU warm samples taken with the storage probe, and their distributions: what each load read and left in storage, and what the stand-in, the converter, the trace and the probe cost. Each sample's `tree` is its revision, whether its tree held changes, and when it started |
| `data/probe-cost.json` | What `TestProbeCost` measured the probe's calls cost, each over a thousand in a row, and its `tree` |
| `data/one-tab.json` | Whether `TestEachRowIsDrawnInOneTab`, and each of its rows, passed with every load in one tab, and the revision and tree it ran |
| `data/floor-<profile>.json` | Each round of `TestBrowserFloor` |
| `data/ci-web.json` | The `check web` jobs of the last main-checks runs on main: their revision, runner, step times and test lines |
| `data/toolchain.json` | What `nix/dev/ts_toolchain.py` measured for [toolchain.md](toolchain.md): each part's distributions, each sample and its tsc calls, the slice and the faults. `ts_toolchain.py generation` reads `go generate`'s share from it |
| `data/build-once.json` | [build-once.md](build-once.md)'s samples, base and change, round by round, each with its tree, load, steps, processes and tsc calls, the warm-ups marked, and round 4's distributions |
| `data/build-once-samples/<id>.json` | Round 4's four change samples of [build-once.md](build-once.md), published whole with their go test events, from which `web_ledger.py` writes `ledger.tsv` |

## What it measures with

- `nix/dev/web_baseline.py` runs the check and reads what it used. Its doc comment lists its commands.
- `LOOPRAIL_WEB_TRACE`, read by `internal/front/render/browsertest`, names a folder where each test binary writes a line per browser launch, connection, context, tab, page load, teardown and Node run. `browserd` writes the shared browser's launch and teardown there too. A load line counts the protocol calls the harness sent; chromedp's own calls are left out. Unset, nothing is written.
- `LOOPRAIL_WEB_PROBE`, set with it, makes each tab run a probe that notes the storage keys its pages read before they set them, and those they set. A load line then lists those it read, those still set when the page reported, and the page's origin. The samples of `data/samples/` ran the trace alone.
- A binary's last trace line gives the wall time writing the trace took, and the probe's apart.
- `TestProbeCost`, in the same package, measures the probe's calls one kind at a time. `TestEachRowIsDrawnInOneTab`, in `internal/front/linemap`, loads every page of `TestEachRowIsDrawn` in one tab, history kept. Each runs only when its variable is set, so no check runs it.
- `TestBrowserFloor`, in the same package, measures the pinned Chromium alone, on real line map pages. It runs only when `LOOPRAIL_BROWSER_FLOOR` names its output file, so no check runs it.
- `nix/dev/web_ledger.py` writes `ledger.tsv` from the samples, the probe's samples, the one-tab run and the test sources.
- `nix/dev/web_faults.py` runs each fault of `render/testdata/faults.json` and `sitegen/sitetest/testdata/faults.json` alone against the tests it names. A site fault changes its file under the repository's root; a fault of a template or a Go source runs its Go tests alone. `LOOPRAIL_FAULT_KINDS`, of `node`, `new` and `old`, narrows the kinds of test a run runs.
  - It also sums the history check's CPU from a sample's trace, for [state-transitions.md](state-transitions.md). It also splits the check's two-CPU CPU by step, `budget`, and by every process's kind, `split`. Its doc comment lists its commands, and `web_faults_test.py`, which `tooling` runs, holds its outcomes, its putting back of each fault, its budget and its split.

## Profiles

Each sample runs in a systemd user scope of its own, so the scope's `cpu.stat` and `memory.peak` cover every process the check starts. `looprail-dev` runs with `LOOPRAIL_DEV_SRC` set to the checkout's own scripts, since it otherwise runs the main checkout's.

| Profile | CPUs | Memory | Environment |
| --- | --- | --- | --- |
| `local` | Every CPU of the host | No limit | As the dev shell sets it |
| `pinned-2cpu` | CPUs 2 and 3, two separate cores, by `taskset` | `MemoryMax=8G`, no swap | `GOMAXPROCS=2` and `CI=true`, as main-checks sets them |

The CI runner is a container with a two-CPU quota, an 8 GiB limit and `GOMAXPROCS=2`, as `.github/workflows/main-checks.yml` says. `data/ci-web.json` is the only evidence of it here; [report.md](report.md#ci) says what is missing.

| Cache | Means |
| --- | --- |
| `warm` | The user's `GOCACHE`, already filled by an earlier run of the same tree |
| `cold` | An empty `GOCACHE` of the sample's own, so `go generate` and every test binary compile from nothing |

Every sample is a first attempt with no cached test result, since the check runs `go test -count=1`. The check runs a failed check once more, so a sample whose stderr says it ran again counts as retried, not clean. The sample keeps the first failure from `.tmp/checks/web.flaky` or `web.failure`.

## Run it

From the root of a checkout, in `nix develop`, on a quiet machine:

```sh
cd looprail && go generate ./... && cd ..
python3 nix/dev/web_baseline.py env
for i in 1 2 3 4 5; do python3 nix/dev/web_baseline.py sample local warm .tmp/web-baseline; done
for i in 1 2 3 4 5; do python3 nix/dev/web_baseline.py sample local cold .tmp/web-baseline; done
for i in 1 2 3 4 5; do python3 nix/dev/web_baseline.py sample pinned-2cpu warm .tmp/web-baseline; done
for i in 1 2 3 4 5; do python3 nix/dev/web_baseline.py sample pinned-2cpu cold .tmp/web-baseline; done
python3 nix/dev/web_baseline.py floor local .tmp/web-baseline/floor-local.json 5
python3 nix/dev/web_baseline.py floor pinned-2cpu .tmp/web-baseline/floor-pinned-2cpu.json 5
python3 nix/dev/web_baseline.py publish .tmp/web-baseline docs/contributing/web-baseline/data/samples
python3 nix/dev/web_baseline.py summary docs/contributing/web-baseline/data/samples > docs/contributing/web-baseline/data/summary.json
for i in 1 2 3; do python3 nix/dev/web_baseline.py sample pinned-2cpu warm .tmp/web-baseline-probe --probe; done
python3 nix/dev/web_baseline.py probe-cost pinned-2cpu .tmp/probe-cost.json
python3 nix/dev/web_baseline.py one-tab pinned-2cpu .tmp/one-tab.json
python3 nix/dev/web_baseline.py publish .tmp/web-baseline-probe docs/contributing/web-baseline/data/probe
python3 nix/dev/web_baseline.py summary docs/contributing/web-baseline/data/probe > docs/contributing/web-baseline/data/probe.json
cp .tmp/probe-cost.json .tmp/one-tab.json docs/contributing/web-baseline/data/
python3 nix/dev/web_ledger.py docs/contributing/web-baseline/data/build-once-samples docs/contributing/web-baseline/ledger.tsv \
  docs/contributing/web-baseline/data/probe docs/contributing/web-baseline/data/one-tab.json
```

- A local sample takes about 40 s warm and 55 s cold, and a pinned one about 200 s warm and 240 s cold.
- Run the warm samples after one run of the same tree, so the build cache holds its test binaries.
- `--plain` after `sample` drops the go stand-in and the trace. On a shared host a plain sample and a traced one differ by more than the harness costs, so the traced samples measure the harness directly, as [What measuring costs](report.md#what-measuring-costs) says.

## How a sample is taken

- `sample` puts a stand-in for `go` first on `PATH`. It runs the real `go`, records each call's arguments, start, end and CPU with its children's, and turns `go test` into `go test -json`, writing the events to a file while the check reads the usual text.
- A call's CPU is the real `go`'s process tree, so it leaves out the stand-in. The stand-in records its own CPU apart, from its shell wrapper's start to its exit, and the size of the events it copied.
- `analyse` times test2json, the converter `go test -json` runs within the call, alone on the text of each call's events.
- `inner` runs the check inside the scope, then reads the scope's `cpu.stat` and `memory.peak` before it exits.
- A sampler outside the scope reads the scope's processes every quarter second: their count by kind, by their command line, and the sum of their resident memory.
- `publish` keeps in each sample, as `tree`, the revision and the tree's changes `sample` recorded as it started. `dirty` is true when `git status` lists a change to a tracked file; untracked files do not count. A sample to check against a commit needs a clean tree, so write each output outside the tree, such as in `.tmp/`, before you copy it in. `publish` writes nothing when a sample's `environment.json` lacks its tree.
- `probe-cost` records its tree as it starts and removes an older output first. It fails when `TestProbeCost` passes but writes nothing, as it does when it skips.
- `nix/dev/web_baseline_test.py` checks the trees `publish` and `probe-cost` write, and the `tooling` check runs it.
- `analyse` counts each go call's spans from the command's start. A package's first `start` event is when its test binary began, so the time before it is compiling and linking.

## Reading the numbers

- Wall time is from the scope's first process to its last, so it holds the dev shell's `nu`, the go stand-in and every child.
- CPU is the scope's `usage_usec`. A go call's CPU is that of its process tree once reaped, so the browser and Node of a test binary count in its call.
- `memory.peak` counts page cache the check wrote, such as compiled binaries and temp files. The sampled resident memory adds the pages processes share, such as Chromium's, once per process. Neither is the memory any one process held.
- The trace's wall times of loads and Node runs overlap: tests run side by side. Add them only to compare runs, not to get a part of the wall time.
- To compare a change, take the same profile and cache on the same machine, and compare the distributions, not single samples.
