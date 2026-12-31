# The wave 2 decision: the web check against its five-second target

This page decides wave 2 of [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978) for [#1980](https://github.com/SkyG-Org/LoopRail/issues/1980). It sets [the state transitions' slice](state-transitions.md) and [the toolchain trial](toolchain.md) against the target: where the check's time and CPU go on two CPUs, what each part could save at most, and the decision.

The target is #1978's for the complete uncached check: under 5.000 s of wall time and at most 10 CPU-s on two CPUs.

## Where the time and CPU go

`data/state-transitions/budget.json` holds five `pinned-2cpu` warm first attempts of `looprail-dev check web` at `763cea6f`, clean, taken on 31 December 2026 with `ts_toolchain.py sample pinned-2cpu warm tsc` at one-minute loads of 4.8 to 7.8. That revision holds this slice, its 18 fault checks among them. Every sample passed with no retry, in 200.1 to 200.8 s and 354.7 to 357.5 CPU-s, as wave 1's five did at `8ff632fa`, 200.6 s and 357.4 CPU-s.

- **The critical path.** On two CPUs the check runs its steps one after another, so its path is every step, as [the critical path](report.md#the-critical-path) says. Its wall time is the steps' walls plus about 0.5 s of the shell.
- **Each process counts once.** A step's CPU is its go call's process tree, so its tsc, Node and Chromium are in it. Within a step, tsc's CPU is the stand-in's record of each call, and Node's the trace's record of each run, each in the step it started in. Every page build, by its arguments, must start within go generate's call, or `budget` stops.
- **Measured apart.** Run 1's 18 fault checks and Biome's lint start no traced process, so `web_faults.py parts` ran each in render's test binary alone, five times on the same two CPUs. They are taken out of run 1's rest, not added to the total.
- **The rest** of a step is what neither record splits: Go's test binaries and their compiling, Chromium, and the site's build. The rows of each sample add up to its total. [Every process by kind](#every-process-by-kind) splits the rest.

The tables are the sample of median CPU, `20261231T010234`, with each row's range over all five. `python3 nix/dev/web_faults.py budget-table docs/contributing/web-baseline/data/state-transitions/budget.json` computes them again from the samples the file holds, and fails if they differ from the ones it records.

| Step, in order | Wall s | CPU s | tsc CPU s | Traced Node CPU s | Measured apart CPU s | The rest CPU s | CPU s, range |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `generate ./...` | 3.93 | 5.80 | 3.80 | 0.00 | – | 2.00 | 4.36 to 5.80 |
| `-run ^TestLive[A-O] ./internal/front/render` | 41.09 | 72.72 | 0.65 | 44.91 | – | 27.16 | 72.72 to 75.06 |
| `-skip ^TestLive[A-O] ./internal/front/render` | 26.90 | 46.58 | 2.52 | 14.42 | fault checks 3.73; lint 2.72 | 23.20 | 45.31 to 46.58 |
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
| Node: the 18 fault checks, measured apart | 3.73 | 3.73 to 3.73 |
| Biome's lint and its rules, measured apart | 2.72 | 2.72 to 2.72 |
| The rest of the test steps: Go test binaries, Chromium, the site's build | 136.13 | 133.89 to 138.17 |
| The shell and the check's wrapping | 4.42 | 1.65 to 5.10 |

## Every process by kind

The budget's records leave Go, Chromium and the site's build in one rest. `web_faults.py split` splits all of it: it runs the check once as a `pinned-2cpu` warm sample does, with no stand-in and no trace. Every 20 ms, from outside the check's scope, it reads each of the scope's processes: its parent, the file it runs and its own CPU, user and system, of all its threads. A process counts under the go call it descends from, and once, by its last read.

- It misses what a process spends after its last read, and the processes that end between two reads. That share, the scope's total less the sum of every read, is the "Not seen" row: 3.3%.
- Chromium's renderers name themselves `/proc/self/exe` and rewrite their command line, so a process is named by the file `/proc/<pid>/exe` links to, read again each time it changes.
- `data/state-transitions/split/` holds three runs, of `ff31db1e` with this change, on 31 December 2026 at one-minute loads of 4.2 to 7.3. All passed with no retry, in 195.9 to 199.0 s and 348.9 to 356.8 CPU-s. `python3 nix/dev/web_faults.py split-table docs/contributing/web-baseline/data/state-transitions/split/*.json` prints the tables again.

The ranges are over the three runs. "The check without it" is the run's total less that kind's CPU: what the check would take if that kind cost nothing, so the most that making it free could save.

| Kind | CPU s | Share of the check | The check without it, CPU s |
| --- | --- | --- | --- |
| Node | 227.42 to 232.04 | 65.4% | 121.41 to 124.78 |
| Chromium | 81.16 to 81.78 | 23.2% | 267.60 to 275.04 |
| tsc | 9.39 to 11.06 | 2.8% | 338.95 to 345.76 |
| Go test binaries | 9.85 to 9.99 | 2.8% | 339.04 to 346.95 |
| Go compiling and linking | 4.50 to 4.68 | 1.3% | 344.39 to 352.20 |
| Biome | 2.34 to 2.87 | 0.7% | 346.45 to 353.95 |
| the go command | 1.56 to 1.82 | 0.5% | 347.33 to 355.00 |
| go generate's code generators | 0.59 to 0.81 | 0.2% | 348.30 to 356.01 |
| the shell and the check's wrapping | 0.07 to 0.14 | 0.0% | 348.82 to 356.68 |
| offline packing: stamp and pack | 0.04 to 0.06 | 0.0% | 348.84 to 356.76 |
| Not seen by any read | 11.18 to 11.75 | 3.3% | |
| **The whole check** | **348.89 to 356.82** | 100% | |
| Node and Chromium together | | | 40.18 to 43.00 |

| Step | Go test binaries | Go compiling and linking | the go command | Chromium | Node | tsc | Biome | offline packing: stamp and pack | go generate's code generators |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `outside the steps` |  | 0.00 to 0.06 | 0.00 to 0.05 |  | 0.00 to 0.35 | 0.00 to 0.64 |  |  |  |
| `generate ./...` |  |  | 0.28 to 0.45 |  |  | 2.83 to 3.92 |  | 0.04 to 0.06 | 0.59 to 0.81 |
| `-run ^TestLive[A-O] ./internal/front/render` | 0.73 to 0.77 | 0.22 to 0.32 | 0.12 to 0.16 | 25.12 to 25.97 | 41.23 to 43.75 | 0.54 to 0.71 |  |  |  |
| `-skip ^TestLive[A-O] ./internal/front/render` | 0.96 to 1.04 | 0.21 to 0.23 | 0.11 to 0.11 | 13.01 to 14.19 | 21.74 to 23.43 | 2.03 to 2.40 | 2.22 to 2.74 |  |  |
| `-run ^TestLineComponents$ ./internal/front/linemap` | 0.26 to 0.27 | 0.29 to 0.32 | 0.13 to 0.14 |  | 69.74 to 70.75 | 0.34 to 0.42 |  |  |  |
| `-skip ^TestLineComponents$ ./internal/front/linemap` | 2.30 to 2.56 | 0.30 to 0.42 | 0.12 to 0.18 | 28.16 to 29.32 | 61.34 to 62.63 | 0.32 to 0.47 |  |  |  |
| `./internal/browsertest` |  | 0.00 to 0.05 | 0.00 to 0.05 |  | 0.00 to 0.34 | 0.00 to 0.68 |  |  |  |
| `./internal/front/progress` |  | 0.17 to 0.18 | 0.08 to 0.09 |  |  |  |  |  |  |
| `./internal/front/web/simple` | 1.49 to 1.51 | 0.34 to 0.38 | 0.14 to 0.16 | 8.39 to 8.63 | 1.05 to 1.09 | 0.75 to 0.79 |  |  |  |
| `-run ^(TestRender|TestWebServesAWaitingRun|TestStatusWebPageDraws|TestStatusWebShowsWhatRunWebShows|TestStatusWebShowsAFailureAsRunWebDoes|TestStatusWebCheckScriptsTypeCheck) ./internal/cli` | 0.37 to 0.41 | 0.60 to 0.65 | 0.21 to 0.26 | 1.46 to 1.49 | 4.13 to 4.17 | 0.70 to 0.72 |  |  |  |
| `./sitegen/...` | 3.57 to 3.65 | 2.25 to 2.28 | 0.26 to 0.27 | 3.83 to 3.95 | 26.14 to 26.45 | 1.07 to 1.11 | 0.12 to 0.14 |  |  |

- **Strict TypeScript:** tsc, 9.4 to 11.1 CPU-s, 2.8 to 3.9 of it go generate's page builds. **Lint:** Biome, 2.3 to 2.9. **Fault checks:** 3.73 CPU-s of run 1's Node, measured apart.
- **Generation:** go generate takes 4.4 to 5.8 CPU-s in the budget's samples. Of that, tsc takes 2.8 to 3.9, go generate's own programs, `tmplgen` and `escgen`, 0.6 to 0.8, and the go command 0.3 to 0.5.
- **Offline artifacts:** the stamp and pack, which write the offline single-file pages and the packed docs, take 0.04 to 0.06 CPU-s. `tsbuild.Fresh` and `packfs.Fresh` check them in each test binary's own CPU.
- **Go:** the test binaries' own code takes 9.9 to 10.0 CPU-s, compiling and linking them 4.5 to 4.7, and the go command 1.6 to 1.8.
- **Browser:** Chromium, 81.2 to 81.8 CPU-s, 23% of the check, for 6 launches, 87 tabs and 114 page loads.
- **Node:** 227 to 232 CPU-s, 65%. That is more than the trace's 196 to 200 because the trace does not see the fault checks' 18 processes, `TestPageModulesInNode`'s or the site's 26.
- **Site:** `sitegen/...` takes 26.1 to 26.5 CPU-s of Node, 3.8 to 4.0 of Chromium, and 3.6 of its test binaries, where the site is built in `TestMain`, with 2.3 of compiling.

## What each part could save at most

- **Node:** if every Node process cost nothing, the check would still take 121 to 125 CPU-s. **Chromium:** with no Chromium, 268 to 275.
- **Both:** with neither Node nor Chromium, it would take 40.2 to 43.0 CPU-s, four times the budget.
- **What is left then:** tsc's 9.4 to 11.1 alone is about the whole budget, before Go's 16, Biome's 2.3 and the 11 CPU-s no read saw.
- **The floors:** [the floor](report.md#the-browser-floor) puts one Chromium launch and teardown at about 0.6 CPU-s, and one Node process with one jsdom page at 0.50. A check that keeps one browser and a few Node processes keeps those.
- So neither the browser side nor the Node side can reach the target alone. Nor can both together while tsc, Go's builds and Biome run as they do: each of them needs its own wave to cut it.

## Decision

- **No-go for the target, and broad migration held.** The check takes 200.1 to 200.8 s and 354.7 to 357.5 CPU-s, 40 times the wall budget and 35 times the CPU budget. tsc alone takes 10.0 to 11.3 CPU-s, the whole budget or more, and the traced Node runs 196 to 200. What this wave measured saves 3.2 to 5.6 CPU-s, and what it estimates 16 to 18 more. With Node and Chromium both free, the check would still take 40 to 43 CPU-s. No evidence here supports five seconds, so [#1992](https://github.com/SkyG-Org/LoopRail/issues/1992) and any broad migration hold until a wave measures a way under it.
- **Go for the pattern, in place.** Where a journey is migrated, its decision goes in a pure transition with typed actions and explicit history, scroll, focus, modal and post effects, with reads and effects in small adapters, tested with no window against hand-written outcomes. It needs no bundler and no module system.
- **Before an old assertion goes:** a new test must catch every fault it catches, as `web_faults.py run` shows, with every control passing. The matrix must send a dialog before the Chromium Escape check can shrink. One browser integration per group stays, for real focus, the Theme dialog, reduced motion, both host locations of the controls, and pagination tied to the shown truncation notice.
- **Before a batching gain counts,** such as Node tests sharing one process, three things must hold. The batched run finds every test the separate runs do, the same inventory, and passes them all. Each test runs as isolated as before. A stale built script fails it, as `tsbuild.Fresh` makes a test binary fail. The trial's one-process run found 408 of 465 tests and failed 7, so it earns no credit.
- **Gaps:** the history saving rests on two pairs on a busy host, one sample a side, with no load recorded in them; the map saving is an estimate. The budget's samples are local, pinned to two CPUs, not CI's. The split by kind reads processes 50 times a second and misses 3.3% of the CPU. It is of three runs, not of the budget's five samples. The fault checks and lint are measured apart, not within the check. `check web` holds only the Node side of the fault table, as decided; the old journeys' side is `web_faults.py`.
