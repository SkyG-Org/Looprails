# The TypeScript toolchain trial

This page compares compilers for the pages' TypeScript on the whole web check, for #1991, against [the wave 1 baseline](report.md). It covers tsc as the check runs it, tsc with its five page builds in one process, four per-file transpilers paired with tsc's strict check, and an ES-module slice run by Node and Bun. It changes no build and no check.

## The decision

| Question | Answer |
| --- | --- |
| The compiler | tsc 7, tsgo, stays the one compiler and checker. No transpiler replaces its emit of the namespace scripts. |
| The fastest compatible build observed | `tsc -b` of the five page projects in one process, in `go generate`: a two-CPU median of 202.6 s against `tsc -p`'s 206.3 s, three clean first attempts each, at loads of 7 to 42. It is an observation, not a ranking: the 3.7 s is more than its own build explains, and the loads differ. |
| The recommendation | tsc as today: five `tsc -p` runs in `go generate`, one a page, and tsc's checks of the suites in the tests. It needs 270 to 295 MiB at its peak, not 679 to 732, nothing to keep beside it, and no claim that rests on noise. |
| The fallback | `tsc -b`. It passes the whole check, 3 of 3 first attempts on each profile, with one tsc process for five, at 2.9 to 3.9 CPU-s against 3.0 to 3.2. It needs its build info removed, which the stamp would pack. |
| Without tsc | None is compatible with today's scripts: every per-file transpiler fails the check. Leaving tsc 7 means the module change below first. |
| A per-file transpiler on today's scripts | No-go. The check fails 41 to 67 tests on each one's output, and each one costs more CPU, as below. |
| Broad migration on this wave | No-go. No candidate saves CPU on today's scripts. The parts a module change could speed up, the unit tests and the page checks, cost 10.3 CPU-s, 2.8% of the two-CPU check. No saving is credited to them: the one-process runs of the unit tests found 408 of the 465 tests and failed 7. |
| A change of module format | Justified, but only as part of the build-once work of #1981, as [Changing the module format](#changing-the-module-format) says. |
| Its toolchain | tsc checks and declares, as now. esbuild's Go API, run by the stamp, joins each page's modules into one script: a new Go module, and no new process. Node runs the tests from their sources; Bun's one-process run was as incomplete as Node's, so it earns no credit for a second runtime. |

## What was measured

Most of the trial ran on `7598425f` with no tracked file changed, on 30 December 2026, on the host and the two profiles of [the baseline](report.md#the-machine). The trial adds only `nix/dev/ts_toolchain.py` and `nix/dev/ts_slice.py`, which the check does not run. `data/toolchain.json` holds every number below, as `ts_toolchain.py publish` wrote it, with each sample's revision and load.

- The transpilers' two-CPU samples, two tsc samples beside them, and the slice's and the faults' last runs are of `d0e448d1`, the branch with main merged in. Its merge changed no TypeScript and no tsconfig, only Go of `cli` and `run`; those runs held the trial's scripts changed.
- The bench's timed rounds ran before the stand-in's paths were fixed for a temp folder behind a symlink, which the bench's copy does not have.

| Tool | Version | From |
| --- | --- | --- |
| tsc | 7.0.2, Go | The dev shell |
| Node | 24.22.3 | The dev shell |
| Biome | 2.6.8 | The dev shell |
| Bun | 1.4.4 | The flake's nixpkgs, built into `.tmp/` |
| esbuild CLI | 0.27.2 | The flake's nixpkgs |
| esbuild Go API | v0.27.2 | A module of its own in `.tmp/`, outside `looprail/go.mod` |
| SWC CLI | `swc` 0.129.2, which says SWC 84.0.0 | The flake's nixpkgs |
| Oxc's transformer | rolldown 1.3.4's `transformSync` | The flake's nixpkgs |

- The flake's nixpkgs packages no Oxc transformer CLI; rolldown's Node binding carries it. Neither SWC's CLI nor Oxc's transformer has a way to drop comments or to make a script strict, so each gets an adapter, timed as part of its emit.
- The SWC adapter puts `"use strict"` first. The Oxc adapter does that too and turns each top-level `let` of a namespace into `var`. A top-level `let` is not on `window`, and a second script on the page cannot declare it again.
- The other candidates the issue names are all here. Deno, which nixpkgs has, was not tried: the issue does not name it.

## The whole check

`ts_toolchain.py sample` runs [the baseline's sample](README.md#how-a-sample-is-taken) with a stand-in for `tsc` first on `PATH`. It records every call. For a candidate, each call that emits JavaScript becomes tsc with `--emitDeclarationOnly`, or `--noEmit` where nothing declares, followed by the candidate when tsc passed. Every sample is a first attempt with the warm cache.

| Profile, compiler | Clean first attempts | Wall s: median [min–max] | CPU s: median [min–max] | memory.peak MiB | Sampled RSS MiB |
| --- | --- | --- | --- | --- | --- |
| pinned-2cpu, wave 1 at `8ff632fa` | 5 of 5 | 200.62 [196.97–203.95] | 357.4 [354.4–359.4] | 1,579 | 2,883 |
| pinned-2cpu, tsc | 3 of 3 | 206.3 [204.3–210.5] | 362.6 [360.9–376.9] | 1,625 | 2,902 |
| pinned-2cpu, `tsc -b` | 3 of 3 | 202.6 [200.8–202.9] | 360.6 [359.8–362.6] | 1,612 | 2,892 |
| pinned-2cpu, tsc at `d0e448d1` | 2 of 2 | 215.6 at a load of 17; 324.1 at 137 | 375.4; 514.4 | 1,594; 1,579 | 2,853; 2,843 |
| local, wave 1 | 5 of 5 | 38.90 [38.14–39.60] | 601.8 [590.3–609.6] | 8,009 | 16,829 |
| local, tsc | 3 of 3 | 39.0 [38.6–40.6] | 605.9 [600.9–611.5] | 7,607 | 15,461 |
| local, `tsc -b` | 3 of 3 | 39.4 [38.4–39.6] | 608.5 [598.8–613.2] | 8,011 | 16,402 |
| local, esbuild CLI | 0 of 1: 44 tests fail | 79, the retry included | 1,177 | 7,040 | 15,242 |
| local, esbuild Go API | 0 of 1: 44 tests fail | 77 | 1,151 | 7,087 | 14,936 |
| local, SWC | 0 of 1: 41 tests fail | 95 | 1,239 | 7,124 | 15,461 |
| local, Oxc | 0 of 1: 67 tests fail | 198 | 1,274 | 8,944 | 22,555 |

- The trial's revision ran 1% to 3% slower than wave 1 on two CPUs, in wall time and CPU, with other sessions on the host. The second tsc sample of `d0e448d1` ran while another job used about 14 CPUs, and measures that job as much as the check.
- `tsc -b`'s samples ran 3.7 s faster in median, more than its own build explains. `go generate`'s tsc takes 2.9 to 3.9 CPU-s with it and 3.0 to 3.2 without, and the host's load differed between samples, from 7 to 42 at the start.
- The local transpiler samples ran the check twice, as it runs a failed check once more, so they hold both attempts.

On two CPUs the check runs its `go test` runs one after another and stops at the first that fails. A transpiler's sample there is cut where the check starts its second attempt: a stand-in for `looprail-dev` ends its process group, so the scope's CPU and processes are the first attempt's.

| Two CPUs at `d0e448d1`, first attempt | esbuild CLI | esbuild Go API | SWC | Oxc | tsc, at a load of 17 |
| --- | --- | --- | --- | --- | --- |
| Load at the start | 67 | 54 | 39 | 28 | 17 |
| Where it ended | Run 0 failed | Run 0 failed | Run 0 failed | Run 0 failed | All nine runs passed |
| Wall s, CPU s | 39.9, 64.4 | 37.6, 61.4 | 35.8, 60.9 | 34.9, 43.6 | 215.6, 375.4 |
| `go generate`: wall s, CPU s | 4.9, 6.1 | 4.9, 5.8 | 3.8, 5.0 | 3.9, 5.3 | 3.4, 4.8 |
| Run 0, `render -run ^TestLive[A-O]`: wall s, CPU s | 34.8, 55.9 | 32.5, 55.2 | 31.8, 55.5 | 30.9, 37.3 | 47.1, 80.0 |
| Tests that failed | 14 | 14 | 14 | 27 | 0 |
| memory.peak MiB, sampled RSS MiB | 1,048, 2,754 | 950, 2,793 | 1,049, 2,713 | 883, 2,506 | 1,594, 2,853 |
| tsc processes | 7 | 7 | 7 | 7 | 27 |
| Distinct processes sampled: Node, Chromium, test binaries, compilers, go | 16, 4, 1, 2, 6 | 16, 3, 1, 1, 8 | 16, 6, 1, 1, 6 | 17, 4, 1, 2, 6 | 74, 18, 14, 12, 13 |

- So no transpiler has a two-CPU time of the whole check to set against wave 1's 200.6 s: each fails within 40 s, before 8 of its 9 runs.
- tsc's run 0 passes in 42.7 to 47.1 s on two CPUs in its four samples at loads of 7 to 42, and in 58.5 s at 137.

| Two CPUs, per sample | Wave 1 | tsc | `tsc -b` |
| --- | --- | --- | --- |
| tsc processes, by the stand-in | Not recorded | 27 | 23 |
| Their CPU s | Not recorded | 10.4 to 10.6 | 10.2 to 11.3 |
| `go generate`'s tsc CPU s | Not recorded | 3.04 to 3.22, five processes | 2.87 to 3.88, one |
| The largest tsc's RSS MiB, `go generate`'s | Not recorded | 270 to 295 | 679 to 732 |
| The tests' tsc CPU s | Not recorded | 7.25 to 7.56 | 7.32 to 7.45 |
| Distinct processes sampled: Node, Chromium, test binaries, compilers, go | 76, 18, 14, 12, 11 | 79, 16, 14, 12, 12 | 75, 17, 14, 11, 12 |
| Chromium launches, navigations, Node runs, by the trace | 6, 114, 39 | 6, 114, 39 | 6, 114, 39 |

- tsc takes 10.5 of the check's 362 CPU-s on two CPUs, 2.9%. Of its 27 calls, 17 emit JavaScript, about 7.6 CPU-s: the five page builds of `go generate` and 12 compiles of check suites in the test binaries, one of which fails on purpose. The other 10 only check or declare, and no transpiler takes their place.
- The sampler reads processes every quarter second, so it misses short ones. The stand-in's counts are exact.
- `ts_toolchain.py generation data/toolchain.json` computes the rows of `go generate` from each sample's tsc calls: the five calls of `-p` and a page's folder alone. An earlier version of this page counted sitegen's `-p testdata/browser` too, which a test runs with the same shape, 0.24 to 0.26 CPU-s a sample, and gave 3.29 to 3.46 and 3.11 to 4.13.

## Why the transpilers fail

Each transpiler compiles one file at a time. tsc compiles each page as one program of scripts, where a name in one file can be an export another file adds to a namespace. tsc writes it as `looprail.loopback.named` or `simple.pinOf`; a per-file transpiler leaves the bare name, which is undefined when the script runs.

| File | Names it reads bare from another file |
| --- | --- |
| `expert/model/live-model.ts` | `loopback.named` and `loopback.path`, of `looprail.loopback`, at five places |
| `expert/requests/live-grid.ts` | 20, such as `pasted`, `layout` and `checkList`, of `live-grid-model.ts` |
| `simple/page.ts` | 17, such as `pinOf`, `viewURL` and `hushesOf`, of `simple/model.ts` |
| `mcpapp/app.ts` | 29, such as `parseInputFields`, `draftOf` and `runOf`, of `mcpapp/model.ts` |
| `expert/state/live-design.ts` | `of`, of `page/design.ts` |

- Some of these names are types, which every transpiler drops. Those that are values fail as the check runs: `ReferenceError: pinOf is not defined` on the Simple page, and `loopback is not defined` in 5 of the 465 unit tests.
- No strict tsc check guards this layout. `--isolatedModules`, the flag that makes tsc refuse what a per-file compiler cannot read, fails every file with TS1280: namespaces are not allowed in global scripts.
- The check also holds the scripts' compiled text. `TestTheSimpleScriptsDefineNoGlobalButTheRoot` fails for all four, `TestPageIDsAreReserved` for all but SWC and `TestThePageCarriesNothingOfTheExpertPage` for both esbuilds. `TestCompileChecksTestkit` fails on the comments SWC and Oxc keep.
- 40 failing tests are common to all four, among them `TestPageModulesInNode`, `TestLiveComponents` and `TestSimpleComponents`.
- Oxc fails 27 more, most on `timed out waiting for the Line view`. Its transformer, not the adapter, causes them: it keeps an exported `let` of a namespace as a local. An assignment to it inside the namespace changes the local and never the namespace's property, and `export let x;` with no value never becomes one. `expert/page/line.ts` exports `let line` and assigns it later, so `looprail.pageLine.line` stays undefined for every script that reads it.

`transformSync` gives this for `namespace ns { export let v = 0; export function set() { v = 1; } export let w: number; w = 2; }`, before any adapter. esbuild and SWC write `ns.v = 1` and `ns.w = 2`:

```js
let ns;
(function(_ns) {
	let v = _ns.v = 0;
	function set() {
		v = 1;
	}
	_ns.set = set;
	let w;
	w = 2;
})(ns || (ns = {}));
```
- `--isolatedDeclarations`, which Oxc's declaration emit needs, fails with 44 errors in the Expert page, 15 in the Simple page, 15 in the MCP app and 17 in the line map. Each exported function needs its return type written out.

## The parts of the work

`ts_toolchain.py bench` copies the TypeScript trees into `.tmp/` and times each part there, five rounds a profile. Each round builds with every candidate, then runs the unit tests on what that candidate wrote. CPU is the process tree's, from `wait4`. Two-CPU times spread widely because the host was shared; the local ones are tighter.

| Part, CPU ms: two CPUs median [min–max], local median | tsc | esbuild CLI | esbuild Go API | SWC | Oxc |
| --- | --- | --- | --- | --- | --- |
| A tool's start, no work | 2.8, 3.3 | 2.0, 2.3 | 3.0, 3.2 | 1.2, 1.1 | 63.3, 54.9: Node and the binding |
| The five pages, as `go generate` builds them | 3,645 [2,976–5,988], 4,247 | 3,555 [3,092–5,739], 4,464 | 3,751 [3,262–5,902], 4,524 | 5,540 [3,187–5,615], 4,177 | 4,854 [3,290–6,351], 4,302 |
| Of which the candidate's own emit | – | 238, 513 | 214, 491 | 245, 194 | 890, 388 |
| Five check suites, as `browsertest` compiles them | 1,929 [1,701–3,325], 2,431 | 2,156, 2,586 | 2,258, 2,454 | 3,263, 2,379 | 2,321, 2,549 |
| The five pages again, `common/escape.ts` changed | 4,996 [3,164–5,656], 4,495 | 4,235, 4,458 | 3,857, 4,486 | 3,315, 4,322 | 3,484, 4,519 |
| The five pages with a type error in `escape.ts`: all fail | 3,212, 3,697 | 2,987, 3,572 | 3,063, 3,636 | 3,091, 3,606 | 3,066, 3,639 |
| The unit tests on its output, 53 files, one Node process each | 6,711 [5,626–9,507], 8,819 | 7,078, 8,899 | 8,045, 8,936 | 9,398, 8,975 | 7,540, 9,134 |
| Unit tests that pass | 465 of 465 | 460 | 460 | 460 | 460 |

- Each candidate pays tsc's check and declarations, which cost nearly what its full build does. For the Expert page on two CPUs: full build 1,136 CPU-ms, declarations only 1,118, check only 1,005.
- So tsc's own JavaScript emit of the Expert page costs 18 CPU-ms on two CPUs and 156 locally. Each candidate's emit of the five pages costs 194 to 890 CPU-ms, in processes of its own. The esbuild Go API took 137 ms within its process for the five pages on two CPUs and 63 ms locally, the part a stamp running it in-process would pay. These, and each candidate's emit above, are the medians of a round's pages summed, `parts` in the data.
- With one changed shared module, every page compiles it, so every candidate rebuilds and checks all five. `tsc -b` with its build info rebuilt them in 3,290 CPU-ms on two CPUs, 1,783 ms of wall time.

| Part, two CPUs | Wall ms | CPU ms | Peak RSS MiB |
| --- | --- | --- | --- |
| `tsc -b` of the five pages, fresh | 2,388 [1,556–2,954] | 4,299 [2,983–5,510] | 722 |
| `tsc -b` again, nothing changed | 7.6 | 10.2 | 28 |
| tsc of the Expert page, `--singleThreaded` | 752 | 856 | 207 |
| `tsconfig.test.json`, the tests' strict check | 435 | 625 | 215 |
| Biome's lint of `front/` | 1,188 | 2,328 | 172 |
| The stamp of the Expert page: `go run`, then the binary alone | 110, 75 | 122, 74 | 28 |
| One program of the four pages' scripts, no site, `--noEmit` | 1,560 to 2,500 | 1,570 to 1,750 | 243 |
| The same pages and the site as five programs, `--noEmit` | 4,380 to 6,030 | 4,330 to 4,890 | – |

The last two rows ran three times and twice by `taskset` on CPUs 2 and 3, outside the bench's scope. One program reads `common/` once, not once a page, and reports no error. It loses what a page's own program holds, that a page's script calls only what that page carries.

## The ES-module slice

`ts_slice.py` rewrites `common/escape.ts`, `values.ts`, `dom.ts` and `json.ts` into ES modules, and `escape.test.ts`, `values.test.ts` and `json.test.ts` to import them. tsc checks the slice strictly, with `erasableSyntaxOnly` and `verbatimModuleSyntax` added, which per-file stripping needs. `json.ts` imports `escape`, `values` and `dom`, so `escape` is the shared module.

| Step, two CPUs: wall ms, CPU ms | Today | The slice |
| --- | --- | --- |
| Strict check | tsc of the Expert page: 565, 1,007 | tsc of the slice: 324, 518 |
| The 21 tests | `node --test` on the compiled scripts: 237, 281 | `node --test` on the sources: 246, 289. `bun test`: 24, 32 |
| One script for the page | Joined in Go | esbuild `--bundle --format=iife --global-name=looprail`: 6, 6. `bun build --format=iife`: 4, 4 |

| What the bundle must keep | esbuild | Bun |
| --- | --- | --- |
| The same bytes from two builds | Yes, 26,729 bytes | Yes, 26,513 bytes |
| Offline and self-contained: it runs inline in a page under the line map page's policy, in headless Chromium, and the policy refuses nothing | Yes | Yes |
| The control: the same bundle with a `fetch`, then with an `import()`, of `https://example.invalid/` | Refused, by `connect-src` and by `script-src-elem` | The same |
| One global: what Chromium's window gains, over the names it had before the bundle | `looprail` alone | `looprail` alone, from an entry that sets it, as Bun's `iife` has no global name |
| Shared code carried once: `escape`'s table of entities | Once, and `json` escapes through it | Once |
| Order: in a copy whose modules each log their name as they run, with `json` first in the entry | `dom`, `escape`, `values`, then `json`, the order of `json`'s imports | The same |

- The page reports from its last script, which `--dump-dom` reads, and hears each refusal of the policy from its first. Chromium enforces the policy, as the controls show; jsdom, which an earlier run of the trial used, enforces none.
- A bundler that ran the modules in its entry's order would run `json` first, and the order row would fail.
- Today's 53 unit test files run in one Node process each, 6.7 CPU-s on two CPUs. In one process, `node --test --test-isolation=none` took 1.2 CPU-s and `bun test` 0.8, but both found only 408 of the 465 tests and failed 7, because the files share the one global `looprail` that `load.ts` fills. Those times are of a run that is not the same work, so no saving is drawn from them.
- The slice's modules hold no global, so its tests can share a process. The slice proves that only for its three files.

## Faults each test rejects

Each fault was put in `common/escape.ts` of the copy and taken out after. Exit 1 is a failure, the rejection wanted.

| Group | Old test | Replacement | `&` left as it is | A call to `looprail.escape.nope` | No fault |
| --- | --- | --- | --- | --- | --- |
| The slice's unit tests | `escape.test.ts` and `json.test.ts` through `TestPageModulesInNode` on tsc's scripts | The slice's tests under `node --test`, and under `bun test` | Old 1, Node 1, Bun 1 | Node 1 and Bun 1, as the call fails when it runs. tsc refuses the old scripts first | 0, 0, 0 |
| The slice's strict check | tsc of the Expert page | tsc of the slice | Both 0, not a type fault | Both 1 | Both 0 |
| A page built by each candidate | tsc -p | tsc declaring, then the candidate | Every candidate's build passes; `escape.test.ts` and `json.test.ts` fail on its output | Every candidate's build fails at its tsc step | The tests pass |

The whole check is a test of each candidate too: it rejects all four, as [The whole check](#the-whole-check) shows. No test moved: `looprail-dev check web` runs as it did, and the trial runs outside it.

## Changing the module format

- **What it buys.** A per-file transpiler becomes safe: `isolatedModules` can then guard it, which TS1280 rules out for namespace scripts. The unit tests could share a process, but a gain counts only once a batched run finds every test the separate runs do, passes them, runs each as isolated as before and fails on a stale script. One tsc program can check every page once, as the four pages' 1.6 to 1.8 CPU-s against five programs' 4.3 to 4.9 suggests.
- **What it keeps.** Each page imports what it uses, so its program still refuses a call to a script it does not carry. The bundle keeps the one global, the order and one copy of each shared module, as the slice's four modules showed.
- **What it costs.** Every namespace file and the bare reads above become imports, `load.ts` and `dom.ts` load modules, and the tests that read compiled text read the bundles. The Go side joins one bundle a page in place of a list of scripts.
- **Why not now.** The toolchain's share of the check is small: tsc's 10.5 CPU-s and the unit tests' 6.7 of the 362 CPU-s on two CPUs. The rest is Node's component suites and Chromium. A change worth that work goes with #1981, which builds once for every test.

Against the five-second budget of #1978, these parts alone exceed its 1.3 s for generation and validation on two CPUs. tsc's five pages take 3.6 CPU-s, Biome 2.3 and the tests' check 0.6. Even one program of every page leaves 1.5 CPU-s of checking with Biome's 2.3 CPU-s. The budget needs a measured reallocation before wave 3 commits to one.

## What stays unmeasured

- CI, as the baseline's [blocker](report.md#ci) says.
- Cold-cache samples. The cache holds Go builds, which no candidate changes.
- The eight runs after run 0 on two CPUs with a transpiler: the check stops at the first that fails.
- A whole page as modules: the slice is four files of `common/`. Bundling and checking the four pages as modules, the component suites on modules and Bun under jsdom are not measured.
- Modules whose top-level code reads another's: the slice's modules have none, so the order shows only when each ran.

## Run it

From the root of a checkout, in `nix develop`, on a quiet machine:

```sh
cd looprail && go generate ./... && cd ..
python3 nix/dev/ts_toolchain.py tools
python3 nix/dev/ts_toolchain.py bench pinned-2cpu .tmp/ts-toolchain/run 1
python3 nix/dev/ts_toolchain.py bench pinned-2cpu .tmp/ts-toolchain/run 4 --rounds-only
python3 nix/dev/ts_toolchain.py bench local .tmp/ts-toolchain/run 3
python3 nix/dev/ts_toolchain.py bench local .tmp/ts-toolchain/run 2 --rounds-only
python3 nix/dev/ts_toolchain.py bench pinned-2cpu .tmp/ts-toolchain/run 0
python3 nix/dev/ts_toolchain.py bench local .tmp/ts-toolchain/run 0
for c in tsc tsc-b tsc tsc-b tsc-b tsc; do python3 nix/dev/ts_toolchain.py sample pinned-2cpu warm $c .tmp/ts-toolchain/run; done
for c in tsc tsc-b tsc tsc-b tsc tsc-b; do python3 nix/dev/ts_toolchain.py sample local warm $c .tmp/ts-toolchain/run; done
for c in esbuild esbuild-go swc oxc; do python3 nix/dev/ts_toolchain.py sample local warm $c .tmp/ts-toolchain/run --whole; done
for c in esbuild esbuild-go swc oxc tsc; do python3 nix/dev/ts_toolchain.py sample pinned-2cpu warm $c .tmp/ts-toolchain/run; done
python3 nix/dev/ts_toolchain.py publish .tmp/ts-toolchain/run docs/contributing/web-baseline/data/toolchain.json
python3 nix/dev/ts_toolchain.py generation docs/contributing/web-baseline/data/toolchain.json
```

- `tools` needs the network once, for the flake's nixpkgs and the esbuild module. Nothing after it does.
- A bench round takes about 80 s on two CPUs and 55 s locally; with 0 rounds a bench runs the slice and the faults alone.
- A sample takes what [the baseline's](README.md#run-it) does. A transpiler's stops at the check's retry, about 40 s on two CPUs; with `--whole` it runs both attempts.
- Each sample with a candidate runs `go generate` with tsc after it, so the checkout's pages are tsc's again.
- `nix/dev/ts_toolchain_test.py` holds the cases of what the two scripts decide: the paths `publish` hides, a tsconfig's files, the stand-in's arguments, the cut at the retry, the summary, the calls `generation` counts as `go generate`'s and the slice's rewrite. The `tooling` check runs it.
