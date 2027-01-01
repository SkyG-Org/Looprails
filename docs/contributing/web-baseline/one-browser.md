# One browser for the whole web check

This page is task 5A of [#1983](https://github.com/SkyG-Org/LoopRail/issues/1983), [#2000](https://github.com/SkyG-Org/LoopRail/issues/2000), under [#1978](https://github.com/SkyG-Org/LoopRail/issues/1978). `looprail-dev check web` now starts one Chromium before its first test and stops it after its last, whether they pass or fail. It runs its packages in three `go test` calls rather than nine. Each binary lends its tests tabs from a pool. A check that asserts one page at several sizes or themes takes them as looks in one load.

This page says how the check runs, what keeps its tests apart, which loads it merged, how it fails and tears down, which faults it still catches, which tests it runs, and what it costs on two CPUs.

Its base is `0d0f4cad`, all of wave 4. It changes no page.

## How the check runs

- `check.nu`'s `web-tests` builds `browserd`, `internal/front/render/browsertest/browserd`, into the check's temporary folder. It starts it as a background job and waits at most a minute for the file where it writes its socket.
- `browserd` starts Chromium with the flags a test binary gives its own, on Chromium's pipe, `--remote-debugging-pipe`, with no DevTools port. It serves the browser on a unix socket in a folder of mode 0700.
- Each run sees that socket in `LOOPRAIL_BROWSER`. A test binary that finds it set connects there and launches none. As it ends, it disposes of every browser context it made and closes its connection.
- `browserd` gives each command a binary sends an id of its own. It sends the answer back to that binary with the binary's id, and each event of a session to the binary that attached it. It refuses `Browser.close`: the browser is the suite's.
- Each run passes `-shuffle=on` and `-p` of `web-threads`. A failed run does not stop the next one, and the check fails with every run's error.
- Once the runs end, the check sends `browserd` SIGTERM, waits at most a minute, and kills it if it is still there. `browserd` closes Chromium, then stops its whole process group, and prints what the browser did and used.
- The check prints each step's span, the browser's line and the CPU of all its processes. A step's span also goes to its diagnostics.
- With no `chromium` on the PATH no browser is shared. Each binary's browser tests then skip, or fail when `CI` is set, as before.
- A binary with `LOOPRAIL_BROWSER` unset launches its own Chromium, as a `go test` of one package does, and as `check parity` does.
- The check prepares once: `go generate ./...` builds every page's scripts and packs before any run, as [the artifact interface](build-once.md#the-artifact-interface) of wave 3 says. No test binary rebuilds them: `tsbuild.Fresh` and `packfs.Fresh` hold each one to what was built, and `CompileChecks` reads each check suite from `.tmp/tsbuild/` once it is compiled.

| Wave 1's runs of `checks.web` | Now |
| --- | --- |
| 0 and 1, `render` split by `^TestLive[A-O]`; 2 and 3, `linemap` split by `^TestLineComponents$`; 4 to 6, `browsertest` with `tsbuild`, `progress` and `web/simple`; 8, `sitegen/...` | One `go test` of all of them, with no filter |
| None | `render/browsertest`, `-run ^(TestTheSuitesBrowser|TestAPooledTab)`: the shared browser's and the tab pool's own tests |
| 7, `cli`, the `TestRender` and `TestStatusWeb` tests | The same filter, unchanged |

- The two splits went in for a per-binary timeout on a loaded runner. Each binary keeps the 10-minute timeout, and `render`, the longest, takes about 65 s on two CPUs. So `[split_coverage]` no longer lists `web`.
- `web-threads` is half the effective CPUs, at least one and at most three. `effective-cpus` is `GOMAXPROCS` when set, or else the fewer of the CPUs `nproc` counts and the smallest `cpu.max` quota of the check's cgroup and those above it.

## What the binaries and the tests share

One browser, and nothing in it. Each binary makes its own contexts, so no storage crosses binaries, even on the same `file://` origin. Within a binary, a test loads its pages in a tab it borrows with `browsertest.Pooled`. Each tab of the pool has a context of its own.

- As a test gives its tab back, the tab clears the local and session storage its page left and leaves the page for `about:blank`. A test that failed closes its tab and the tab's context instead. So does a tab whose history holds more than 25 entries, as Chromium keeps 50.
- The next load in the tab sets the window's size, the emulated theme and reduced motion, and the viewport. Focus, `:modal`, the scroll and the colour scheme never leaked in [the floor's probe](report.md#what-a-page-leaves-the-next).
- A borrowed tab keeps the history of the pages before it. The two checks that go back through history, `live-state-view.ts` and `picker.ts`, load in tabs of their own, through `browseAlone` in `render` and `linemap`.
- The three tests that need their storage across a reload, `TestLiveFlat`, `TestLiveNotes` and `TestLivePanel`, keep the context `NewProfile` gives them. This follows [the ledger's isolation](ledger.md#isolation).

| What must not leak or stay open | What holds it | Test |
| --- | --- | --- |
| Storage between two binaries | A context of each binary's own | `TestTheSuitesBrowserKeepsEachBinaryApart`: one binary's page finds none of the local or session storage another's left |
| Contexts a binary left, a failed test's too | `detach` disposes of each context the binary made and has not disposed of | The same test: after the first binary ends, only the second's context is left, and after both, none |
| Storage, theme, reduced motion and size between two tests of a binary | The pool's clearing, and the next load's emulation | `TestAPooledTabIsLentAgainAsANewTab`: the next test gets the same tab and finds none of them |
| A history too full to push into, and what a failed test left | A tab past 25 entries, or a failed test's, is closed with its context | The same test |
| The browser to other users of the machine | No DevTools port; a socket in a folder of mode 0700; `Browser.close` refused | `TestTheSuitesBrowserListensOnNoPort` |
| The browser past the check | `Server.Close` closes Chromium, stops its process group and removes its folders | `TestTheSuitesBrowserKeepsEachBinaryApart`, and `TestTheSuitesBrowserNotesItsEnd` for a browser that ends early |
| A browser of one check in another, or in a standalone run | Each check starts its own `browserd`; a standalone binary launches its own | `TestTheSuitesBrowserMustAnswer`: a binary pointed at no browser fails, naming the variable, and launches none |

## Batching per page

`looprailTest.look` and `eachLook`, in `ts/testkit/look.ts`, give the page another viewport, colour scheme or motion within its load.

- The harness pauses the page's virtual time and applies the look. It waits for two of the page's frames, so the page has heard the resize and the media's change and its resize observers have run, as after a resize of the window.
- The page waits a tick before it asks, so a history traversal it started finishes first. A tab that draws no frame within 5 s is made to by a one-pixel screenshot, and after 5 s more the look fails, saying so.
- Virtual time moves only under a budget, and a page that waits for a look with no timer due spends its budget at once. So after a look it gets an hour of virtual time, and only its verdict or the load's deadline in real time ends the load. `TestAPageTakesEveryLookInOneLoad` holds all of this, with a budget of 1 s.
- A look enters the layout as the production page does: the same page, its own media queries and its own resize handlers, at the new size. The checks that set a theme through the page's own state, as the line map's `data-theme`, still do.
- A deadline now says where the page stood: its body's tag, and whether it was waiting for a look.

| Test | Check | Loads before | Loads now | Between looks |
| --- | --- | --- | --- | --- |
| `TestEachRowIsDrawn` | `linemap/testdata/checks/rows.ts` | 8 | 4 | Back to the address it loaded at; each look's answers and dives by size |
| `TestTheKeyboardWalksTheLine` | `any.ts` and `keys.ts` | 8 | 4 | Back to the address, no focus, at the top |
| `TestTheWalkHoldsStillUnderReducedMotion` | the same | 4 | 2 | The same, under reduced motion |
| `TestTheColoursFollowTheTheme` | `theme.ts` | 2 | 1 | The TOML view stays open |
| `TestTheHeaderAtAPhonesWidthAndADesktops` | `web/simple/testdata/header.ts` | 4 | 1 | The description closed, scrolled back, the spacer gone |
| `TestThePageAtADesktopsWidthAndAPhones` | `widths.ts` | 2 | 1 | The probes removed |
| `TestThePagesInTheBrowser` | `sitetest/testdata/browser/look.ts`, `?looks` | 3 | 2 | The Theme dialog closed, at the top |

The pages' own loads fell from 114 to 98, their tabs from 87 to 29 and their contexts from 49 to 22, by the trace of the samples below.

What stays a load a size or a theme:

- `render`'s 66 loads. Its live checks feed the page a run as it plays: an end, a request, a failure. A second look would start from a page the first changed, and the events cannot be sent again. So do `TestTheExpertModalsAnswerTheRunOnThePage` and `TestLiveEnd`.
- `TestTheGenViewAtAPhonesWidthInEachTheme`, whose fourteen views already load as frames of one page, once a theme: each frame runs its check once, at load.
- Merging these needs their checks to undo what each does, or a fixture that can be played again, which this change does not do.

`TestTheInstallScriptSendsOneEventPerRun` slept 300 ms after each run that must send nothing, in case a send came late. It now runs the script in a process group of its own and waits, at most 5 s, until that group has ended: then every send has arrived or failed. The cases that send nothing end in 0.02 to 0.08 s, and a fault that sends with telemetry off and says nothing fails it. The one poll left in the check, `agreed` in `statusweb_parity_test.go`, polls two pages every 50 ms until they agree, within 30 s, then reports how they differ.

## The old and new tests reject the same faults

`data/one-browser/looks-faults.json` holds a fault for each group the looks changed, and `looks-faults-spec.json` the faults. A driver put each in the base's clone and in this tree, ran `go generate ./...` in both, the old test in the base and the new one here, and put both files back. Every control passed.

| Group | Fault | Old test, the base's | New test | Both failed |
| --- | --- | --- | --- | --- |
| Simple layout | The panel is 70% of a desktop's window | `TestThePageAtADesktopsWidthAndAPhones`, two loads | The same, one load | Yes: "the panel is 1400px wide" |
| Simple layout | The views' selector is 30 px high | `TestTheHeaderAtAPhonesWidthAndADesktops`, four loads | The same, one load: all four looks fail | Yes |
| Line map rows and walks | On a desktop alone, a dive's bar runs past the window | `TestEachRowIsDrawn` and `TestTheKeyboardWalksTheLine`, a load a size | The same, a load a page | Yes, at 1440,1000, the second look |
| Line map walks | Transitions run under reduced motion | `TestTheWalkHoldsStillUnderReducedMotion` | The same | Yes |
| Line map colours | A string is as dark in dark as in light | `TestTheColoursFollowTheTheme`, a load a size | The same, one load | Yes |
| Site pages | On a phone Home's header sticks | `TestThePagesInTheBrowser/home-375-dark-reduced-motion` | `TestThePagesInTheBrowser/home-1280-light-then-375-dark-reduced-motion` | Yes, at the second look |

## Failure, cancellation and teardown

`check_test.nu`'s "the shared browser serves the web runs and stops when one fails" holds `with-shared-browser` to a stand-in server. It covers a run that fails, a server that ends before it serves, one that never serves, one that ignores SIGTERM and one that exits 3 as it stops. Each fails the check with what the server said, and each leaves no job. The real check, on this change with its broker, on 1 January 2027:

| What was done | What happened |
| --- | --- |
| `shared-focus-leak`, below, put in `ts/simple/model.ts` | `TestPressingAStopInThePage` failed with "the focus did not go back to the stop", and three of `render`'s tests that run the Node tests. The later runs still ran, `browserd` printed its line after each attempt, and the check failed after its rerun. No Chromium or `browserd` was left. |
| SIGINT to the check's process group 15 s in, as Ctrl-C sends | Every run failed with "Operation interrupted", and `browserd` stopped Chromium on the signal itself. `check-runs` then ran the check once more, as it reruns every failed check, in a browser of its own. |
| SIGKILL to the check's `nu` | `browserd` saw its parent end and stopped Chromium within 3 s. The orphaned `go test` ran on, as it did before. |

`TestEachRowIsDrawn` failed with no Chromium on the PATH, on the base too: its pages skipped, and its last check found no dive. It now skips, or fails when `CI` is set, as every browser test does.

## Four faults a shared browser still catches

`data/one-browser/faults.json` holds each fault's control and fault, each test run twice: once standalone, the binary launching its own Chromium, and once with `LOOPRAIL_BROWSER` naming a `browserd`. `faults-spec.json` holds the faults. It ran on this change's final tree, its Chromium tests in pooled tabs and looks. Every control passed in both modes.

| Fault | Source | Test | Standalone | Shared |
| --- | --- | --- | --- | --- |
| A hidden stop: the line map's stops get `visibility: hidden` | `linemap/assets/linemap.css` | `TestTheKeyboardWalksTheLine`: "a stop is outside natural Tab order" | Failed | Failed |
| A focus leak: Close sends the focus to a panel, not back to the stop | `ts/simple/model.ts` | `TestPressingAStopInThePage`: "the focus did not go back to the stop" | Failed | Failed |
| An overflowing phone dialog: a sheet loses its `max-height` | `render/assets/css/modal.css` | `TestTheExpertModalsAnswerTheRunOnThePage`: "the tall request modal fits its content, so it checks no tall sheet" | Failed | Failed |
| Broken history: a move the line map should push replaces the entry | `ts/linemap/app.ts` | `TestEachRowIsDrawn`, T1: "a dive made 0 history entries" | Failed | Failed |

`LOOPRAIL_BROWSER_REPLAY=updates,chips` ran `TestSimpleComponents`'s two replay groups in a shared browser, and both passed.

## Which tests run

`data/one-browser/discovery.json` compares the go test events of the base's sample `20270101T170203` and the change's `20270101T170422`, package by package and case by case. Every top-level test of the base ran in the change, once, with the same outcome, and no case ran twice in either.

- The subtests the looks merged run as one each: `TestEachRowIsDrawn/pages/<page>@<size>` as `…/pages/<page>`, the walks' `<file>@<size>` as `<file>`, and `TestTheColoursFollowTheTheme`'s two sizes as the test itself. Home's two subtests run as `home-1280-light-then-375-dark-reduced-motion`.
- The five tests of `render/browsertest`, the browser's, the pool's and the looks', are new. The strict negative tests, `TestTheNodeTestsRejectTheirFaults` and `TestTheSiteTestsRejectTheirFaults`, run in both. Every call passes `-count=1`, so no outcome is cached.

## Two CPUs, against the base and wave 1

`web_baseline.py sample pinned-2cpu warm`, three of each, base and change alternating, after a warm-up of each, on 1 January 2027 at one-minute loads of 4.7 to 7.4. The base is a clone of `0d0f4cad` in the ignored `.tmp/`; the change, this checkout's tree. They are in `data/one-browser/base/` and `change/`. Wave 1's five are [the baseline's](report.md#the-whole-check), at `8ff632fa`.

- Every sample here was a clean first attempt. Two earlier change samples were not: a look waited for frames that never came, before the page settled first and the wait was bounded. That is fixed above, and those samples are not published.
- The samples ran the final code but for two trace lines `Serve` writes since, its launch and teardown.

| | Wall s, median [min–max] | CPU s | memory.peak MiB | Sampled RSS MiB | Go calls | Chromium launches | Peak processes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wave 1 | 200.62 [196.97–203.95] | 357.40 [354.36–359.41] | 1,579 | 2,883 | 10 | 6 | 22 to 23 |
| Base, `0d0f4cad` | 138.66 [137.39–139.74] | 241.24 [240.04–242.63] | 1,456 | 2,776 | 10 | 6 | 22 to 23 |
| This change | 134.82 [133.85–143.73] | 233.26 [230.91–244.01] | 1,882 | 3,780 | 5 | 3: the shared one and two of its own tests | 32 to 41 |
| This change without `-shuffle`, one sample | 135.46 | 233.76 | 1,929 | 3,840 | 5 | 3 | 38 |
| This change, two binaries at once, one sample | 132.78 | 257.01 | 2,674 | 5,523 | 5 | 3 | 41 |

- Against wave 1 the check takes 33% less wall time and 35% less CPU, most of it from waves 2 to 4.
- Against its base this change takes 3.8 s and 8.0 CPU-s less, 2.8% and 3.3%. The packages of the merged run take 126.1 s, against the base's 132.1 s over the same packages. The browser's and the pool's own tests take 2.7 s, and building `browserd` 0.2 s.
- The shuffle costs about nothing, by the one unshuffled sample. Two binaries at once took 2% less wall time for 10% more CPU, so `web-threads` keeps one binary at a time on two CPUs.
- Memory is higher: each idle pooled tab keeps its renderer, and Chromium lives from the first run to the last. The peak, under 2 GiB, is a quarter of the runner's 8 GiB.

| Step of the change, median [min–max] | Wall s | CPU s of the call |
| --- | --- | --- |
| `go generate ./...` | 1.00 [0.95–1.06] | 1.28 |
| `go build` of `browserd` | 0.21 [0.20–0.22] | 0.27 |
| The one `go test` of eight packages' worth of runs | 126.05 [125.07–130.83] | 142.93, Chromium left out |
| `render/browsertest`, the browser's and the pool's tests | 2.72 [2.61–2.73] | 3.16, with two launches |
| `cli`, its filter | 4.19 [4.11–8.56] | 5.72, Chromium left out |

## The browser against its 1.5 s allocation

`browserd` counts what the binaries ask of the one browser, from the messages it passes, and reads Chromium's processes every 200 ms. The trace counts each binary's harness. Chromium's CPU counts in `browserd`'s process, not in the go calls, and the base has no such line.

| | This change | Base, the trace |
| --- | --- | --- |
| Launches | 1 for the check, 0.16 to 0.18 s; 2 more in its own tests | 6; 3.0 to 3.2 s in all |
| Contexts and tabs the binaries opened, by `browserd` | 25 to 26, 32 to 33 | – |
| Navigations and round trips, by `browserd` | 156 to 158 `Page.navigate` calls, a tab's parks on `about:blank` among them; 2,160 to 2,179 commands, chromedp's own among them | – |
| The pages' own contexts, tabs and loads, by the trace | 22, 29, 98 | 49, 87, 114 |
| Opening tabs, wall in all | 6.7 to 7.8 s | 14.2 to 15.8 s |
| Teardowns | 1 for the check | 6; 438 to 485 ms in all |
| Chromium's wall and CPU | 132 to 142 s alive; at least 66.6 to 71.1 CPU-s | Not measured |
| Chromium's peak | 19 to 20 processes, 3.1 to 3.3 GiB resident, shared pages counted once per process | Not measured |

- Chromium's CPU is a lower bound. It is the larger of what its main process and the children it reaped used, by its exit, and the sum over its processes of the most each read found. A process that ends unreaped between two reads loses what it used after the last. The reliable CPU is the scope's, in the table above.
- The allocation is 1.5 s on two CPUs. [The floor](report.md#the-browser-floor) fits one launch and four light pages in one tab into it, in 1.04 s and 1.5 CPU-s. The check's browser lives 133 s and takes at least 67 CPU-s, some 45 times the floor's CPU.
- What is left is the loads: `render`'s 66 of the Expert page, at about 0.5 s each, and the 32 others, as [Batching per page](#batching-per-page) says. The launches are 0.2 s.
- The isolation that stays costs 22 contexts and 29 tabs for the pages. Those are a context a pooled tab, the three tests that keep storage across a reload, and the two that go back through history. By the floor's derived costs, 90 CPU-ms a context and 210 a tab, that is about 8 CPU-s.

## What this change leaves

- `render`'s live checks, and the two other scenario tests above, each a load a size: they need a fixture that can be played again, or checks that undo what they do.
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
