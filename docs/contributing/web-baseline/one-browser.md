# One browser for the whole web check

This page is task 5A of [#1983](https://github.com/SkyG-Org/LoopRail/issues/1983), [#2000](https://github.com/SkyG-Org/LoopRail/issues/2000), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). `looprail-dev check web` now starts one Chromium before its first test and stops it after its last, whether they pass or fail. It runs its packages in three `go test` calls rather than nine. This page says how it runs, what keeps its binaries apart, how it fails and tears down, which faults it still catches, which tests it runs, and what it costs on two CPUs.

Its base is `0d0f4cad`, all of wave 4. It changes no page and no test's assertions.

## How the check runs

- `check.nu`'s `web-tests` builds `browserd`, `internal/front/render/browsertest/browserd`, into the check's temporary folder. It starts it as a background job and waits at most a minute for the file where it writes the browser's DevTools address.
- Each run then sees that address in `LOOPRAIL_BROWSER`. A test binary that finds it set connects to that browser and launches none. As it ends, it disposes of every browser context it made and closes its connection.
- Each run passes `-shuffle=on` and `-p` of `web-threads`. A failed run does not stop the next one, and the check fails with every run's error.
- Once the runs end, the check sends `browserd` SIGTERM, waits at most a minute, and kills it if it is still there. `browserd` stops Chromium's whole process group, as a test binary stops its own, and prints what the browser did and used.
- The check prints each step's span, the browser's line and the CPU of all its processes, as the section below shows. A step's span also goes to its diagnostics.
- With no `chromium` on the PATH no browser is shared. Each binary's browser tests then skip, or fail when `CI` is set, as before.
- A binary with `LOOPRAIL_BROWSER` unset launches its own Chromium, as a `go test` of one package does, and as `check parity` does.

| Wave 1's runs of `checks.web` | Now |
| --- | --- |
| 0 and 1, `render` split by `^TestLive[A-O]`; 2 and 3, `linemap` split by `^TestLineComponents$`; 4 to 6, `browsertest` with `tsbuild`, `progress` and `web/simple`; 8, `sitegen/...` | One `go test` of all of them, with no filter |
| None | `render/browsertest`, `-run ^TestTheSuitesBrowser`: the shared browser's own tests |
| 7, `cli`, the `TestRender` and `TestStatusWeb` tests | The same filter, unchanged |

- The two splits went in for a per-binary timeout on a loaded runner. Each binary keeps the 10-minute timeout, and no binary of the check comes near it: `render` takes 65 s on two CPUs. So `[split_coverage]` no longer lists `web`.
- `web-threads` is half the effective CPUs, at least one and at most three. `effective-cpus` is `GOMAXPROCS` when set, or else the fewer of the CPUs `nproc` counts and the smallest `cpu.max` quota of the check's cgroup and those above it.

## What the binaries share

One browser, and nothing in it. Each binary makes its own contexts, its `Shared` profile among them, so no storage crosses binaries, even on the same `file://` origin. History and focus belong to a tab, which belongs to one test. Theme and reduced motion are emulated per tab, as before. So [the ledger's isolation](ledger.md#isolation) holds as it did: it compares storage only within one binary.

| What must not leak | What holds it | Test |
| --- | --- | --- |
| Storage between two binaries | A context of each binary's own | `TestTheSuitesBrowserKeepsEachBinaryApart`: one binary's page finds none of the local or session storage another's left |
| Contexts a binary left, a failed test's too | `detach` disposes of each context the binary made and has not disposed of | The same test: after the first binary ends, only the second's context is left, and after both, none |
| The browser past the check | `Server.Close` stops its process group and removes its folder | The same test, and `TestTheSuitesBrowserNotesItsEnd` for a browser that ends early |
| A browser of one check in another, or in a standalone run | Each check starts its own `browserd`; a standalone binary launches its own | `TestTheSuitesBrowserMustAnswer`: a binary pointed at no browser fails, naming the variable, and launches none |

The isolation a context costs stays: 49 contexts, one per test that opens `NewProfile` and one `Shared` per binary. By [the floor](report.md#the-browser-floor)'s derived unit costs that is about 4.4 CPU-s, and the 87 tabs about 18 CPU-s. A test that reads storage across a reload needs its own context, and one that reads `history.length` needs its own tab.

## Failure, cancellation and teardown

`check_test.nu`'s "the shared browser serves the web runs and stops when one fails" holds `with-shared-browser` to a stand-in server. It covers a run that fails, a server that ends before it serves, one that never serves, one that ignores SIGTERM and one that exits 3 as it stops. Each fails the check with what the server said, and each leaves no job.

The real check, on this change, on 1 January 2027:

| What was done | What happened |
| --- | --- |
| `shared-focus-leak`, below, put in `ts/simple/model.ts` | `TestPressingAStopInThePage` failed, and so did three of `render`'s tests that run the Node tests. The `cli` run still ran, `browserd` printed its line after each attempt, and the check failed after its rerun. No Chromium or `browserd` was left. |
| SIGINT to the check's process group 15 s in, as Ctrl-C sends | Every run failed with "Operation interrupted", and `browserd` stopped on the signal itself. No Chromium was left. |
| SIGKILL to the check's `nu` | `browserd` saw its parent end and stopped Chromium within 3 s. The orphaned `go test` ran on, as it did before. |

- `check-runs` reruns an interrupted check, as it reruns every failed one. That is not this change's behaviour, and it stays.
- `TestEachRowIsDrawn` failed with no Chromium on the PATH, on the base too: its pages skipped, and its last check found no dive. It now skips, or fails when `CI` is set, as every browser test does.

## Four faults a shared browser still catches

`data/one-browser/faults.json` holds each fault's control and fault, each test run twice: once standalone, the binary launching its own Chromium, as wave 1's runs did, and once with `LOOPRAIL_BROWSER` naming a `browserd`. `faults-spec.json` holds the faults. A driver put each fault in, ran `go generate ./...`, ran the tests, and put the file back and generated again. It ran on 1 January 2027, at a load of 5.6, on `0d0f4cad` with this change. Every control passed in both modes.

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

`data/one-browser/discovery.json` compares the go test events of the base's sample `20270101T134053` and the change's `20270101T133830`, package by package and case by case. Every case of the base ran in the change, once, with the same outcome, and no case ran twice in either. The three `TestTheSuitesBrowser` tests are new.

| Package | Top-level tests, base and change | Cases with subtests |
| --- | --- | --- |
| `internal/front/render` | 110 | 305 |
| `internal/front/linemap` | 42; `TestEachRowIsDrawnInOneTab` skips in both | 505 |
| `internal/front/web/simple` | 89 | 129 |
| `internal/cli` | 36 | 44 |
| `sitegen/...`, six packages | 72 | 191 |
| `internal/browsertest`, `front/ts/tsbuild`, `front/progress` | 24 | 31 |
| `internal/front/render/browsertest` | 0, and 3 | 3 |

The strict negative tests, `TestTheNodeTestsRejectTheirFaults` and `TestTheSiteTestsRejectTheirFaults`, run in both, in `render` and `sitetest`. No sample records a cached test result: every call passes `-count=1`.

## Two CPUs, against the base and wave 1

`web_baseline.py sample pinned-2cpu warm`, three pairs, base and change alternating, after a warm-up of each, on 1 January 2027 at one-minute loads of 4.0 to 8.7. The base is a clone of `0d0f4cad` in the ignored `.tmp/`; the change, this checkout's tree. Every sample was a clean first attempt. They are in `data/one-browser/base/` and `change/`. Wave 1's five are [the baseline's](report.md#the-whole-check), at `8ff632fa`. The change's samples predate three edits that run nothing more with Chromium on the PATH: the branch for none, the guard in `TestEachRowIsDrawn`, and `detach` running once.

| | Wall s, median [min–max] | CPU s | memory.peak MiB | Sampled RSS MiB | Go calls | Chromium launches | Peak processes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1 | 200.62 [196.97–203.95] | 357.40 [354.36–359.41] | 1,579 | 2,883 | 10 | 6 | 22 to 23 |
| Base, `0d0f4cad` | 139.35 [138.20–139.81] | 242.31 [241.47–243.41] | 1,351 | 2,804 | 10 | 6 | 22 to 25 |
| This change | 144.78 [142.57–147.36] | 248.69 [247.39–249.97] | 1,409 | 2,950 | 5 | 3: the shared one and two of its own tests | 32 to 34 |
| This change without `-shuffle`, one sample | 140.59 | 244.08 | 1,525 | 2,838 | 5 | 3 | 29 |
| This change, two binaries at once, one sample | 142.10 | 275.40 | 1,848 | 3,701 | 5 | 3 | 35 |

- Against wave 1 the check takes 28% less wall time and 30% less CPU, nearly all of it from waves 2 to 4.
- Against its base this change takes 5.4 s and 6.4 CPU-s more, 3.9% and 2.6%. Of that, the shuffle costs about 4 s and 4.6 CPU-s by the one unshuffled sample. It starts a long parallel test late in a binary, and the binary then waits on it.
- The launches it saves, five at about 0.5 s each, pay for the server's own tests, 1.9 s and 2.7 CPU-s with their two launches, and building `browserd`, 0.36 s and 0.45 CPU-s. The rest is in the merged run: base 132.9 s over the same packages, change 136.8 s.
- Two binaries at once on two CPUs took 2% less wall time for 11% more CPU, from one sample. So `web-threads` keeps one binary at a time there.
- Peak processes are higher because Chromium lives from the first run to the last, with its renderers.

| Step of the change, median [min–max] | Wall s | CPU s of the call |
| --- | --- | --- |
| `go generate ./...` | 0.96 [0.96–1.11] | 1.28 |
| `go build` of `browserd` | 0.36 | 0.45 |
| The one `go test` of eight packages' worth of runs | 136.75 [134.21–137.36] | 144.44, Chromium left out |
| `render/browsertest`, `^TestTheSuitesBrowser` | 1.85 [1.80–2.01] | 2.73, with its two launches |
| `cli`, its filter | 4.24 [4.18–6.19] | 5.77, Chromium left out |

## The browser against its 1.5 s allocation

What `browserd` and the trace measured in the change's three samples. Chromium's CPU counts in `browserd`'s process, not in the go calls. The base has no such line: each binary's Chromium counted in its own call.

| | This change | Base, the trace |
| --- | --- | --- |
| Launches | 1 for the check, 2 in its own tests; 0.28 to 0.33 s each | 6; 3.2 s in all |
| Contexts, tabs, loads, harness protocol calls, by the trace | 52, 91, 118, 906; its own tests' two browsers hold 3, 4, 4 and 28 of them | 49, 87, 114, 880 |
| Contexts and tabs in the shared browser, by `browserd` | 49, 87 | – |
| Teardowns | 151 ms in all | 449 ms in all |
| Chromium's wall and CPU | 141 to 146 s alive, 85.7 to 88.5 CPU-s | Not measured |
| Chromium's peak | 15 processes, 2.5 GiB resident, shared pages counted once per process | Not measured |

- The allocation is 1.5 s on two CPUs. [The floor](report.md#the-browser-floor) fits one launch and four light pages in one tab into it, in 1.04 s and 1.5 CPU-s. The check's browser lives 141 s and takes 86 CPU-s, 57 times the floor's CPU.
- The launches are now 0.3 s of it. What is left is the inventory: 87 tabs and 118 loads of the Expert, Simple and line map pages. Cutting that needs the pages' assertions batched into fewer loads, which this change does not do.
- The addresses `browserd` counts, 105, are the tabs' address changes, each navigation and pushed path. The trace's 118 loads are the harness's own, each with its protocol calls.

## What this change leaves

- Batching related assertions per page, fewer tabs and loads, and entering the layouts through production state, proposal step 2. No load was merged, so the browser's CPU did not fall.
- The sleeps that remain poll for state with a deadline: `install_test.go`'s wait for the background send, and its 300 ms wait for one that must not come. No web test sleeps to wait for the page.
- CI: nothing here ran on the runner. A cold `GOCACHE`.

## Run it

From the root of the checkout, in `nix develop`, with the base's clone in `.tmp/base`:

```sh
git clone -q --shared --no-checkout . .tmp/base && git -C .tmp/base checkout -q --detach 0d0f4cad
(cd .tmp/base && python3 nix/dev/web_baseline.py sample pinned-2cpu warm "$TMPDIR/samples/base")
python3 nix/dev/web_baseline.py sample pinned-2cpu warm "$TMPDIR/samples/change"
python3 nix/dev/web_baseline.py publish "$TMPDIR/samples/change" docs/contributing/web-baseline/data/one-browser/change
```

Repeat the two samples, alternating, after a warm-up of each. A clone in the run's `TMPDIR`, under `/run/user`, failed `TestPageScriptsLintCatchesEachRule`'s "a floating promise" case, so the base's clone is in `.tmp/`, which Git and `go ./...` ignore.
