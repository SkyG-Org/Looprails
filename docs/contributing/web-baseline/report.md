# The web check's baseline: results

This page gives what [the procedure](README.md) measured on main at `8ff632fa`, on 29 December 2026. The tree measured adds only the trace and `TestBrowserFloor` of `internal/front/render/browsertest`, which the web check does not run, and the two scripts of `nix/dev/`. Every sample passed on its first attempt, with no retry, timeout or failed load. Their files do not record the revision or the tree's changes; only this page does. Those of the probe, the one-tab run and the probe's cost do, as [What measuring costs](#what-measuring-costs) says.

It stays wave 1's baseline, which later waves compare against, so it describes that revision, not the check now. #1995 cut runs 2 and 3, the line map's, as [the line map's models](../../../looprail/internal/front/ts/linemap/line/README.md#what-the-suites-cost) say.

## The machine

| | Value |
| --- | --- |
| Host | AMD Ryzen AI Max+ 395, 16 cores and 32 threads, 125 GiB, Linux 6.18.67, no other quota on the user's scope |
| Tools | Go 1.27.5, Node 24.22.3, Chromium 158.0.8127.88, tsc 7.0.2, Biome 2.6.8, nu 0.117.0, jsdom from `nix/dev/page-tests/package-lock.json` |
| `local` scope | Affinity 0-31, `cpu.max` max, `memory.max` max |
| `pinned-2cpu` scope | Affinity 2-3, `cpu.max` max, `memory.max` 8589934592, no throttling, `GOMAXPROCS=2`, `CI=true` |
| Load at each sample's start | 4 to 33 on 32 threads, mostly the tail of the sample before. Other sessions ran on the host, and `taskset` keeps them off no CPU. |

## The whole check

Wall time is from entry to exit of `looprail-dev check web`, and CPU is the scope's.

| Profile, cache | Clean first attempts | Wall s: min, median, max | CPU s: min, median, max | memory.peak MiB, median | Sampled RSS MiB, median |
| --- | --- | --- | --- | --- | --- |
| local, warm | 5 of 5 | 38.14, 38.90, 39.60 | 590.3, 601.8, 609.6 | 8,009 | 16,829 |
| local, cold | 5 of 5 | 52.38, 52.45, 54.69 | 782.6, 787.8, 800.8 | 8,459 | 17,324 |
| local, warm, plain | 3 of 3 | 39.07, 39.30, 40.70 | 587.4, 614.9, 631.2 | 8,874 | 19,809 |
| pinned-2cpu, warm | 5 of 5 | 196.97, 200.62, 203.95 | 354.4, 357.4, 359.4 | 1,579 | 2,883 |
| pinned-2cpu, cold | 5 of 5 | 239.07, 239.76, 244.99 | 430.4, 431.6, 438.3 | 1,964 | 2,879 |

- Two CPUs give ten CPU-seconds in five seconds. A warm two-CPU run spends about 36 times that, and a cold one 43 times.
- The cold build adds about 74 CPU-s on two CPUs and 186 CPU-s locally, which compile in parallel and so cost 39 s and 14 s.
- The local run spends 244 CPU-s more than the pinned one for the same tests. With 32 CPUs, `browsertest.Lanes()` splits the component suites into 8 Node processes each, not 2, and each process compiles and loads the same pages again.

## What measuring costs

Three two-CPU warm samples with the storage probe measured the harness, on 30 December 2026 at `cae19a31`. The code of that commit, with no tracked file changed, took these samples, the probe-cost run and the one-tab run, and wrote each of their files. Each file of `data/probe/` records that as its `tree`, `data/probe-cost.json` as its `tree` too, and `data/one-tab.json` in its first fields.

Their `dirty` is false when `git status` lists no change to a tracked file; it does not look at untracked files.

That revision adds to the tree measured above this folder, the scripts of `nix/dev/` and their test, links and comments in two docs and `go-packages.toml`, and the trace's probe, records, `TestProbeCost` and `TestEachRowIsDrawnInOneTab`, which the web check does not run. The summary is `data/probe.json`.

| What the harness adds | Where it counts | Measured in the probed samples: min, median, max over the three |
| --- | --- | --- |
| The go stand-in: ten Python starts, and copying and parsing 1.08 MiB of test events | The scope's CPU beyond the go calls | 0.38, 0.38, 0.39 CPU-s; 50 ms or less a call |
| test2json, which `go test -json` runs within each call and the plain check does not | Each go test call's CPU | Not measured in the call. `go tool test2json` run apart on the text of each call's events takes 0.03 CPU-s in all, 10 ms or less a call; that text lacks the framing marks the test binary writes, so this is the parse of the same output, not the call's own |
| Writing the trace's 433 lines within the test binaries | Each go test call's CPU | 0.02 s of wall time in all, 10 ms or less a binary: wall time only |
| The probe: an evaluation a load and a script a tab, through the protocol | Each go test call's CPU, and Chromium's | 0.42, 0.42, 0.92 s of wall time in all, waiting on Chromium included |

Two more parts of the trace are not measured at all: reading each Node run's rusage once it exits (`usage` in `trace.go`), and the session that counts each protocol call a load sends (`counted` in `trace.go`).

The baseline's samples ran the trace without the probe, at `8ff632fa`, and recorded neither the stand-in's CPU nor their revision. Their harness is not measured. Carried over from the probed samples, the stand-in, the parse apart and the trace's writes come to about 0.43 s: 0.12% of their 357 CPU-s. That is an approximation from another revision, not a bound.

`TestProbeCost` measured the probe's calls on two CPUs, a thousand of each in a row, by Chromium's process group and the test's own CPU. `data/probe-cost.json` holds the run at `cae19a31`; the run before it, on the clean tree of `523d666d`, is that file at `cae19a31` in git. `/proc` counts in 10 ms ticks, so a call reads to 0.01 ms.

The two runs differ by up to 0.08 ms a call of Chromium CPU, as much as some calls cost: an empty evaluation, the control, read 0.06 ms in the first and 0.04 in the second, and the probe's script 0.09 and 0.16. So the table gives both runs, and every sum below holds only to that spread.

| Call | Chromium CPU ms a call, the two runs | Go CPU ms a call | Calls a sample | Chromium and Go CPU-s a sample |
| --- | --- | --- | --- | --- |
| The evaluation after a load | 0.09, 0.14 | 0.05 | 114 | 0.02 |
| The script a tab adds | 0.18, 0.10 | 0.05 | 87 | 0.01 to 0.02 |
| The script's run in a document, a whole evaluation | 0.09, 0.16 | 0.05 | 114 and their frames | 0.02 for 114 |
| A get through the wrapper, over one without | 0.0003, none seen | – | about 962 | – |
| A set through the wrapper, over one without | None seen in either | – | 201 | – |

- The probe costs 0.05 to 0.07 CPU-s a sample, summed call by call over the two runs. Its 0.42 s of wall time is mostly the wait for a busy Chromium.
- So the parts of the probed samples' harness that were measured add to about 0.5 CPU-s, the parse taken apart and the trace's writes by their wall time. The two unmeasured parts are not in it.
- The probed samples took 357.8 to 363.6 CPU-s, and the baseline's 354.4 to 359.4. These are three samples and five, of two revisions, on a shared host, so the difference bounds nothing: it is not the harness's cost.
- `go generate` runs no test, no trace and no conversion, and a go call's CPU leaves the stand-in out. So its 4.31 CPU-s, and the 6.0 CPU-s floor below, hold none of the harness.
- A go test call of the baseline holds its binary's trace writes, its conversion and the unmeasured parts. By the probed samples' figures, the first two are 0.02 CPU-s or less a call.
- The three plain local samples in the table above ran after the traced ones, not beside them, so they bound nothing.

## Each run of `checks.web`

Each run is one `go test` the web check started: its timing owner. The index is its place in `checks.web` of `nix/dev/go-packages.toml` at `8ff632fa`. [One browser](one-browser.md#how-the-check-runs) maps these runs to the three the check runs now. "Binary" is the median time from the call to its test binary's start, so compiling and linking. CI is the package's time in the passing second attempt of the one CI job on `8ff632fa`.

| # | Run | pinned warm wall s, median [min–max] | CPU s | Binary s | pinned cold wall s | local warm wall s | local CPU s | CI s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| – | `go generate ./...` | 2.81 [2.78–3.59] | 4.31 | – | 10.97 | 2.24 | 6.88 | – |
| 0 | `render`, `-run ^TestLive[A-O]` | 42.00 [40.98–44.31] | 72.65 | 0.32 | 52.57 | 21.15 | 130.39 | 41.6 |
| 1 | `render`, `-skip ^TestLive[A-O]` | 24.85 [24.06–25.47] | 43.79 | 0.32 | 24.35 | 16.83 | 74.53 | 24.6 |
| 2 | `linemap`, `-run ^TestLineComponents$` | 39.19 [37.79–39.85] | 74.43 | 0.41 | 43.43 | 15.65 | 140.50 | 40.5 |
| 3 | `linemap`, `-skip ^TestLineComponents$` | 51.96 [51.18–52.37] | 96.77 | 0.43 | 51.67 | 16.71 | 151.24 | 51.4 |
| 4 | `browsertest` | 0.78 [0.78–0.84] | 1.29 | 0.12 | 0.94 | 0.57 | 1.65 | 0.7 |
| 5 | `front/progress` | 0.28 [0.27–0.32] | 0.34 | 0.27 | 0.40 | 0.29 | 0.57 | 0.0 |
| 6 | `web/simple` | 9.30 [9.23–9.51] | 13.05 | 0.47 | 12.42 | 10.68 | 18.82 | 7.9 |
| 7 | `cli`, the `TestRender` and `TestStatusWeb` tests | 5.04 [4.92–5.07] | 8.13 | 0.75 | 14.73 | 4.74 | 13.24 | 4.1 |
| 8 | `sitegen/...` | 24.09 [22.87–24.24] | 39.25 | 0.77 | 27.08 | 10.07 | 56.63 | 21.4 |

- The go calls hold all but 2.1 to 6.6 CPU-s of a pinned sample. The rest is the dev shell's `nu`, the scope's wrapper and the go stand-ins. The baseline's samples did not record the stand-ins' share; in the probed samples it is 0.38 to 0.39 CPU-s, as [What measuring costs](#what-measuring-costs) says.
- Linking the nine warm test binaries takes 3.8 to 4.0 s of wall time in all on two CPUs.
- The CI times agree with the pinned profile within about 20%, but they come from one job; see [CI](#ci).

## The critical path

- **Two CPUs.** `web-threads` gives one thread under `GOMAXPROCS=2`, so the runs follow one another: generate, then runs 0 to 8 in order. The path is all of it, and the wall time, 200.6 s, is the CPU, 357.4 CPU-s, over two CPUs, plus 12%. Nothing waits on anything but the CPU.
- **Local.** Three runs go at once. The last to end is generate (2.3 s), then run 0 (to 23.5 s), run 7 (to 28.5 s) and run 8 (to 38.9 s). Runs 2 and 3 end at 34.8 s on a second chain.
- Within a run on two CPUs, the slowest tests are `TestEachRowIsDrawn`, 40.1 s, and `TestRowComponents`, 33.0 s, in run 3. Run 2 is the one test `TestLineComponents`, whose batches take 39 s. Run 0's 28 tests run side by side, none over 3.7 s, and they take 42 s together.
- In run 8 the tests themselves take a few seconds: most of its 24 s is building the site in the packages' `TestMain`, which the events do not attribute.

## Startup, pages, assertions and shutdown on two CPUs

The trace of the five pinned warm samples. Wall times overlap where tests run side by side.

| Work | Count per sample | Wall s, median [min–max] over samples | One span, ms: median [min–max] |
| --- | --- | --- | --- |
| Chromium launches | 6: `render` 2, `linemap`, `simple`, `cli`, `sitetest` | 2.99 [2.96–3.14] | 538 [264–736] |
| Browser contexts | 49 | 0.38 [0.30–0.44] | 6 [3–80] |
| Tabs | 87 | 14.90 [14.29–15.45] | 173 [56–366] |
| Page loads, navigations | 114 | 60.68 [59.79–60.73] | 377 [65–3,215] |
| Harness protocol calls | 876 [873–878] | – | 7 per load |
| Chromium teardowns | 6 | 0.46 [0.43–0.47] | 73 [53–104] |
| Node processes, jsdom or none | 39 | 213.3 [210.7–213.7] | 203.3 CPU-s [200.2–205.1] in all; one process peaks at 550 MiB |

- Node is 57% of the two-CPU CPU. `TestLineComponents` uses 73.3 CPU-s in 2 processes, `TestRowComponents` 60.1 in 2 and `TestLiveComponents` 35.4 in 7. `TestLiveStateViewTruncatedHistory` uses 6.1, and every other Node run 3.1 or less.
- The smallest Node run, one jsdom page, uses 0.50 CPU-s and 0.48 s.
- The pages that cost most are `TestEachRowIsDrawn`'s 8 loads, 14.2 s, `TestTheKeyboardWalksTheLine`'s 8, 5.6 s, and `TestTheWalkHoldsStillUnderReducedMotion`'s 4, 3.0 s.
- Locally the counts are the same but for Node, 51 processes, and the same pages take 140 s of load time: 32 tabs at once contend for the CPU.
- The trace gives no Chromium CPU within the check: it counts in its test binary's call. [The floor](#the-browser-floor) measures it alone.

## The browser floor

`TestBrowserFloor` loads four real pages, the line map of `docs/examples/tidy/tidy.toml` and of `.agents/looprails/file-issue.toml`, each at 390×844 light and 1440×1000 dark. On each, a probe focuses the first control, opens and closes a native modal dialog, scrolls 600 px, reads the colour scheme, and pushes a history entry and goes back. Five rounds each load the pages in order and then reversed, so each strategy has ten rounds.

| Strategy | Launches, contexts, tabs, navigations per round | pinned wall ms, median [min–max] | pinned Chromium CPU ms | local wall ms | local Chromium CPU ms |
| --- | --- | --- | --- | --- | --- |
| A browser per page | 4, 4, 4, 4 | 2,946 [2,829–3,011] | 4,160 [4,030–4,310] | 1,650 | 4,290 |
| A context per page, one browser | 1, 4, 4, 4 | 1,521 [1,487–1,605] | 2,355 [2,310–2,490] | 885 | 2,445 |
| A tab per page, one context | 1, 1, 4, 4 | 1,346 [1,283–1,391] | 2,085 [2,010–2,160] | 792 | 2,170 |
| One tab for every page | 1, 1, 1, 4 | 1,038 [957–1,062] | 1,455 [1,380–1,520] | 642 | 1,555 |

- Chromium CPU is the browser's process group, with the children it reaped, read from `/proc` before teardown. The test's own Go CPU adds 53 to 163 ms.
- Each strategy makes 30 harness protocol calls a round, and one tab for every page 34.
- On two CPUs one launch takes 278 ms and its teardown 73 ms. A load in a reused tab takes 108 ms, a new tab 103 ms and a new context 8 ms.
- By the differences between the strategies, a launch with its teardown costs about 600 CPU-ms, a tab 210, a context 90 and a probed load 160. These are derived, not measured one by one.

**The minimal sample against the full inventory.** One browser and one tab load these four pages on two CPUs in 1.04 s and 1.5 CPU-s, inside the proposed 1.5 s browser share. The check's inventory is 6 launches, 49 contexts, 87 tabs and 114 loads. At the floor's unit costs that is about 34 CPU-s of Chromium alone, on pages lighter than the Expert page. In the check, a load's median is 377 ms, not 108.

## What a page leaves the next

Each probe reads what a page before it left, before it writes its own. Of 40 loads per strategy, 10 are first in their round.

| Strategy | localStorage | sessionStorage | Focus | History length |
| --- | --- | --- | --- | --- |
| A browser per page | None | None | None | None |
| A context per page | None | None | None | None |
| A tab per page, one context | 30 of 30 later loads read the page before's value | None | None | None |
| One tab for every page | None: `Tab` clears both storages before each load | None | None | 30 of 30 later loads see the entries before them |

- The leaks are the same in both orders; only which page's value leaks changes.
- A case that reads storage another page may write needs a context of its own, or a tab that clears storage. A case that reads `history.length` or goes back needs a tab of its own.
- Focus never leaked, and every probe found real focus, `:modal`, the scroll and the colour scheme it asked for. A case that needs only those can share a tab.
- [The ledger's isolation](ledger.md#isolation) applies these to each Chromium case of the check.
- The probe focuses by script, not by key presses, so this does not measure `Input.dispatchKeyEvent`.

## CI

`data/ci-web.json` holds the `check web` job of the last 20 main-checks runs on main, but two the API refused.

| Revision | Runner | Check step | First attempt |
| --- | --- | --- | --- |
| `8ff632fa`, measured here | hl-fwdesk-runner-1 | 372 s | Failed: `TestLiveKeys/1440,1000`, `context deadline exceeded` after 160 s; the retry passed in 202 s |
| `0a1f5795` | hl-fws1-runner-1 | 469 s | Passed |
| `c6c45a7b` | hl-fws1-runner-2 | 471 s | Passed |
| `99e8d417` | hl-minipc2-runner-1 | 854 s | Passed |
| `6ec5d347` | hl-fws1-runner-1 | 582 s | Passed |
| `0551d468` | hl-fws1-runner-1 | 606 s | Passed |

- Of the 18 jobs, 11 ran the check a second time: one then passed, five failed again and five were cancelled by a newer push. The first failures include `TestTheGenViewAtAPhonesWidthInEachTheme`, `TestThePagesInTheBrowser/guide-1280-light` and `TestLiveEnd/320`.
- The jobs ran on seven runners of three hosts' names, side by side with the other checks of the matrix.

**Blocker.** There is one CI sample of the measured revision, and its first attempt failed. Five first attempts of `check web` on `8ff632fa`, on one runner kind with its CPU model, quota and load, need main-checks dispatched on it, which this change cannot do. Until then the two-CPU numbers here are the pinned profile's, and CI's are not known.

## The ten CPU-second ceiling

Measured lower bounds on two CPUs, warm, each of which a five-second check pays at least once as it runs today:

| Cost | Measured | Share of 10 CPU-s |
| --- | --- | --- |
| `go generate ./...` | 4.31 CPU-s, 2.81 s | 43% |
| The dev shell's `nu` and the check's wrapping | 2.1 to 6.6 CPU-s over the go calls, of which the go stand-ins took 0.4 in the probed samples | 17% to 62% without the stand-ins |
| Linking nine test binaries | 3.8 to 4.0 s of wall time; CPU not split from the call | – |
| One Chromium launch and teardown | 351 ms wall; about 0.6 CPU-s, derived | about 6% |
| One Node process with one jsdom page | 0.50 CPU-s, 0.48 s | 5% |

- Generation and orchestration alone take 6.0 CPU-s or more without the stand-ins, before any test. The browser share fits one browser and a handful of pages, and the Node share a few processes. The present 39 Node processes, 114 loads and nine test binaries do not fit.
- These are floors of today's tools: a cached or skipped `go generate` would change the first row, which #1978 does not allow.

## What stays unmeasured

- CI, as [the blocker](#ci) says.
- A quota-limited profile with every CPU visible, as on CI: its samples were stopped, and none is reported.
- Chromium's and Go's CPU within each test binary of the check, and the CPU of linking apart from compiling.
- The harness's own cost in the baseline's samples, test2json's within a call, the trace's CPU apart from its wall time, the Node runs' rusage reads and the counting of protocol calls, as [What measuring costs](#what-measuring-costs) says.
- Each assertion's cost inside a Node process or a page: the trace stops at the process and the load.
- Fixture creation and site building, which run inside tests and `TestMain` and are not split from them.
- The frames the probe's script runs in, which the trace does not count: at 0.09 to 0.16 ms each, by the two runs of `TestProbeCost`, ten a load would add 0.10 to 0.18 CPU-s.
- chromedp's own protocol calls, and real key presses in the floor.
- Memory: `memory.peak` holds page cache, and the sampled RSS counts shared pages once per process. No sample came near the 8 GiB limit.
