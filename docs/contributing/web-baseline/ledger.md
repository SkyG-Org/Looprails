# The web check's assertion ledger

`ledger.tsv` lists every assertion group `looprail-dev check web` runs, one per row, with the command that runs it alone and what its failure prints. `nix/dev/web_ledger.py` writes it from the [samples](README.md), the probe's samples, the one-tab run and the test sources. They come from two revisions:

| Source | Revision | Tree |
| --- | --- | --- |
| `data/build-once-samples/`: the tests each run ran, and their times | [build-once.md](build-once.md)'s change, uncommitted on `2fb101ae` | Round 4's four change samples, its warm-up left out; each records its tree |
| `data/probe/` and `data/one-tab.json`: the storage and the one-tab run of `isolation` | `cae19a31` | Clean, as each file records |
| The test sources | The checkout `web_ledger.py` runs in | – |

The samples ran 366 Go tests, `TestEachRowIsDrawnInOneTab` among them, which skips unless its variable is set. It claims no parity between two tests and removes nothing: it says where two tests hold the same thing, so a review can decide.

## Since the samples

#1995 moved the line map's suites after these samples, and `ledger.tsv` is not yet rebuilt for it:

| Row of `ledger.tsv` | Its scope now |
| --- | --- |
| `TestRowComponents` and the visual rows | `rows.ts` on `componentRowPages`, seven pages, not every fixture and folder |
| `TestLineComponents` | `keys.ts` and the walk on the files of [the table of walks](../../../looprail/internal/front/linemap/VISUALS.md#representative-keyboard-walks) only |
| `TestLineModels` | `ts/linemap/line/`: `line.component.ts` and `pages.component.ts`, on every input of `modelInputs`, with no page |
| None yet | `TestEveryRowHasAnOwner` and `TestRowPageSelection`, two more Go tests of `linemap` |

- The visual-row scope is a string of `nix/dev/web_ledger.py`, so the rebuild needs a change to it.
- [The line map's models](../../../looprail/internal/front/ts/linemap/line/README.md) give these suites' owners, faults and costs.

#1996 removed two component suites after these samples, and `ledger.tsv` is not yet rebuilt for it:

| Row of `ledger.tsv` | Its scope now |
| --- | --- |
| `ts/expert/requests/ship.component.ts` | Removed |
| `ts/expert/confirm/ship.component.ts` | Removed |

- The counts below still hold them: 24 component suites run now, not 26.
- [Request flows](request-flows.md#fewer-page-boots) says where each removed case's assertions are held now.

#1998 moved the title's, the Outputs' and the Store's decisions out of their pages after these samples, and `ledger.tsv` is not yet rebuilt for it:

| Row of `ledger.tsv` | Its scope now |
| --- | --- |
| None yet | `ts/expert/shell/live-retitle-model.test.ts` and `live-outputs-model.test.ts`: 58 page-module units, not 56 |
| `ts/expert/shell/outputs.component.ts` | One case fewer: `a run that starts and ends with no paint between…` is retired |
| `render/testdata/checks/live-records.ts`, `live-state.ts` | Fewer assertions: the Store's decisions are `live.test.ts`'s |

- It adds 18 faults, of the title, outputs, core, badge and rows groups, so some rows' `control` would read demonstrated after a rebuild.
- [Shell transitions](shell-transitions.md#which-tests-catch-which-faults) says which tests catch each fault.

#1997 moved the trail's, the keys', the flat view's, the links' and the notes' decisions out of their pages after these samples, and `ledger.tsv` is not yet rebuilt for it:

| Row of `ledger.tsv` | Its scope now |
| --- | --- |
| `ts/expert/core/live.component.ts`, `ts/expert/trail/live-trail.component.ts` | Each group boots once, at the one width [the scenarios' README](../../../looprail/internal/front/render/testdata/checks/README.md) names, so their `widths`, `1440 390`, are stale. A replay boots both again |
| None yet | `ts/expert/trail/live-trail-walk.test.ts` and `live-link-model.test.ts`: 60 page-module units, the 56, #1998's two and these two |

- It adds 17 faults, of the keys, trail, flat, link and notes groups, in `render/testdata/faults.json` and the tables of [the pages' TypeScript README](../../../looprail/internal/front/ts/README.md#expert).
- After a rebuild, `TestLiveComponents`' `partly:` control, whose cause was that `live-link.ts`'s was not compared, Link's row of the 19 README-missing rows and the `link` replay group would read demonstrated.
- [Trail decisions](trail-decisions.md#which-tests-reject-which-faults) says which tests reject each fault.

## Its rows

| Layer | Rows | Each is | Counted from |
| --- | --- | --- | --- |
| `go test` | 366 | A top-level Go test the web check ran | The go test events of the pinned warm samples |
| `component suite` | 26 | A `*.component.ts` file, its static case names in `checks` | `ts/**/*.component.ts` and `internal/cli/testdata/` |
| `page module unit` | 56 | A `*.test.ts` of `ts/`, which `TestPageModulesInNode` runs | `ts/**/*.test.ts` |
| `check script` | 86 | A strict TypeScript check a page test loads | The `testdata` folders of `render`, `linemap`, `web/simple`, `cli` and `sitetest` |
| `visual row` | 106 | A row id of the [line map's visuals](../../../looprail/internal/front/linemap/VISUALS.md) | Its tables, and the set `measured` of `rows.ts` |
| `replay group` | 6 | A name `LOOPRAIL_BROWSER_REPLAY` takes | The [README of the pages' TypeScript](../../../looprail/internal/front/ts/README.md#replaying-a-reduction) |

The 366 Go tests are 28, 82, 1, 39, 13, 10, 89, 36 and 68 in runs 0 to 8 of `checks.web`. Two rows run outside the web check: `parity.component.ts` and `live-parity.ts`, which `front/parity`'s replay runs.

## Its columns

| Column | Holds |
| --- | --- |
| `id` | The package and test, the file, `VISUALS.md:<id>` or `LOOPRAIL_BROWSER_REPLAY=<group>` |
| `runnable` | The command, from `looprail/`, that runs the row alone in the dev shell |
| `web_run` | The index in `checks.web` of the run that pays for it, its timing owner in [the report](report.md#each-run-of-checksweb) |
| `engine` | What runs it: `go`, `tsc`, `biome`, `node` (no window), `node+jsdom` or `chromium`, joined when it uses more than one |
| `fixtures`, `widths`, `themes`, `checks` | The `.toml` files, window sizes, themes and check scripts the test and the helpers it calls name |
| `owner` | The proposed owner, below |
| `owner_basis` | What the owner was read from: `engine`, the set `measured`, or `guess:` and the name or file it was guessed from |
| `essential` | For a Chromium test, what its doc comment says only a browser holds: focus, a native dialog, scrolling, theme or CSS, layout, history, bubbling, node identity or script order |
| `isolation` | What a Chromium case needs apart from the other cases, and what its code and its loads showed, as [Isolation](#isolation) says |
| `isolation_now` | How the test's code opens its pages today, by the `browsertest` call it makes |
| `fault_symptom` | What a failure of the row prints, quoting the group's own first failure message, as [Symptoms](#symptoms) says |
| `control` | Whether a recorded fault failed it: demonstrated, partly, missing or none, as [Controls](#controls) says |
| `overlap` | Where another engine runs the same check, flagged for review |
| `median_s_2cpu` | The test's median elapsed time over the four pinned warm samples. A test with parallel sub-tests reports only its own part. |

The script reads names from the code, so a helper that builds a fixture or a size at run time leaves its column empty, and a name is read as a load: web/simple's `kit.ts` check also lists `TestASuiteIsBuiltOnceAndNeverStale`, whose stand-in suite names a file `kit.ts`. Rows a helper names by a path no test spells, such as the site's node tests, take their test from the table `KNOWN` in the script.

## Owners

| Owner | Rows | Read from | Proposed for |
| --- | --- | --- | --- |
| Go contract | 210 | A guess: no other rule matched the Go test | A Go rule: the packs, the order of the scripts, a type check, a lint, a build |
| real browser | 163 | The engine for 88, the set `measured` for 75 | A Chromium test, a check script Chromium alone runs, or a visual row in the set `measured` |
| DOM binding | 140 | The engine for 109, the set `measured` for 31 | A test in jsdom, a component suite, or a visual row jsdom alone holds |
| emitted markup | 77 | A guess from the test's name: `Markup`, `Template`, `HTML`, `Render`, `Draws`, `Shows` and the like | A Go test of what a page or template writes |
| transition | 53 | The engine | A pure module's unit test, and `TestLineModels`, which runs with no window |
| selector | 2 | A guess from the file's name | A test of the names the scripts find elements by |

- The 356 owners read from the engine or the set hold: they say what runs the group.
- The 289 marked `guess:` come from a name, not from reading the test. A test named `…Shows…` may check a Go rule, and one with no such word may check markup. The next wave reads each before it takes its owner.

## Controls

The script reads each row of the README's tables under [Which test covers a change](../../../looprail/internal/front/ts/README.md#which-test-covers-a-change), and the names its first three cells give. A row is missing when its evidence says no faulty script was compared. It is demonstrated when the evidence says a named fault failed, was caught or was rejected.

| `control` | Rows | Means |
| --- | --- | --- |
| `demonstrated:` | 38 | Every README row naming it records a fault that failed it |
| `partly:` | 1 | `TestLiveComponents`: some of its README rows do, and `live-link.ts`'s was not compared |
| `missing:` with the README's words | 19 | The README records what was done instead, such as "No faulty script compared; a forced failure showed each case runs to its end" |
| `missing: no fault recorded against it` | 579 | No fault was ever run against it |
| `none:` | 8 | A helper script that asserts nothing; the rows of the checks that call it hold the faults |

- The 38 demonstrated rows are the Go tests `TestLiveCore`, `TestLiveRecords`, `TestLiveStateViewTruncatedHistory`, `TestLiveTrail`, `TestLiveKeys`, `TestLiveFlat`, `TestLineComponents`, `TestRowComponents`, `TestEachRowIsDrawn`, `TestEachRowIsDrawnInOneTab`, `TestTheKeyboardWalksTheLine` and `TestTheWalkHoldsStillUnderReducedMotion`.
- They are also the check scripts `live-core.ts`, `live-records.ts`, `live-state-history.ts`, `live-trail.ts`, `live-keys.ts`, `live-flat.ts`, `any.ts`, `keys.ts` and `rows.ts`, and the visual rows B3, L6, L7, L10, T3, SP4, U2, V1 and G2 to G5.
- The replay groups `trail`, `keys`, `flat`, `updates` and `chips` are demonstrated too, from the rows of the scripts and tests each replays, which `REPLAYS` in the script names.
- A Go test with no README row of its own takes the rows of the check scripts it runs.
- The 19 README-missing rows are the request, ask, confirm, wait and migrate suites and checks, Link, the Simple page's modals, `TestTheOfferToUpdateFollowsTheTheme` and the `link` group.

### The fault per group that is missing

#1985 asked for an observable fault per group. The ledger meets that for the 38 demonstrated rows and partly for `TestLiveComponents`. For the other 600 it is not met: the ledger proposes no fault for them, and says `missing` in `control`.

- A fault is a change to the code a group covers, and it is observable once the group was run against it and failed. Writing one needs a person to read that code. The script writes the ledger from the sources and the samples, so it can do neither.
- The wave that moves or removes a group writes its fault first, runs it and records it in the README's tables. The group's row then reads demonstrated.
- `fault_symptom` says what such a fault would make the group print. It is a symptom, not a fault, and no row's `control` counts it.

## Symptoms

The script reads each group's first failure message from its source, and `fault_symptom` quotes it with where it prints:

| Layer | Its first message | Printed as |
| --- | --- | --- |
| Go test | The first `t.Errorf`, `t.Fatalf`, `t.Error` or `t.Fatal` of the test, then of the helpers it calls; for a page test, the first message of the first check script it loads | The message; or `browser: <page>: <message>`, the page's data-failure; or `node --test` failing with it |
| Component suite, page-module unit | The first case's name, and the first message of a `check`, an `assert` or a `throw` | `node --test` failing that case with that message |
| Check script | The first message of a `check`, an `assert`, a `fail` or a `throw` | `browser: <page>: <message>`, or `node --test` failing with it |
| Visual row | The first message its check returns, in any table of `rows.ts` that keys a check by its id | `<id>: <message>` in the batch's output, and the sub-test `TestEachRowIsDrawn/<page>/<id>` in Chromium |
| Replay group | The first message of the script it replays | The replayed page's data-failure |

- A format verb or a part computed at run time reads `…`. The first message is one the group can give, not the only one.
- 625 rows quote a message of their own, and 618 of the 646 symptoms differ. Rows of one helper share it, such as the five `TestRender` tests of `internal/cli` whose first message is `exit …, stderr …`.
- 11 visual rows name their id but not a message, which their check builds as it runs, such as B2 and F1 to F4. The 8 helpers say they assert nothing, and 2 rows keep the owner's generic text, marked `generic:`.

## Overlaps

The ledger flags 106 rows where one check runs in jsdom and in Chromium. It does not say whether the two hold the same thing.

| Check | jsdom | Chromium |
| --- | --- | --- |
| `rows.ts`, and the 75 visual rows of `measured` | `TestRowComponents`, every row on the seven pages of `componentRowPages` | `TestEachRowIsDrawn`, the measures only, on four pages, and `TestEachRowIsDrawnInOneTab` |
| `keys.ts` | `TestLineComponents`, on the files of the table of walks | `TestTheKeyboardWalksTheLine` and `TestTheWalkHoldsStillUnderReducedMotion` |
| `live-trail.ts`, `live-keys.ts`, `live-flat.ts`, `live-link.ts` | `TestLiveComponents` | `TestLiveTrail`, `TestLiveKeys`, `TestLiveFlat`, `TestLiveLink` |
| `live-state-view.ts` | `TestLiveStateViewOfALooprailWithNone` | `TestLiveStateView` |
| `replay-update.ts`, `replay-header.ts` | `TestSimpleComponents` | The `updates` and `chips` replays |
| `status-gone.ts`, `status-header.ts`, `status-simple-switch.ts` | The `TestStatusWeb` tests' `statusComponents` | `TestStatusWebPageDrawsARunWhoseFileIsGone` and its kin |

- The six replay groups are flagged too: each replays in Chromium what a component case replaced, and none runs in the web check.
- The fake server and fixtures every page loads, `live-prelude.ts`, `live-search.ts`, `live-state-run.ts` and the Simple page's `kit.ts` and `design.ts`, are left out: they assert nothing of their own.

## Isolation

[What a page leaves the next](report.md#what-a-page-leaves-the-next) measured three things. Storage leaks between the tabs of one context, and history between the loads of one tab. Focus, `:modal`, scrolling and the colour scheme leak through neither.

`isolation` applies that to each Chromium case from two sources. One is its code: the Go test and its package's helpers it calls, the check scripts it loads, comments left out, and, for history alone, the funcs and methods of the module's other packages its code reaches, such as `browsertest`'s. The other is what the trace's probe saw its loads do with storage in the [probe's samples](report.md#what-measuring-costs): the keys they read before they set them, the keys they set and left, and the page's origin.

A func is found by its package's name. A method, called on a value such as one another package's func returned, is found by its name alone, in every package of the module the test's imports reach; a method of the same name in another of them is read too.

Storage is shared only within an origin, and only within one package's test binary, which keeps browser contexts of its own, in a Chromium of its own or, since [one browser](one-browser.md#what-the-binaries-share), the check's. Every `file://` page shares one origin. A page a test serves has a port of its own server, so its origin is that test's alone. So the column compares a case's keys only with those of the cases of its package on its origin, and each storage finding names that origin, such as `on the file:// pages of ./internal/front/render`.

A leaver that opens a context of its own keeps its keys there, wherever a later wave puts the other cases, so its readers' rows name it but take no class from it. Any other leaver is `leaves storage`, and each of its readers `reads storage`: nothing clears that key today, and clearing storage after the leaver or before the reader keeps it from the reader.

| `isolation` | It needs | Found by | Go tests | Check scripts | Visual rows | Replay groups |
| --- | --- | --- | --- | --- | --- | --- |
| `own context` | No context but its own: its loads must see one another's storage | `NewProfile(` in the test's code, or in that of a test that loads the script | 3 | 3 | 0 | 1 |
| `own tab` | No tab but its own: it reads `history.length`, or goes back or forward | `history.length`, a call of `history.back`, `.forward` or `.go`, or chromedp's `NavigateBack` or `NavigateForward` | 2 | 2 | 0 | 0 |
| `not probed` | Unknown: no probed load ran it | No load in the probe's samples | 2 | 2 | 0 | 2 |
| `leaves storage` | Storage cleared after it, or no case it names after it: it leaves a key they read | The probe | 2 | 2 | 0 | 0 |
| `reads storage` | Storage cleared before it, or after each case it names, or none of them before it: it reads a key they leave, outside a context of their own | The probe | 25 | 25 | 0 | 3 |
| `shares a page` | Nothing: it may share a tab or a context, storage left as it is, with any case | It reads no key another case leaves outside a context of its own, leaves none another reads, and needs no tab of its own | 14 | 16 | 75 | 0 |
| `as each test that loads it` | What the test that loads the helper needs; no helper adds a need | – | – | 8 | – | – |
| `no Chromium page` | No Chromium page: it runs in Go, Node or jsdom | The engine | 318 | 27 | 31 | – |

The 26 component suites and 56 page-module units run in Node or jsdom, so they are `no Chromium page` too. A row's `isolation` quotes each finding: the code and the file it is in, each key, its origin, and the cases on the other side of it. A check script's storage findings are those of the tests that load it.

- Every Expert, Simple and status page sets `looprail-mode` as it loads, but no case reads it before it sets it, so it keeps no case apart.
- Nearly every page reads `looprail-theme`. Only `TestTheThemeDialogPostsTheLook` leaves it, on a page it serves, so no other case sees it.
- 24 of the Expert page's other tests read the trail's and the notes' keys. `TestLiveFlat`, `TestLiveNotes` and `TestLivePanel` leave them in contexts of their own, which keeps no case apart. `TestLiveLineLanes`, `leaves storage`, leaves `looprail-trail-collapsed` outside a context of its own, so 23 of the 24 are `reads storage` and name it alone. The 24th, `TestLiveStateView`, is `own tab`, and its row names the same read.
- `TestPressingAStopInThePage` and `TestTheGenViewAtAPhonesWidthInEachTheme` `reads storage`: the key of the operator's last answer, which `TestTheOperatorsControl`, `leaves storage`, leaves. `TestThePagesInTheBrowser` reads a sessionStorage key its own loads leave, which keeps it from no other case.
- `TestLiveFlat`, `TestLiveNotes` and `TestLivePanel` need a context of their own, to see storage across a reload. `TestLiveStateView` and `TestLooprailPicker` need a tab of their own.
- `TestSimpleComponents` and the `updates` and `chips` groups open Chromium pages only when replayed, which the web check does not do, so they are `not probed`. `TestEachRowIsDrawnInOneTab` skips unless its variable is set, so it is `not probed` too.

Visual row T1 reads `history.length`, against its own start. `TestEachRowIsDrawnInOneTab` loads every page of `TestEachRowIsDrawn` in one tab, history kept. Its run, which `web_baseline.py one-tab` keeps in `data/one-tab.json`, passed it and every other row.

- With that file, the script lets a history finding in `rows.ts` ask for no tab of its own: in a row, when that row passed; in the whole script and `TestEachRowIsDrawn`, when the test passed.
- Without the file, or with a row that failed, the finding asks for a tab of its own again.

`essential` reads words in a doc comment, and `isolation` reads calls in code, so the two can differ. Of the 16 Chromium rows whose `essential` names history and whose `isolation` asks for no tab, each says so: "no code read for it reads `history.length` or goes back or forward, though its doc comment names history". `TestTheShell`'s comment, for one, names the history to say that `TestShellComponents` checks it.

What the column cannot tell:

- The probe sees `getItem` and `setItem`. It does not see storage read or set by property, `key()` or `length`, cookies, IndexedDB, or a write before a reload within one load.
- A case's keys are those of the three samples. A key read only on a path they did not take is not seen.
- The code is read by names. A func passed or kept as a value and called through it is not followed, and the pages' own scripts are not read. Their one history call is the Expert page's `back` in `ts/expert/page/page.ts`, which goes back over the entries the page pushed itself, so a case that reaches it needs no tab of its own for it.
- A wave that serves `file://` pages from one server, or merges packages, changes the origins and binaries the column compares within.

## What only a browser holds

Of the 48 Go tests whose owner is a real browser, the doc comments name layout or fit 21 times, history, Back or reload 18, focus 12, theme, colour or CSS 10, scrolling 10, a native dialog 4 and node identity once. No doc comment names event bubbling or script order. These words say what a test is about, not what it needs apart from other cases: [Isolation](#isolation) reads that from the code.
