# One browser for the whole web check

This page is task 5A of [#1983](https://github.com/SkyG-Org/LoopRail/issues/1983), [#2000](https://github.com/SkyG-Org/LoopRail/issues/2000), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). `looprail-dev check web` now starts one Chromium before its first test and stops it after its last, whether they pass or fail. It runs its packages in three `go test` calls rather than nine. Each binary lends its tests tabs from a pool rather than opening a tab and a context per page.

This page says how it runs, what keeps its tests apart, how it fails and tears down, which faults it still catches, which tests it runs, and what it costs on two CPUs.

Its base is `0d0f4cad`, all of wave 4. It changes no page and no test's assertions.

## How the check runs

- `check.nu`'s `web-tests` builds `browserd`, `internal/front/render/browsertest/browserd`, into the check's temporary folder. It starts it as a background job and waits at most a minute for the file where it writes the browser's DevTools address.
- Each run then sees that address in `LOOPRAIL_BROWSER`. A test binary that finds it set connects to that browser and launches none. As it ends, it disposes of every browser context it made and closes its connection.
- Each run passes `-shuffle=on` and `-p` of `web-threads`. A failed run does not stop the next one, and the check fails with every run's error.
- Once the runs end, the check sends `browserd` SIGTERM, waits at most a minute, and kills it if it is still there. `browserd` stops Chromium's whole process group, as a test binary stops its own, and prints what the browser did and used.
- The check prints each step's span, the browser's line and the CPU of all its processes, as the section below shows. A step's span also goes to its diagnostics.
- With no `chromium` on the PATH no browser is shared. Each binary's browser tests then skip, or fail when `CI` is set, as before.
- A binary with `LOOPRAIL_BROWSER` unset launches its own Chromium, as a `go test` of one package does, and as `check parity` does.
- The check prepares once: `go generate ./...` builds every page's scripts and packs before any run, as [the artifact interface](build-once.md#the-artifact-interface) of wave 3 says. No test binary rebuilds them: `tsbuild.Fresh` and `packfs.Fresh` hold each one to what was built, and `CompileChecks` reads each check suite from `.tmp/tsbuild/` once it is compiled.

| Wave 1's runs of `checks.web` | Now |
| --- | --- |
| 0 and 1, `render` split by `^TestLive[A-O]`; 2 and 3, `linemap` split by `^TestLineComponents$`; 4 to 6, `browsertest` with `tsbuild`, `progress` and `web/simple`; 8, `sitegen/...` | One `go test` of all of them, with no filter |
| None | `render/browsertest`, `-run ^(TestTheSuitesBrowser|TestAPooledTab)`: the shared browser's and the tab pool's own tests |
| 7, `cli`, the `TestRender` and `TestStatusWeb` tests | The same filter, unchanged |

- The two splits went in for a per-binary timeout on a loaded runner. Each binary keeps the 10-minute timeout, and no binary of the check comes near it: `render` takes 65 s on two CPUs. So `[split_coverage]` no longer lists `web`.
- `web-threads` is half the effective CPUs, at least one and at most three. `effective-cpus` is `GOMAXPROCS` when set, or else the fewer of the CPUs `nproc` counts and the smallest `cpu.max` quota of the check's cgroup and those above it.

## What the binaries and the tests share

One browser, and nothing in it. Each binary makes its own contexts, so no storage crosses binaries, even on the same `file://` origin. Within a binary, a test loads its pages in a tab it borrows with `browsertest.Pooled`. Each tab of the pool has a context of its own.

- As a test gives its tab back, the tab clears the local and session storage its page left and leaves the page for `about:blank`. A test that failed closes its tab and the tab's context instead.
- A tab whose history holds more than 25 entries is closed too: Chromium keeps 50, and a tab that kept every test's would push no new one.
- The next load in the tab sets the window's size, the emulated theme and reduced motion, and the viewport, as a load after the first in a `Tab` does. Focus, `:modal`, the scroll and the colour scheme never leaked in [the floor's probe](report.md#what-a-page-leaves-the-next).
- So a case that reads storage another case leaves sees none: the leaver's tab clears it before any other test loads there, and no other tab shares its context.
- What a borrowed tab keeps is its history: the pages before it, at most 26 entries. The two checks that go back through history, `live-state-view.ts` and `picker.ts`, load in tabs of their own, through `browseAlone` in `render` and `linemap`.
- The three tests that need their storage across a reload, `TestLiveFlat`, `TestLiveNotes` and `TestLivePanel`, keep the context `NewProfile` gives them. This follows [the ledger's isolation](ledger.md#isolation).

| What must not leak | What holds it | Test |
| --- | --- | --- |
| Storage between two binaries | A context of each binary's own | `TestTheSuitesBrowserKeepsEachBinaryApart`: one binary's page finds none of the local or session storage another's left |
| Contexts a binary left, a failed test's too | `detach` disposes of each context the binary made and has not disposed of | The same test: after the first binary ends, only the second's context is left, and after both, none |
| Storage, theme, reduced motion and size between two tests of a binary | The pool's clearing, and the next load's emulation | `TestAPooledTabIsLentAgainAsANewTab`: the next test gets the same tab and finds none of them |
| A history too full to push into | A tab past 25 entries is closed | The same test: after a page pushes 60 entries, the next test gets another tab and its push counts |
| What a failed test left | Its tab is closed with its context | The same test: a failed test's tab is not lent again |
| The browser past the check | `Server.Close` stops its process group and removes its folder | `TestTheSuitesBrowserKeepsEachBinaryApart`, and `TestTheSuitesBrowserNotesItsEnd` for a browser that ends early |
| A browser of one check in another, or in a standalone run | Each check starts its own `browserd`; a standalone binary launches its own | `TestTheSuitesBrowserMustAnswer`: a binary pointed at no browser fails, naming the variable, and launches none |

## Batching per page

- **Tabs and contexts.** Every helper that opened a tab per page, or a tab and a context, now borrows one: `browse`, `browseWithin`, `browseSizes` and `TestLiveEnd` in `render`, `browse` in `linemap`, and every page of `web/simple`, the CLI's header test and `TestThePagesInTheBrowser`. A binary holds at most as many tabs as it runs at once, two a binary on two CPUs. The shared browser opened 34 to 36 tabs in 27 to 29 contexts, against the base's 87 tabs in 49 contexts.
- **Loads stay.** Each load runs one check script on one fixture. Most of them change their page: they dive, press, push history and open modals. So a page cannot hold a second check, and the testkit runs one a page. Merging loads means rewriting the checks to undo what each does, which this change does not do.
- **Production state.** The pages load as before, from fixtures the Go renderers draw from recorded and faked runs. `TestLiveServed*` and the status pages are served by the real handlers. No test builds a layout by hand.
- **Sleeps.** `TestTheInstallScriptSendsOneEventPerRun` slept 300 ms after each run that must send nothing, in case a send came late. It now runs the script in a process group of its own and waits until that group has ended, at most 5 s. Then every send the script made has arrived or failed. The cases that send nothing end in 0.02 to 0.08 s. A fault that sends with telemetry off and says nothing fails it: "the collector got 1 posts, want 0".
- The one polling wait left in the check, `agreed` in `statusweb_parity_test.go`, polls two pages every 50 ms until they agree, within 30 s, and then reports how they differ.

## Failure, cancellation and teardown

`check_test.nu`'s "the shared browser serves the web runs and stops when one fails" holds `with-shared-browser` to a stand-in server. It covers a run that fails, a server that ends before it serves, one that never serves, one that ignores SIGTERM and one that exits 3 as it stops. Each fails the check with what the server said, and each leaves no job.

The real check, on 1 January 2027. The first two ran on the final tree. The SIGKILL ran before the tab pool went in, with the same runner and `browserd`:

| What was done | What happened |
| --- | --- |
| `shared-focus-leak`, below, put in `ts/simple/model.ts` | `TestPressingAStopInThePage` failed, and so did three of `render`'s tests that run the Node tests. The `cli` run still ran, `browserd` printed its line after each attempt, and the check failed after its rerun. No Chromium or `browserd` was left. |
| SIGINT to the check's process group 15 s in, as Ctrl-C sends | Every run failed with "Operation interrupted", and `browserd` stopped on the signal itself. No Chromium was left 6 s later. |
| SIGKILL to the check's `nu` | `browserd` saw its parent end and stopped Chromium within 3 s. The orphaned `go test` ran on, as it did before. |

- `check-runs` reruns an interrupted check, as it reruns every failed one. That is not this change's behaviour, and it stays.
- `TestEachRowIsDrawn` failed with no Chromium on the PATH, on the base too: its pages skipped, and its last check found no dive. It now skips, or fails when `CI` is set, as every browser test does.

## Four faults a shared browser still catches

`data/one-browser/faults.json` holds each fault's control and fault, each test run twice: once standalone, the binary launching its own Chromium, as wave 1's runs did, and once with `LOOPRAIL_BROWSER` naming a `browserd`. `faults-spec.json` holds the faults. A driver put each fault in, ran `go generate ./...`, ran the tests, and put the file back and generated again. It ran on 1 January 2027, at a load of 7.8, on this change's final tree, its Chromium tests in pooled tabs. Every control passed in both modes.

| Fault | Source | Test | Standalone | Shared |
| --- | --- | --- | --- | --- |
| A hidden stop: the line map's stops get `visibility: hidden` | `linemap/assets/linemap.css` | `TestTheKeyboardWalksTheLine`: "a stop is outside natural Tab order" | Failed | Failed |
| A focus leak: Close sends the focus to a panel, not back to the stop | `ts/simple/model.ts` | `TestPressingAStopInThePage`: "the focus did not go back to the stop" | Failed | Failed |
| An overflowing phone dialog: a sheet loses its `max-height` | `render/assets/css/modal.css` | `TestTheExpertModalsAnswerTheRunOnThePage`: "the tall request modal fits its content, so it checks no tall sheet" | Failed | Failed |
| Broken history: a move the line map should push replaces the entry | `ts/linemap/app.ts` | `TestEachRowIsDrawn`, T1: "a dive made 0 history entries" | Failed | Failed |

- The old tests and their replacements are the same tests: this change migrates runs, not assertions. So the table sets each one standalone against it in the shared browser.
- The first tries missed: `visibility: hidden` on the Simple page's `.hstop` and a sheet 130% wide passed every test named. So did `TestTheKeyboardWalksTheLine` against the history fault.
- `LOOPRAIL_BROWSER_REPLAY=updates,chips` ran `TestSimpleComponents`'s two replay groups in a shared browser, and both passed.

## Which tests run

`data/one-browser/discovery.json` compares the go test events of the base's sample `20270101T152139` and the change's `20270101T152357`, package by package and case by case. Every case of the base ran in the change, once, with the same outcome, and no case ran twice in either. The three `TestTheSuitesBrowser` tests and `TestAPooledTabIsLentAgainAsANewTab`, with its three subtests, are new.

| Package | Top-level tests, base and change | Cases with subtests |
| --- | --- | --- |
| `internal/front/render` | 110 | 305 |
| `internal/front/linemap` | 42; `TestEachRowIsDrawnInOneTab` skips in both | 505 |
| `internal/front/web/simple` | 89 | 129 |
| `internal/cli` | 36 | 44 |
| `sitegen/...`, six packages | 72 | 191 |
| `internal/browsertest`, `front/ts/tsbuild`, `front/progress` | 24 | 31 |
| `internal/front/render/browsertest` | 0, and 4 | 7 |

The strict negative tests, `TestTheNodeTestsRejectTheirFaults` and `TestTheSiteTestsRejectTheirFaults`, run in both, in `render` and `sitetest`. No sample records a cached test result: every call passes `-count=1`.

## Two CPUs, against the base and wave 1

`web_baseline.py sample pinned-2cpu warm`, three pairs, base and change alternating, after a warm-up of each, on 1 January 2027 at one-minute loads of 6.3 to 7.8. The base is a clone of `0d0f4cad` in the ignored `.tmp/`; the change, this checkout's final tree, with its code as committed here. Every sample was a clean first attempt. They are in `data/one-browser/base/` and `change/`. Wave 1's five are [the baseline's](report.md#the-whole-check), at `8ff632fa`.

| | Wall s, median [min–max] | CPU s | memory.peak MiB | Sampled RSS MiB | Go calls | Chromium launches | Peak processes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1 | 200.62 [196.97–203.95] | 357.40 [354.36–359.41] | 1,579 | 2,883 | 10 | 6 | 22 to 23 |
| Base, `0d0f4cad` | 138.39 [138.25–141.35] | 241.24 [241.04–242.22] | 1,426 | 2,766 | 10 | 6 | 22 to 23 |
| This change | 138.39 [137.84–140.06] | 238.92 [238.46–240.95] | 2,025 | 4,132 | 5 | 3: the shared one and two of its own tests | 37 to 38 |
| This change without `-shuffle`, one sample | 137.18 | 237.75 | 2,040 | 4,153 | 5 | 3 | 36 |
| This change, two binaries at once, one sample | 137.95 | 265.07 | 2,693 | 6,418 | 5 | 3 | 41 |

- Against wave 1 the check takes 31% less wall time and 33% less CPU, most of it from waves 2 to 4.
- Against its base this change takes the same wall time and 2.3 CPU-s less, 1.0%. Tab opening's wall time in the trace fell from 15.1 s to 7.2 to 8.1 s. Chromium took 78 to 80 CPU-s, against 86 to 88 in the shared browser before the pool, by `browserd`.
- That saving pays for the shuffle, about 1.2 s and 1.2 CPU-s by the one unshuffled sample. It also pays for the browser's and the pool's own tests, 2.6 s and 2.7 CPU-s with two launches, and building `browserd`, 0.35 s and 0.45 CPU-s.
- The merged run takes 129.9 s, against the base's 132.7 s over the same packages.
- Two binaries at once on two CPUs took the same wall time for 11% more CPU, from one sample. So `web-threads` keeps one binary at a time there.
- Memory is higher: each idle pooled tab keeps its renderer, and Chromium lives from the first run to the last. The peak, 2.0 GiB, is a quarter of the runner's 8 GiB.

| Step of the change, median [min–max] | Wall s | CPU s of the call |
| --- | --- | --- |
| `go generate ./...` | 1.02 [0.99–1.08] | 1.38 |
| `go build` of `browserd` | 0.35 [0.35–0.36] | 0.45 |
| The one `go test` of eight packages' worth of runs | 129.90 [129.28–130.50] | 143.80, Chromium left out |
| `render/browsertest`, the browser's and the pool's tests | 2.61 [2.53–2.62] | 2.69, with two launches |
| `cli`, its filter | 3.94 [3.90–4.77] | 5.64, Chromium left out |

## The browser against its 1.5 s allocation

What `browserd` and the trace measured in the change's three samples. Chromium's CPU counts in `browserd`'s process, not in the go calls. The base has no such line: each binary's Chromium counted in its own call.

| | This change | Base, the trace |
| --- | --- | --- |
| Launches | 1 for the check, 2 in its own tests; 0.27 to 0.32 s each | 6; 3.0 to 3.2 s in all |
| Contexts and tabs in the shared browser, by `browserd` | 27 to 29, 34 to 36 | – |
| Contexts, tabs, loads, harness protocol calls, by the trace | 30 to 32, 38 to 40, 123, 1,049 to 1,052 | 49, 87, 114, 876 to 878 |
| Opening tabs, wall in all | 7.2 to 8.1 s | 14.7 to 15.4 s |
| Teardowns | 146 to 150 ms in all | 449 to 462 ms in all |
| Chromium's wall and CPU | 136 to 138 s alive, 78.3 to 80.3 CPU-s | Not measured |
| Chromium's peak | 19 to 21 processes, 3.2 to 3.7 GiB resident, shared pages counted once per process | Not measured |

- The trace counts the server's own tests' two browsers: 3 contexts, 4 tabs and 4 loads. The pool's test adds 5 loads, so the pages' own are 114, as in the base. Each load after a tab's first adds 3 or 4 protocol calls, for its size, media and storage.
- The allocation is 1.5 s on two CPUs. [The floor](report.md#the-browser-floor) fits one launch and four light pages in one tab into it, in 1.04 s and 1.5 CPU-s. The check's browser lives 136 s and takes 79 CPU-s, 53 times the floor's CPU.
- What is left is the loads: 114 of the Expert, Simple and line map pages, about 61 s of the trace's wall time, as [Batching per page](#batching-per-page) says.
- The isolation that stays costs about 30 contexts and 38 tabs. Those are a context a pooled tab, the three tests that keep storage across a reload, and the two that go back through history. By the floor's derived costs, 90 CPU-ms a context and 210 a tab, that is about 11 CPU-s.
- The addresses `browserd` counts, 110, are the tabs' address changes: each navigation, each pushed path, and each park on `about:blank`.

## What this change leaves

- Fewer page loads: it needs checks that undo what they do, or a testkit that runs several checks on one page.
- Nothing here ran on the CI runner, the 2-CPU, 8 GiB container the bounds were written for. No sample had a cold `GOCACHE`.

## Run it

From the root of the checkout, in `nix develop`, with the base's clone in `.tmp/base`:

```sh
git clone -q --shared --no-checkout . .tmp/base && git -C .tmp/base checkout -q --detach 0d0f4cad
(cd .tmp/base && python3 nix/dev/web_baseline.py sample pinned-2cpu warm "$TMPDIR/samples/base")
python3 nix/dev/web_baseline.py sample pinned-2cpu warm "$TMPDIR/samples/change"
python3 nix/dev/web_baseline.py publish "$TMPDIR/samples/change" docs/contributing/web-baseline/data/one-browser/change
```

Repeat the two samples, alternating, after a warm-up of each. A clone in the run's `TMPDIR`, under `/run/user`, failed `TestPageScriptsLintCatchesEachRule`'s "a floating promise" case, so the base's clone is in `.tmp/`, which Git and `go ./...` ignore.
