# Building the pages' assets once and batching the pure tests

This page is task 3A of [#1981](https://github.com/SkyG-Org/LoopRail/issues/1981), [#1992](https://github.com/SkyG-Org/LoopRail/issues/1992), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978), as the wave 2 review, [#1980](https://github.com/SkyG-Org/LoopRail/issues/1980), permits it. It keeps tsc 7 and Node, as [the decision](decision.md) says, and rewrites no module. It says what the change builds once, how the unit tests run together, what it costs on two CPUs against the base, and what stays unmeasured.

[#2035](https://github.com/SkyG-Org/LoopRail/issues/2035)'s reporting discrepancies are not part of it.

## What is built once

| Input graph | Before | Now |
| --- | --- | --- |
| Each page's TypeScript, four pages and the site | `go generate`, one `tsc -p` a page | The same. Its stamp, `builtFrom`, adds the tsc that built it |
| The Expert page's declarations | Emitted by `go generate`, and again by `TestPageScriptsTypeCheckCatchesAnUnknownCall` | Read from `go generate`'s build, held fresh first |
| The site's TypeScript | Built by `go generate`, and checked again by `TestSiteScriptsTypeCheck` | Checked as `go generate` builds it, which fails on a type error; the test holds the build's stamp to the sources and tsc |
| A check suite, a check folder's `tsconfig.json` with the testkit | Compiled by each test binary that loads it: 10 builds of 6 suites | Compiled once per checkout, kept under its key, read by every binary: 6 builds |
| The site's browser checks | Checked by `TestSiteScriptsTypeCheck`, then compiled | Compiled once, which checks them |

Each suite keeps its own program, so its own types: one suite's check cannot call what another declares. The pages keep theirs too, so a page's script calls only what that page carries. No program joins two graphs.

## What makes a product stale

- **A page's scripts.** `builtFrom` is the hash of its `tsconfig.json` and each source's path and bytes, then the resolved path of the tsc that built them (`tsbuild.Stamp`), such as `/nix/store/<hash>-typescript-7.0.2/lib/typescript/tsc`. A test binary that loads them recomputes it (`tsbuild.Fresh`). A source added, changed or deleted, an option changed, or another tsc first on `PATH` fails it with `run "go generate ./..."`. With no tsc on `PATH` it holds the sources alone.
- **A suite's build.** Its key, `suiteKey` in `internal/browsertest`, hashes the resolved tsc, tsc's arguments, the suite's `tsconfig.json` and every source tsc reads for it: its checks, the testkit and the pages' declarations it includes. A build is read only when its `built.json` holds that key and each script has the hash the build wrote. Anything else builds it again; a type error builds and keeps nothing.
- **Deleted inputs.** The stamp prunes each compiled page script whose source is gone, as before. A suite's build lists its scripts, so a deleted check is in no later build.
- The tests of each: `TestTheHashFollowsTheSourcesAPageCompiles`, `TestADeletedOrAddedSourceMakesTheScriptsStale` and `TestAnotherCompilerMakesTheScriptsStale` in `tsbuild`, and `TestASuiteIsBuiltOnceAndNeverStale` in `internal/browsertest`. It builds a suite fresh, unchanged, with a changed shared source, a deleted check, another option, a script changed in the store and a type error. `TestSuitesOfLikeNamesKeepTheirOwnBuilds` holds that two suites whose paths flatten alike, `a/b_c` and `a_b/c`, keep a build each.

## The artifact interface

What a later runner reads, and what holds it:

| Artifact | Where | Written by | Held by | Read by |
| --- | --- | --- | --- | --- |
| A page's scripts and declarations | Its tsconfig's `outDir`, `assets/gen/` of its package; `scripts.pack` and `ts_gen.go` beside | `go generate`: `tsc -p`, then `stamp` | `tsbuild.Fresh` and `Stale` with `builtFrom`; `packfs.Fresh` for the pack | The Go packages through the pack; `load.ts` by the `outDir`; `tsconfig.test.json` and the suites by path |
| A check suite's scripts | `looprail/.tmp/tsbuild/<suite>-<hash of its path>/<key>/out/`, with `built.json` | `browsertest.CompileChecks` or `Compiled`, on first use | The key and each script's SHA-256 | `CompileChecks` and `Compiled`, which give the joined JavaScript |
| A unit batch | One Node process, no file written | `browsertest.RunPure` or `RunWindows` | `UnitBatch.Problems` | The Go test; `UnitBatch.Ran` gives each test's outcome by file, place and name |

- `RunPure(ctx, node, root, files, env...)` runs the files, in their order, as `node --import batch.ts --test --test-isolation=none` with two reporters: `spec` to the output, and `batch.ts` to a file of JSON lines, `{event, file, line, column, nesting, name, skipped}`, an event being `found`, `passed` or `failed`. It drops `LOOPRAIL_PAGE_MODULES` and sets `LOOPRAIL_NODE_BATCH=pure`; `RunWindows` keeps the first and sets `window`.
- In a test file, `load(...names)` gives a root of its own, and `globalsOf(root)` the `globalThis` its scripts see: an object whose prototype is the process's, with the root on it. A test puts a page's stub there, such as `document`, never on the process's.

## The unit tests' batches

`TestPageModulesInNode` runs the 56 `*.test.ts` of `ts/` in two Node processes side by side, each with no isolation. The 51 pure files, 449 tests, are in one, shuffled by a fixed seed. The 5 that call `loadWindow`, 39 tests, are in the other, each case in a fresh jsdom window. Before, each file had a Node process of its own.

- **Isolation.** Each `load` runs the scripts in a function of its globals, with a root of its own, so no file sees the namespace or the stubs another loaded. Under `pure`, `loadWindow` throws, and the batch runs with no jsdom to load.
- **Nothing left behind.** `batch.ts` takes the process's globals before any file loads. It fails the process when a test added one or changed one, but for the dispatchers Node's fetch adds. `live-state-paging.test.ts` takes off the three it puts on in `after`.
- **The inventory.** `Problems` fails the batch on a failed test and a test found and not ended, ended and not found, or ended twice. It fails too on a file that ran no test, as one that failed to load, a test of a file not given, a process that failed with no test failing, and a batch still running at its deadline, `browsertest.UnitTimeout`, two minutes.
- **Order.** `TestThePureTestsHoldInAnyOrder` runs the pure files reversed and holds every test to the same outcome as the shuffled batch.
- **The batch's own faults.** `TestTheUnitBatchRejectsWhatItMust` runs `render/testdata/pure/`. Two files that each change their own load pass in both orders. One batch holds a global left behind, a script no page builds, a window on the pure path, a file with no test and a failing last case, and must name each. A test that never ends must fail its batch at a deadline of 3 s.
- **Workers.** One process: the pure batch takes 0.5 s of wall time, so a second worker has nothing to gain, and at two CPUs the window batch already runs beside it.
- **One file or case.** Run `node --test <file>` in `ts/`, with `--test-name-pattern` for a case; `-run 'TestPageModulesInNode/pure'` runs the pure batch alone. The replay and component commands of [the pages' README](../../../looprail/internal/front/ts/README.md#replaying-a-reduction) are unchanged.

### The same tests

| Run of the 51 pure files | Tests found | Passed | Failed |
| --- | --- | --- | --- |
| One process a file, the base's `load.ts` | 449 | 449 | 0 |
| One process, the base's `load.ts` | 392 | 385 | 7 |
| One process a file, this `load.ts` | 449 | 449 | 0 |
| One process, this `load.ts`: the batch | 449 | 449 | 0 |

The base's one-process run is the trial's failure again: its files share one `looprail` root and the stubs they put on `globalThis`, so `kit.js` finds another file's `document` as it loads. Counted with the `tap` reporter, at `170fee41` and with this change, after `go generate`.

### Processes and fixtures at one and two CPUs

A render test binary built once, run on CPU 2 with `GOMAXPROCS=1`, or on CPUs 2 and 3 with `GOMAXPROCS=2`, with `CI=true`. A `--require` in `NODE_OPTIONS` counted every Node process, the per-file children included. Wall and CPU are of the binary, in seconds; a range is over three runs.

| Tests | Side | Node processes | 1 CPU: wall, CPU | 2 CPUs: wall, CPU |
| --- | --- | --- | --- | --- |
| `TestPageModulesInNode` | Base | 57 | 9.17 to 9.20, 5.96 to 5.98 | 4.42 to 4.73, 5.95 to 6.12 |
| `TestPageModulesInNode` | This change | 2 | 4.44, 1.35 | 3.69, 1.36 |
| It and `TestTheNodeTestsRejectTheirFaults` | Base | 93 | 12.76 to 12.84, 9.54 to 9.59 | 6.21 to 6.43, 9.54 to 9.66 |
| The same | This change | 20 | 7.81, 4.63 | 5.54, 4.79 |
| Those, `TestThePureTestsHoldInAnyOrder` and `TestTheUnitBatchRejectsWhatItMust` | This change | 24 | 8.94 to 8.98, 5.78 to 5.80 | 6.21 to 6.50, 5.79 to 5.96 |

- The window batch takes about 3.5 s of wall time for 0.5 CPU-s, idle the rest, and that bounds the wall time at two CPUs.
- **Fixtures.** The pure files read and compile a page script 172 times in one process each, and 50 times in the batch, once per script. Each of the three JSON case files has one reader, so each is read once either way.
- **Narrower than the task.** No typed fixture is passed to the pure tests: none is shared by two files, so there is nothing to pass once. The component suites already get theirs once a suite, as one JSON file from `browsertest.Components`, which this change leaves as it was.

## Old and new tests, and the faults both reject

| Group | Old test | Its replacement | The faults both reject |
| --- | --- | --- | --- |
| The pure unit tests | `TestPageModulesInNode`, one process a file, at the base | The pure batch of `TestPageModulesInNode` | The 18 of `render/testdata/faults.json`, by `TestTheNodeTestsRejectTheirFaults`: one process a fault, each file in its own at the base, in a pure batch now. Every one caught on the assertion it names, in all fourteen samples |
| The unit tests in jsdom | The same, one process a file | The window batch | Two faults put in the compiled scripts, below. A global left behind fails only the batch |
| Isolation between files | No migrated test: a process a file gave it | `poison.test.ts` and `fresh.test.ts`, both orders, and the reversed run | No old test to reject one. In one process the base's `load.ts` fails 7 tests, above, and this one none |
| The Expert page's declarations | Emitted again by the test | Read from `go generate`'s build | The four unknown calls of `TestPageScriptsTypeCheckCatchesAnUnknownCall` |
| The site's scripts | `tsc -p site/ts --noEmit` | `go generate`'s build and its stamp | A type error put in `site/ts/release.ts` fails `go generate` with TS2322; a stale source fails the stamp |
| A check suite | Built by each binary | Built once per checkout | A strict error fails `TestCompileChecksConsumerAndRejectsStrictErrors` in both, and every case of `TestASuiteIsBuiltOnceAndNeverStale` now |

The two faults of the jsdom group ran on the base's runner, a copy of `ts/` at `170fee41` run by `node --test`, one process a file, and on the window batch, `-run 'TestPageModulesInNode/window'`. Both read the same compiled scripts, the fault put in them, then built again.

| Fault, in the compiled script | Base runner | Window batch |
| --- | --- | --- |
| None | 39 tests pass | 39 tests pass |
| `common/dom.js` writes each string child upper-cased | Fails `el writes every string child as text, never as markup`, `frag holds its children in order…`, `svg makes SVG elements…` and `the dialog offers every value of each choice…` | Fails the same four |
| `common/live-modal.js` sets `inert` to `false` | Fails `open shows the modal, makes the rest of the page inert and moves focus in; close undoes it all` | Fails the same one |

## What the change leaves as it was

It builds each page as before, so the tests that hold a page's built scripts still run in `check web` as they did. They passed in every sample below:

| What | Held by |
| --- | --- |
| Shared code carried once, of the same build | `TestThePageCarriesTheSharedModulesItCompiles` in `linemap` and `web/simple`, `TestThePagesCarryTheSharedModulesTheSiteCompiles` |
| The browser checks' declarations | `TestTheLiveChecksTypeCheck`, `TestTheSimpleChecksTypeCheck`, `TestTheChecksTypeCheck` and `TestPageScriptsTypeCheckCatchesAnUnknownCall` |
| Script order | `TestTheLiveScriptsLoadInTheirOrder` and `TestTheSimplePageCarriesItsLiveScriptsInTheLiveOrder` |
| The one root, `looprail` | `TestPagesDefineNoGlobalButTheRoot`, `TestThePageDefinesNoGlobalButTheRoot` and `TestTheSimpleScriptsDefineNoGlobalButTheRoot` |
| The line map as one standalone file, and its CSP | `TestRenderIsSelfContained` in `cli`, and `TestTheShell`'s walk, which fails on a `securitypolicyviolation` |
| No generated JavaScript tracked | `TestRepoTracksNoRawJavaScript` |

`TestTheAppCarriesTheSharedModulesItCompiles` in `mcpserver` holds the MCP app's, outside `check web`, as before. On this tree the README's replay and narrow commands passed: `LOOPRAIL_BROWSER_REPLAY=trail` with `^TestLive(Trail|Components)$`, the components and line models of the three packages, `TestSimpleComponents` with `updates,chips`, and `status --web`'s pages.

## The whole check on two CPUs

Fourteen samples of `looprail-dev check web`, `pinned-2cpu` and `warm` as [the baseline](README.md#profiles) defines them, each a first attempt with no cached test result and an empty suite store. They alternate base and change, each by the script of [Run it](#run-it), which applies or removes the change as one patch, then runs `ts_toolchain.py sample pinned-2cpu warm tsc`. Every one passed with no retry.

- **Round 1**, 16:47 to 17:21 on 31 December 2026: the base is `170fee41`, clean; the change is that tree with this change, uncommitted, before these docs.
- **Round 2**, 17:39 to 17:59: the change as it is here, its timeouts and its store's layout included, committed as `25ac1805`. The base is `170fee41`'s files, the patch taken off, so its tree records `25ac1805` with changes.

| Sample | Round | Side | Load at start | Wall s | CPU s | tsc calls, CPU s |
| --- | --- | --- | --- | --- | --- | --- |
| `20261231T164718` | 1 | Base | 12.52 | 200.87 | 355.11 | 27, 10.07 |
| `20261231T165828` | 1 | Change | 12.34 | 194.89 | 341.13 | 26, 6.50 |
| `20261231T170149` | 1 | Base | 7.47 | 191.52 | 336.84 | 27, 9.59 |
| `20261231T170508` | 1 | Change | 6.89 | 195.94 | 333.92 | 26, 6.66 |
| `20261231T170827` | 1 | Base | 6.52 | 193.32 | 339.79 | 27, 9.98 |
| `20261231T171145` | 1 | Change | 6.54 | 190.33 | 331.80 | 26, 6.43 |
| `20261231T171458` | 1 | Base | 6.44 | 197.44 | 340.17 | 27, 9.81 |
| `20261231T171824` | 1 | Change | 7.99 | 192.08 | 332.13 | 26, 6.38 |
| `20261231T173924` | 2 | Change | 4.53 | 202.33 | 347.63 | 28, 6.32 |
| `20261231T174253` | 2 | Base | 6.35 | 189.58 | 336.32 | 27, 10.00 |
| `20261231T174605` | 2 | Change | 6.02 | 195.59 | 334.09 | 28, 6.82 |
| `20261231T174926` | 2 | Base | 7.20 | 193.79 | 338.60 | 27, 9.87 |
| `20261231T175243` | 2 | Change | 6.96 | 194.54 | 334.68 | 28, 6.45 |
| `20261231T175604` | 2 | Base | 7.49 | 198.19 | 345.35 | 27, 9.99 |

Over both rounds, seven a side:

| Measure | Base: median [min–max] | Change | Difference of medians |
| --- | --- | --- | --- |
| Wall s | 193.79 [189.58–200.87] | 194.89 [190.33–202.33] | +1.1: no change shown |
| CPU s | 339.79 [336.32–355.11] | 334.09 [331.80–347.63] | −5.7, the ranges overlapping |
| tsc CPU s | 9.98 [9.59–10.07] | 6.45 [6.32–6.82] | −3.5, no overlap |
| Node processes seen | 92 to 107 | 69 to 75 | About 30 fewer |

By step, the median CPU and both ranges:

| Step | Base CPU s | Change CPU s | Difference |
| --- | --- | --- | --- |
| `-skip ^TestLive[A-O] ./internal/front/render`, with the unit tests | 44.91 [43.74–44.93] | 38.93 [37.67–39.20] | −6.0, no overlap |
| `./sitegen/...` | 38.24 [37.59–41.26] | 37.38 [36.91–40.15] | −0.9, the ranges overlapping |
| `./internal/browsertest`, with the store's tests | 1.36 [1.35–1.45] | 1.88 [1.81–2.11] | +0.5 |
| `./internal/front/web/simple` and the `cli` run | 12.40 and 7.85 | 12.03 and 7.25 | −0.4 and −0.6, within the spread |
| Every other step | | | Within ±0.8, within the spread |

- **tsc.** The base runs 10 suite builds, the Expert page's declarations, `site/ts` and the site's browser checks twice: 27 calls. The change runs 6 suite builds, and none of those again: 26 calls in round 1, 28 in round 2, of which `internal/browsertest`'s own tests are 8 and 10, against 2.
- **What is credited.** Only what holds in every pair: about 6 CPU-s in the step that runs the unit tests and 3.5 CPU-s of tsc, both with no overlap. The whole check's CPU falls 5.7 CPU-s in median, but its ranges overlap: five of the seven change samples are below every base sample, and one is above all but one. Fourteen samples cannot tell that gain from the host's noise, so it is not claimed. Wall time does not move: the critical path is Chromium's and the component suites'.
- **The earlier draft.** `candidate_v1` is one sample of a draft before round 1, at a load of 6.1: 201.76 s and 355.45 CPU-s, above every change sample. Its store test cost 1.5 CPU-s of tsc and it ran two order batches, so it is not this change; it is in no figure above, but it shows how far one sample can stray.
- **Against wave 1.** Wave 1's five samples at `8ff632fa` took 196.97 to 203.95 s and 354.4 to 359.4 CPU-s, and wave 2's at `763cea6f` 200.1 to 200.8 s and 354.7 to 357.5. The base here took 189.6 to 200.9 s and 336.3 to 355.1 CPU-s on the same host a day on. A gain is read against these base samples alone.
- **The stretch targets** of under 5 s and 10 CPU-s are not reached, nor approached: the check stays near 194 s and 334 CPU-s.
- `data/build-once.json` holds each sample, taken from its `sample.json` and `tsc.jsonl`: its tree, load, steps and tsc calls, with no path of the checkout or the home folder, and the distributions of both rounds together.

## What stays unmeasured

- CI, as [the report](report.md#ci) says. A cold `GOCACHE`. The suite store kept across runs, which every sample here emptied first.
- Round 1's change samples are of a draft without this change's timeouts and the store's present layout; round 2's are of it as it is here.
- Seven samples a side, not ten pairs; the host ran other work, at loads of 4.5 to 12.5.

## Run it

From the root of a checkout, in `nix develop`, with the change saved as one patch against the base, `git add -A && git diff --cached --binary 170fee41 > .tmp/build-once/candidate.patch && git reset`, and this as `.tmp/build-once/run.sh`:

```sh
#!/bin/sh
# One sample: base (the patch taken off) or cand (on), the store emptied.
set -eu
side=$1
cd "$(git rev-parse --show-toplevel)"
patch=.tmp/build-once/candidate.patch
applied=no
[ -e looprail/internal/front/ts/batch.ts ] && applied=yes
if [ "$side" = base ] && [ $applied = yes ]; then git apply -R "$patch"; fi
if [ "$side" = cand ] && [ $applied = no ]; then git apply "$patch"; fi
rm -rf looprail/.tmp/tsbuild
python3 nix/dev/ts_toolchain.py sample pinned-2cpu warm tsc ".tmp/build-once/$side"
```

Then alternate, and read each sample's `sample.json` and `tsc.jsonl` under `.tmp/build-once/<side>/samples/tsc/`:

```sh
for s in cand base cand base cand base; do sh .tmp/build-once/run.sh $s; done
```

For the processes at one and two CPUs, build the binary outside the checkout with `go test -c -o "$TMPDIR/render.test" ./internal/front/render`. Run it in `internal/front/render` under `taskset -c 2` or `-c 2,3`, with `GOMAXPROCS` to match, `CI=true` and a `--require` in `NODE_OPTIONS` that appends its process id to a file.
