# Building the pages' assets once and batching the pure tests

This page is task 3A of [#1981](https://github.com/SkyG-Org/LoopRail/issues/1981), [#1992](https://github.com/SkyG-Org/LoopRail/issues/1992), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978), as the wave 2 review, [#1980](https://github.com/SkyG-Org/LoopRail/issues/1980), permits it. It keeps tsc 7 and Node, as [the decision](decision.md) says, and rewrites no module. It says what the change builds once, how the unit tests run together, what it costs on two CPUs against the base, and what stays unmeasured.

[#2035](https://github.com/SkyG-Org/LoopRail/issues/2035)'s reporting discrepancies are not part of it.

## What is built once

The five page projects, the four pages and the site, compile with the same options, so their shared `common/` is one compatible graph. It was compiled five times, once in each page's program. Now it is a project of its own, `ts/common/tsconfig.json`, composite, built once into render's `outDir`, which already carried it. Each page's tsconfig references it: tsc reads its declarations in place of compiling its sources, and writes none of its scripts.

| Input graph | Before | Now |
| --- | --- | --- |
| `common/` | Compiled by each of the five page programs | Compiled once, by its own project |
| Each page's own TypeScript | `tsc -p` a page, in `go generate` | The same, against `common/`'s declarations |
| A page, nothing changed since its last build | Compiled again by every `go generate` | Not compiled: its record matches |
| The Expert page's declarations | Emitted by `go generate`, and again by `TestPageScriptsTypeCheckCatchesAnUnknownCall` | Read from `go generate`'s build, held fresh first |
| The site's TypeScript | Built by `go generate`, and checked again by `TestSiteScriptsTypeCheck` | Checked as `go generate` builds it; the test holds the build's stamp and its record |
| A check suite, a check folder's `tsconfig.json` with the testkit | Compiled by each test binary that loads it: 10 builds of 6 suites | Compiled once per checkout, kept under its key, read by every binary: 6 builds |

- **Type environments.** Each page keeps its own program, and each suite its own. A page's script still calls only what that page's program holds, and one suite's check cannot call what another declares.
- **Why not `tsc -b`.** It would build the reference too, but it decides what is up to date by the files' times. A source written in the same second as the last build was not rebuilt, and its type error went unreported. The stamp decides instead, by the sources' bytes.

### tsc calls in one `check web`

From round 4's samples, below: the base's four and the change's five.

| Calls | Base | Change |
| --- | --- | --- |
| `go generate` | 5 page builds, 2.94 to 3.25 CPU-s | `common/` and 5 page builds, 6 calls, 2.58 to 2.93 CPU-s |
| Check suites | 10 builds of 6 suites | 6 builds |
| Programs checked twice | 2: the Expert page's declarations, `site/ts` | None |
| The site's browser checks, checked apart from their build | 1 | None |
| The rest: `tsconfig.test.json`, four unknown calls, the site's Node tests, the strict-error test's two, `--version` | 9 | 9 |
| **Every call, and their CPU** | **27, 9.88 to 10.17 CPU-s** | **21, 5.96 to 6.51 CPU-s** |

A `go generate` with nothing changed runs no tsc at all now. On CPUs 2 and 3 it took 1.07 to 1.19 s and about 1.3 CPU-s, against the base's 2.65 to 2.72 s and 4.0 CPU-s, three runs each. `looprail-dev` runs it before every command that compiles Go; a first attempt of `check web`, as sampled here, builds everything.

## What makes a product stale

- **A page's scripts.** `builtFrom` is the hash of its `tsconfig.json` and each source's path and bytes, `common/`'s among them, then each referenced project's `tsconfig.json`, then the resolved path of the tsc that built them (`tsbuild.Stamp`), such as `/nix/store/<hash>-typescript-7.0.2/lib/typescript/tsc`.
- **Its build.** `tsbuild.Build`, which the stamp runs, runs `tsc -p` for a project whose record is not its `Stamp` now, or any of whose scripts or declarations is missing. It builds each referenced project first. Before tsc runs it removes the project's build info, since with it `tsc -p` writes only the scripts of changed sources and passes with a deleted script still gone. It writes the record, `<folder>.built` in the `outDir`, only once tsc passes and every script and declaration is there.
- **In a test binary.** `tsbuild.Fresh` recomputes the stamp, and `tsbuild.Passed` asks for the record of a build that passed with that stamp. A source added, changed or deleted, an option changed, another tsc first on `PATH`, or a stamp with no passing build fails it with `run "go generate ./..."`.
- **Deleted inputs.** `tsbuild.Prune` removes each script of an `outDir` that its project does not write (`Config.Emits`): the script of a source gone, and a page's old copy of `common/`.
- **A suite's build.** Its key, `suiteKey` in `internal/browsertest`, hashes the compiler, tsc's arguments, the suite's `tsconfig.json` and every source tsc reads for it. A build is read only when its `built.json` holds that key and each script has the hash the build wrote. Anything else builds it again; a type error builds and keeps nothing.

| Test | What it builds | Compiler |
| --- | --- | --- |
| `TestBuildCompilesEachProjectOnceAndNeverStale`, `tsbuild` | A page and its shared project: fresh; unchanged; a shared source changed at once; a page's own source; a shared source added, then deleted and pruned; a type error; a script gone; a tsc that passes and writes a script short | A stand-in |
| `TestBuildWithTscRebuildsAPartialClean`, `tsbuild` | A composite shared project and a page, some scripts and declarations deleted beside their build info; where tsc keeps that build info | tsc |
| `TestADeletedOrAddedSourceMakesTheScriptsStale`, `TestAnotherCompilerMakesTheScriptsStale`, `TestTheHashFollowsTheSourcesAPageCompiles`, `TestAPageReadsTheOneBuildOfTheSharedProject`, `tsbuild` | The stamp and the reference | None |
| `TestASuiteIsBuiltOnceAndNeverStale`, `TestSuitesOfLikeNamesKeepTheirOwnBuilds`, `internal/browsertest` | A suite: fresh, unchanged, a changed shared source, a deleted check, another option, another compiler, a script changed in the store, a type error; two suites whose paths flatten alike | A stand-in |
| `TestCompileChecksConsumerAndRejectsStrictErrors`, `internal/browsertest` | A suite with a strict error, which must fail | tsc |

- `check web` runs `tsbuild`'s tests beside `internal/browsertest`'s. Its `go generate` is tsc's real build of every page.
- A clean build from nothing, one package's `go generate` alone, a changed and then a deleted `common/` source, and a type error in `common/escape.ts` were also tried in the checkout. Each gave the scripts of its sources; the type error failed `go generate` with TS2322.

## The artifact interface

What a later runner reads, and what holds it:

| Artifact | Where | Written by | Held by | Read by |
| --- | --- | --- | --- | --- |
| `common/`'s scripts and declarations | render's `outDir`, `render/assets/gen/common/`, with `common.built` | The first page's stamp to run in `go generate` | `tsbuild.Built`, and each page's stamp, which hashes `common/` | render's pack and `render.SharedScript`; the pages' programs, by reference; `load.ts` |
| A page's scripts and declarations | Its tsconfig's `outDir`, `assets/gen/` of its package, with `<page>.built`; `scripts.pack` and `ts_gen.go` beside | Its stamp: `tsbuild.Build`, `Prune`, then the pack | `tsbuild.Fresh` and `Passed` with `builtFrom`; `packfs.Fresh` for the pack | The Go packages through the pack; `load.ts` by the `outDir`; `tsconfig.test.json` and the suites by path |
| A check suite's scripts | `looprail/.tmp/tsbuild/<suite>-<hash of its path>/<key>/out/`, with `built.json` | `browsertest.CompileChecks` or `Compiled`, on first use | The key and each script's SHA-256 | `CompileChecks` and `Compiled`, which give the joined JavaScript |
| A unit batch | One Node process, no file written | `browsertest.RunPure` or `RunWindows` | `UnitBatch.Problems` | The Go test; `UnitBatch.Ran` gives each test's outcome by file, place and name |

- `RunPure(ctx, node, root, files, env...)` runs the files, in their order, as `node --import batch.ts --test --test-isolation=none` with two reporters: `spec` to the output, and `batch.ts` to a file of JSON lines, `{event, file, line, column, nesting, name, skipped}`, an event being `found`, `passed` or `failed`. It drops `LOOPRAIL_PAGE_MODULES` and sets `LOOPRAIL_NODE_BATCH=pure`; `RunWindows` keeps the first and sets `window`.
- In a test file, `load(...names)` gives a root of its own, and `globalsOf(root)` the `globalThis` its scripts see. `fixture<T>(url)` gives a JSON fixture as `T`, parsed once per process and frozen.

## The unit tests' batches

`TestPageModulesInNode` runs the 56 `*.test.ts` of `ts/` in two Node processes side by side, each with no isolation. The 51 pure files, 449 tests, are in one, shuffled by a fixed seed. The 5 that call `loadWindow`, 39 tests, are in the other, each case in a fresh jsdom window. Before, each file had a Node process of its own.

- **Isolation.** Each `load` runs the scripts in a function of its globals, with a root of its own, so no file sees the namespace or the stubs another loaded. Under `pure`, `loadWindow` throws, and the batch runs with no jsdom to load.
- **Fixtures.** The four files that read a JSON case file, such as `common/json.cases.json`, read it with `fixture`: parsed once per process and frozen, so a case that would change it throws. The compiled scripts are read and compiled once per process too: 50 reads in the batch, against 172 in one process a file.
- **Nothing left behind.** `batch.ts` takes the process's globals before any file loads. It fails the process when a test added one or changed one, but for the dispatchers Node's fetch adds. `live-state-paging.test.ts` takes off the three it puts on in `after`.
- **The inventory.** `Problems` fails the batch on a failed test, a test found and not ended, ended and not found, or ended twice, and a file that ran no test, as one that failed to load. It fails too on a test of a file not given, a process that failed with no test failing, and a batch still running at its deadline, `browsertest.UnitTimeout`, two minutes.
- **Order.** `TestThePureTestsHoldInAnyOrder` runs the pure files reversed and holds every test to the same outcome as the shuffled batch.
- **The batch's own faults.** `TestTheUnitBatchRejectsWhatItMust` runs `render/testdata/pure/`. Two files that each change their own load, and try to change a shared fixture, pass in both orders. One batch holds a global left behind, a script no page builds, a window on the pure path, a file with no test and a failing last case, and must name each. A test that never ends must fail at a deadline of 0.5 s.
- **Workers.** One process: the pure batch takes 0.5 s of wall time, so a second worker has nothing to gain, and at two CPUs the window batch already runs beside it.
- **One file or case.** Run `node --test <file>` in `ts/`, with `--test-name-pattern` for a case; `-run 'TestPageModulesInNode/pure'` runs the pure batch alone. On this tree the README's replay and narrow commands pass: `LOOPRAIL_BROWSER_REPLAY=trail` with `^TestLive(Trail|Components)$`, the components and line models of three packages, `TestSimpleComponents` with `updates,chips`, and `status --web`'s pages.

| Run of the 51 pure files | Tests found | Passed | Failed |
| --- | --- | --- | --- |
| One process a file, the base's `load.ts` | 449 | 449 | 0 |
| One process, the base's `load.ts` | 392 | 385 | 7 |
| One process a file, this `load.ts` | 449 | 449 | 0 |
| One process, this `load.ts`: the batch | 449 | 449 | 0 |

The base's one-process run is the trial's failure again: its files share one `looprail` root and the stubs they put on `globalThis`, so `kit.js` finds another file's `document` as it loads. Counted with the `tap` reporter, at `170fee41` and with this change.

### Processes at one and two CPUs

A render test binary built once, run on CPU 2 with `GOMAXPROCS=1`, or on CPUs 2 and 3 with `GOMAXPROCS=2`, with `CI=true`. A `--require` in `NODE_OPTIONS` counted every Node process, the per-file children included. Wall and CPU are of the binary, in seconds; a range is over three runs.

| Tests | Side | Node processes | 1 CPU: wall, CPU | 2 CPUs: wall, CPU |
| --- | --- | --- | --- | --- |
| `TestPageModulesInNode` | Base | 57 | 9.17 to 9.20, 5.96 to 5.98 | 4.42 to 4.73, 5.95 to 6.12 |
| `TestPageModulesInNode` | This change | 2 | 4.41 to 4.42, 1.32 to 1.34 | 3.73 to 3.79, 1.37 to 1.39 |
| It and `TestTheNodeTestsRejectTheirFaults` | Base | 93 | 12.76 to 12.84, 9.54 to 9.59 | 6.21 to 6.43, 9.54 to 9.66 |
| The same | This change | 20 | 7.78, 4.65 | 5.59, 4.84 |
| Those, `TestThePureTestsHoldInAnyOrder` and `TestTheUnitBatchRejectsWhatItMust` | This change | 25 | 9.31 to 9.39, 5.73 to 5.81 | 6.68 to 6.82, 5.87 to 6.19 |

The window batch takes about 3.5 s of wall time for 0.5 CPU-s, idle the rest, and that bounds the wall time at two CPUs. These runs predate `fixture`, which changes no process.

## Old and new tests, and the faults both reject

| Group | Old test | Its replacement | The faults both reject |
| --- | --- | --- | --- |
| The pure unit tests | `TestPageModulesInNode`, one process a file, at the base | The pure batch of `TestPageModulesInNode` | The 18 of `render/testdata/faults.json`, by `TestTheNodeTestsRejectTheirFaults`: each file in its own process at the base, in a pure batch now. Every one caught on the assertion it names, in every sample |
| The unit tests in jsdom | The same, one process a file | The window batch | Two faults put in the compiled scripts, below |
| Shared code, one build | `TestThePageCarriesTheSharedModulesItCompiles` in `linemap` and `web/simple`, `TestTheAppCarriesTheSharedModulesItCompiles`, `TestThePagesCarryTheSharedModulesTheSiteCompiles`: each page's copy of `common/` is render's | `TestThePageCarriesTheOneBuildOfTheSharedModules` and its twins: the page references `common/` and holds no copy | A page with other options: the old tests fail on its other code; the new, as `TestAPageReadsTheOneBuildOfTheSharedProject` holds, on a page with no reference or with a copy of a shared script |
| The Expert page's declarations | Emitted again by the test | Read from `go generate`'s build | The four unknown calls of `TestPageScriptsTypeCheckCatchesAnUnknownCall` |
| The site's scripts | `tsc -p site/ts --noEmit` | `go generate`'s build, its stamp and its record | A type error put in `site/ts/release.ts` fails `go generate` with TS2322, and leaves no record, which `Passed` asks for |
| A check suite | Built by each binary | Built once per checkout | A strict error fails `TestCompileChecksConsumerAndRejectsStrictErrors` in both |

- **Isolation between files** is no migrated group: one process a file gave it, so no old test checks it, and none can reject a fault of it. The fault it guards against is the base's `load.ts` in one process, which the pure batch rejects, as above, with 7 failures and 57 tests not found.
- **The jsdom group's faults** ran on the base's runner, a copy of `ts/` at `170fee41` run by `node --test`, one process a file, and on the window batch. Both read the same compiled scripts, the fault put in them, then built again.

| Fault, in the compiled script | Base runner | Window batch |
| --- | --- | --- |
| None | 39 tests pass | 39 tests pass |
| `common/dom.js` writes each string child upper-cased | Fails `el writes every string child as text, never as markup`, `frag holds its children in order…`, `svg makes SVG elements…` and `the dialog offers every value of each choice…` | Fails the same four |
| `common/live-modal.js` sets `inert` to `false` | Fails `open shows the modal, makes the rest of the page inert and moves focus in; close undoes it all` | Fails the same one |

The other guarantees hold as before, in `check web`, and held in every sample below: the checks' declarations (`TestTheLiveChecksTypeCheck`, `TestTheSimpleChecksTypeCheck`, `TestTheChecksTypeCheck`) and script order (`TestTheLiveScriptsLoadInTheirOrder`). So do the one root (`TestPagesDefineNoGlobalButTheRoot` and its twins), the line map as one standalone file (`TestRenderIsSelfContained`) and its CSP (`TestTheShell`, on a `securitypolicyviolation`), and no tracked JavaScript (`TestRepoTracksNoRawJavaScript`).

## The whole check on two CPUs

Samples of `looprail-dev check web`, `pinned-2cpu` and `warm` as [the baseline](README.md#profiles) defines them, each a first attempt with no cached test result. They alternate base and change by the script of [Run it](#run-it), which applies or removes the change as one patch, empties the suite store, the build records and tsc's build info, then runs `ts_toolchain.py sample pinned-2cpu warm tsc`. Every sample passed with no retry. The base is `170fee41`'s files.

**Warm-ups.** The first sample of a tree the Go cache does not hold compiles its test binaries: 22 to 31 compile processes, against 10 to 15, and 10 CPU-s more in the `cli` step alone. `warm` asks for a cache filled by the same tree, so such a sample is left out of every figure; `data/build-once.json` marks each `warm_up`.

### Round 4: the change as it is here

31 December 2026, 18:51 to 19:21. The change is this code, uncommitted on `2fb101ae`, before `fixture` and these docs. Each sample's tree records `2fb101ae` with changes, the base's being `170fee41`'s files, the patch taken off.

| Sample | Side | Load at start | Wall s | CPU s | tsc calls, CPU s |
| --- | --- | --- | --- | --- | --- |
| `20261231T185141` | Change, warm-up | 5.89 | 202.06 | 345.13 | 21, 5.96 |
| `20261231T185505` | Base | 6.30 | 195.23 | 338.58 | 27, 9.94 |
| `20261231T185829` | Change | 6.53 | 191.64 | 329.37 | 21, 6.30 |
| `20261231T190144` | Base | 7.11 | 196.78 | 338.19 | 27, 10.07 |
| `20261231T190503` | Change | 6.89 | 194.07 | 331.32 | 21, 6.10 |
| `20261231T190822` | Base | 6.02 | 191.01 | 339.01 | 27, 10.17 |
| `20261231T191136` | Change | 7.86 | 197.08 | 339.00 | 21, 6.06 |
| `20261231T191456` | Base | 6.47 | 194.16 | 337.51 | 27, 9.88 |
| `20261231T191816` | Change | 6.70 | 194.96 | 336.05 | 21, 6.51 |

| Measure, four a side | Base: median [min–max] | Change | Difference of medians |
| --- | --- | --- | --- |
| Wall s | 194.69 [191.01–196.78] | 194.51 [191.64–197.08] | −0.2: no change shown |
| CPU s | 338.38 [337.51–339.01] | 333.69 [329.37–339.00] | −4.7, the ranges touching |
| tsc CPU s | 10.00 [9.88–10.17] | 6.20 [6.06–6.51] | −3.8, no overlap |
| Node processes seen | 98 to 106 | 72 to 76 | About 28 fewer |

| Step, CPU s | Base | Change | Difference |
| --- | --- | --- | --- |
| `generate ./...` | 4.54 [4.51–4.80] | 4.33 [4.20–4.63] | −0.2; its tsc −0.3, no overlap |
| `-skip ^TestLive[A-O] ./internal/front/render`, with the unit tests | 44.19 [43.66–44.49] | 38.96 [38.58–39.13] | −5.2, no overlap |
| `./internal/front/web/simple` | 12.40 [12.31–12.44] | 11.84 [11.81–11.98] | −0.6, no overlap |
| The `cli` run | 7.62 [7.59–7.65] | 7.18 [7.07–7.40] | −0.4, no overlap |
| `./internal/browsertest` and `tsbuild` | 1.38 [1.37–1.41] | 1.51 [1.43–1.53] | +0.1 |
| `./sitegen/...` | 37.78 [37.42–38.38] | 37.34 [36.56–37.68] | −0.4, the ranges overlapping |
| The Chromium steps, `^TestLive[A-O]` and both `linemap` runs | 67.52, 68.90, 90.46 | 68.51, 69.34, 92.02 | +1.0, +0.4, +1.6, the ranges overlapping |

- **What is credited.** What holds in every pair: 3.8 CPU-s of tsc and 5.2 CPU-s of the unit-test step, with about 1 CPU-s more in `web/simple` and `cli`. The whole check's CPU falls 4.7 CPU-s in median: three of the four change samples lie below every base sample, and one touches the base's highest. Wall time does not move: the critical path is Chromium's and the component suites'.
- **Thin evidence.** Four samples a side. The Chromium steps vary by 1 to 2 CPU-s a sample, as much as the gain, so no whole-check figure is claimed beyond this round.

### Earlier rounds: drafts of the change

They were of other code, so they are not pooled with round 4. Each is four samples a side, or three, warm-ups left out.

| Round | Time | The change's code | Base CPU s | Change CPU s | Base wall s | Change wall s |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 16:47 to 17:21 | Each page compiled `common/`; no batch timeouts | 339.79 [336.84–340.17] | 332.13 [331.80–333.92] | 193.32 | 192.08 |
| 2 | 17:39 to 17:59 | Each page compiled `common/` | 338.60 [336.32–345.35] | 334.39 [334.09–334.68] | 193.79 | 195.07 |
| 3 | 18:21 to 18:48 | `common/` once; a never-ending test held a test slot 3 s, and the `Build` test ran tsc 11 times | 337.91 [337.37–339.68] | 332.97 [332.95–335.47] | 194.71 | 197.62 |

- In every round the change's median CPU is 4 to 8 CPU-s below the base's. Round 3's wall rose 2.9 s: its 3 s test, idle in one of the two slots of the render step, which rose 2.7 s. Round 4's 0.5 s deadline took that back.
- `candidate_v1`, one sample of a draft before round 1, at a load of 6.1, took 201.76 s and 355.45 CPU-s. Its store test ran tsc for 1.5 CPU-s and it ran two order batches; it is in no figure.

### Against wave 1 and the stretch targets

Wave 1's five samples at `8ff632fa` took 196.97 to 203.95 s and 354.4 to 359.4 CPU-s, and wave 2's at `763cea6f` 200.1 to 200.8 s and 354.7 to 357.5. This page's base took 189.6 to 200.9 s and 336.3 to 355.1 CPU-s on the same host a day on, so a gain is read against these base samples alone. Wave 1's unit tests ran 53 files in a process each; this base, 56. The stretch targets of under 5 s and 10 CPU-s are not reached, nor approached: the check stays near 195 s and 334 CPU-s.

`data/build-once.json` holds each sample, taken from its `sample.json` and `tsc.jsonl`, with no path of the checkout or the home folder. It holds its tree, load, steps, processes and tsc calls, every call for round 4 and their count and CPU for the rest, and round 4's distributions.

## What stays unmeasured

- CI, as [the report](report.md#ci) says. A cold `GOCACHE`. The suite store and the build records kept across runs, which every sample emptied first.
- Round 4's change predates `fixture` and its tests, which run in the pure batch's process.
- Four samples a side in round 4, not ten pairs; the host ran other work, at loads of 4.5 to 12.5 over the rounds.

## Run it

From the root of a checkout, in `nix develop`, with the change saved as one patch against the base, `git add -A && git diff --cached --binary 170fee41 > .tmp/build-once/candidate.patch && git reset`, and this as `.tmp/build-once/run.sh`:

```sh
#!/bin/sh
# One sample: base (the patch taken off) or cand (on), uncached.
set -eu
side=$1
cd "$(git rev-parse --show-toplevel)"
patch=.tmp/build-once/candidate.patch
applied=no
[ -e looprail/internal/front/ts/batch.ts ] && applied=yes
if [ "$side" = base ] && [ $applied = yes ]; then git apply -R "$patch"; fi
if [ "$side" = cand ] && [ $applied = no ]; then git apply "$patch"; fi
rm -rf looprail/.tmp/tsbuild
find looprail -path '*/assets/gen/*' \( -name '*.built' -o -name '*.tsbuildinfo' \) -delete
python3 nix/dev/ts_toolchain.py sample pinned-2cpu warm tsc ".tmp/build-once/$side"
```

Then alternate, one warm-up of each tree first, and read each sample's `sample.json` and `tsc.jsonl` under `.tmp/build-once/<side>/samples/tsc/`:

```sh
for s in cand base cand base cand base cand base cand; do sh .tmp/build-once/run.sh $s; done
```

For the processes at one and two CPUs, build the binary outside the checkout with `go test -c -o "$TMPDIR/render.test" ./internal/front/render`. Run it in `internal/front/render` under `taskset -c 2` or `-c 2,3`, with `GOMAXPROCS` to match, `CI=true` and a `--require` in `NODE_OPTIONS` that appends its process id to a file.
