# The web check's assertion ledger

`ledger.tsv` lists every assertion group `looprail-dev check web` runs on main at `8ff632fa`, one per row, with the command that runs it alone and what its failure prints. `nix/dev/web_ledger.py` writes it from the [samples](README.md) and the test sources. It claims no parity between two tests and removes nothing: it says where two tests hold the same thing, so a review can decide.

## Its rows

| Layer | Rows | Each is | Counted from |
| --- | --- | --- | --- |
| `go test` | 353 | A top-level Go test the web check ran | The go test events of the pinned warm samples |
| `component suite` | 26 | A `*.component.ts` file, its static case names in `checks` | `ts/**/*.component.ts` and `internal/cli/testdata/` |
| `page module unit` | 53 | A `*.test.ts` of `ts/`, which `TestPageModulesInNode` runs | `ts/**/*.test.ts` |
| `check script` | 85 | A strict TypeScript check a page test loads | The `testdata` folders of `render`, `linemap`, `web/simple`, `cli` and `sitetest` |
| `visual row` | 106 | A row id of the [line map's visuals](../../../looprail/internal/front/linemap/VISUALS.md) | Its tables, and the set `measured` of `rows.ts` |
| `replay group` | 6 | A name `LOOPRAIL_BROWSER_REPLAY` takes | The [README of the pages' TypeScript](../../../looprail/internal/front/ts/README.md#replaying-a-reduction) |

The 353 Go tests are 28, 78, 1, 38, 5, 10, 89, 36 and 68 in runs 0 to 8 of `checks.web`. Two rows run outside the web check: `parity.component.ts` and `live-parity.ts`, which `front/parity`'s replay runs.

## Its columns

| Column | Holds |
| --- | --- |
| `id` | The package and test, the file, `VISUALS.md:<id>` or `LOOPRAIL_BROWSER_REPLAY=<group>` |
| `runnable` | The command, from `looprail/`, that runs the row alone in the dev shell |
| `web_run` | The index in `checks.web` of the run that pays for it, its timing owner in [the report](report.md#each-run-of-checksweb) |
| `engine` | What runs it: `go`, `tsc`, `biome`, `node` (no window), `node+jsdom` or `chromium`, joined when it uses more than one |
| `fixtures`, `widths`, `themes`, `checks` | The `.toml` files, window sizes, themes and check scripts the test and the helpers it calls name |
| `owner` | The proposed owner, below |
| `essential` | For a Chromium test, what its doc comment says only a browser holds: focus, a native dialog, scrolling, theme or CSS, layout, history, bubbling, node identity or script order |
| `fault_symptom` | What a failure of the row prints, quoting the group's own first failure message, as [Symptoms](#symptoms) says |
| `control` | Whether a fault was shown to fail it, and if not the fault proposed for the group, as [Controls](#controls) says |
| `overlap` | Where another engine runs the same check, flagged for review |
| `median_s_2cpu` | The test's median elapsed time over the five pinned warm samples. A test with parallel sub-tests reports only its own part. |

The script reads names from the code, so a helper that builds a fixture or a size at run time leaves its column empty. Rows a helper names by a path no test spells, such as the site's node tests, take their test from the table `KNOWN` in the script.

## Owners

| Owner | Rows | Proposed for |
| --- | --- | --- |
| Go contract | 199 | A Go rule: the packs, the order of the scripts, a type check, a lint, a build |
| real browser | 162 | A Chromium test, a check script Chromium alone runs, or a visual row in the set `measured` |
| DOM binding | 140 | A test in jsdom, a component suite, or a visual row jsdom alone holds |
| emitted markup | 76 | A Go test of what a page or template writes |
| transition | 50 | A pure module's unit test, and `TestLineModels`, which runs with no window |
| selector | 2 | A test of the names the scripts find elements by |

These come from the engine and the test's name, not from reading each test, so they are proposals for the next wave to confirm.

## Controls

The script reads each row of the README's tables under [Which test covers a change](../../../looprail/internal/front/ts/README.md#which-test-covers-a-change), and the names its first three cells give. A row is missing when its evidence says no faulty script was compared. It is demonstrated when the evidence says a named fault failed, was caught or was rejected.

- A name every README row of which is demonstrated is **demonstrated**. That holds for 37 rows:
  - Go tests `TestLiveCore`, `TestLiveRecords`, `TestLiveStateViewTruncatedHistory`, `TestLiveTrail`, `TestLiveKeys`, `TestLiveFlat`, `TestLineComponents`, `TestRowComponents`, `TestEachRowIsDrawn`, `TestTheKeyboardWalksTheLine` and `TestTheWalkHoldsStillUnderReducedMotion`.
  - Check scripts `live-core.ts`, `live-records.ts`, `live-state-history.ts`, `live-trail.ts`, `live-keys.ts`, `live-flat.ts`, `any.ts`, `keys.ts` and `rows.ts`.
  - Visual rows B3, L6, L7, L10, T3, SP4, U2, V1 and G2 to G5.
  - Replay groups `trail`, `keys`, `flat`, `updates` and `chips`, from the rows of the scripts and tests each replays, which `REPLAYS` in the script names.
- A name with demonstrated and missing rows is **partly** demonstrated, and says how many of each. That is `TestLiveComponents`, whose `live-link.ts` was not compared.
- A Go test with no README row of its own takes the rows of the check scripts it runs.

Every other row says **missing**:

- 19 rows say `missing:` with what the README records instead, such as "No faulty script compared; a forced failure showed each case runs to its end". They are the request, ask, confirm, wait and migrate suites and checks, Link, the Simple page's modals, `TestTheOfferToUpdateFollowsTheTheme` and the `link` group.
- 564 rows say `missing; proposed:` with a fault of the group's own. None of those faults has been run.
  - 264 Go tests: a change after which the first sentence of the test's doc comment no longer holds.
  - 210 check scripts, Go tests that run one, and visual rows: a change after which the group's first failure message comes true, such as "the tracks are not aria-hidden" for L1.
  - 77 component suites, page-module units and Go tests with no doc comment: a change that makes the first case or test report its first message.
  - 11 visual rows whose check builds its message as it runs: a change that stops drawing what the row's text in VISUALS.md describes.
  - 2 rows keep the owner's generic fault, marked `missing; proposed, generic:`. They are `TestThePagesRequestNothingFromAnotherSiteButTheLatestRelease` and `status-header.ts`.
- 8 helper scripts say `none`: they assert nothing of their own, so the rows of the checks that call them hold the faults.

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
- 608 rows quote a message of their own, and 602 of the 629 symptoms differ. Rows of one helper share it, such as the six `TestRender` tests of `internal/cli` whose first message is `exit …, stderr …`.
- 11 visual rows name their id but not a message, which their check builds as it runs, such as B2 and F1 to F4. The 8 helpers say they assert nothing, and 2 rows keep the owner's generic text, marked `generic:`.

## Overlaps

The ledger flags 105 rows where one check runs in jsdom and in Chromium. It does not say whether the two hold the same thing.

| Check | jsdom | Chromium |
| --- | --- | --- |
| `rows.ts`, and the 75 visual rows of `measured` | `TestRowComponents`, every row on every fixture | `TestEachRowIsDrawn`, the measures only, on four pages |
| `keys.ts` | `TestLineComponents`, on every input | `TestTheKeyboardWalksTheLine` and `TestTheWalkHoldsStillUnderReducedMotion` |
| `live-trail.ts`, `live-keys.ts`, `live-flat.ts`, `live-link.ts` | `TestLiveComponents` | `TestLiveTrail`, `TestLiveKeys`, `TestLiveFlat`, `TestLiveLink` |
| `live-state-view.ts` | `TestLiveStateViewOfALooprailWithNone` | `TestLiveStateView` |
| `replay-update.ts`, `replay-header.ts` | `TestSimpleComponents` | The `updates` and `chips` replays |
| `status-gone.ts`, `status-header.ts`, `status-simple-switch.ts` | The `TestStatusWeb` tests' `statusComponents` | `TestStatusWebPageDrawsARunWhoseFileIsGone` and its kin |

- The six replay groups are flagged too: each replays in Chromium what a component case replaced, and none runs in the web check.
- The fake server and fixtures every page loads, `live-prelude.ts`, `live-search.ts`, `live-state-run.ts` and the Simple page's `kit.ts` and `design.ts`, are left out: they assert nothing of their own.

## What only a browser holds

Of the 47 Go tests whose owner is a real browser, the doc comments name layout or fit 21 times, history, Back or reload 17, focus 12, theme, colour or CSS 10, scrolling 10, a native dialog 4 and node identity once. No doc comment names event bubbling or script order. [The browser floor](report.md#what-a-page-leaves-the-next) says which of these need a context of their own.
