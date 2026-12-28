# The Expert page's scenarios

A scenario of the Expert page is a strict TypeScript check of this folder, on [the testkit](../../../ts/testkit/), which `internal/browsertest` compiles once per test binary. `checks/prelude.d.ts` types what `render/testdata/live-prelude.js`, which runs first on a live page in place of the server, gives it, such as `check`, `until`, `send`, `push` and `pass`. Each check is one IIFE, since the checks compile as one program.

- `testScript` in `render/live_test.go` puts a check in a page's head, and `liveFile` takes one by its name, `live-core.ts`, beside the scripts of `testdata/` that are still JavaScript.
- `liveComponent` runs such a page in jsdom, by `expert/core/scenario/scenario.component.ts`, at each width it is given and with a query in its address: the scenario passes once it marks the body `data-test="passed"`. Each Go test runs its own, so a scenario keeps its test's name.
- A scenario runs only there. What only a browser can measure, a fit at a width, an overflow, a contrast or real focus, is a small check of its own, such as `live-detail-layout.ts`. It feeds the page just what the measure needs, and a slim Chromium test runs it. Or a Go test reads it from the CSS. Only `live-state-view.ts` runs in both: `TestLiveStateView` keeps the State view of state.toml in Chromium, at three widths, and its looprail with no state runs in jsdom.
- `live-state-run.ts` is no scenario: it sets `window.testStateRun` and `window.testStates`, typed by `checks/state.d.ts`, for the state scenarios after it, `live-state-line.ts` and `live-modal.ts`. `internal/cli`'s `TestStatusWebPageDrawsTheRecordedStateRun` runs `live-state-io.ts` and `live-state-view.ts` on the page `status --web` serves.

| Check | Its tests in jsdom | What stays in Chromium or in a CSS test |
| --- | --- | --- |
| `live-core.ts` | `TestLiveCore` | Nothing |
| `live-records.ts` | `TestLiveRecords` | Nothing |
| `live-loops.ts`, `live-loops-line.ts` | `TestLiveLoops` | Nothing |
| `live-rows.ts` | `TestLiveRows` | `TestLiveRowsRail`, `live-rows-rail.ts`: the rail's unused and taken on_fail paths, which the Line draws from layout |
| `live-nodes.ts`, `live-node-param.ts` | `TestLiveNodes`, `TestLiveOpensTheNodeOfItsAddress` | `TestLiveNodesReveal`, `live-nodes-reveal.ts`: an opened node scrolls into view |
| `live-detail.ts` | `TestLiveDetail`, `TestLiveDetailItems` | `TestLiveDetailInTheBrowser`, `live-detail-layout.ts`: the feed's scroll, the panel kept scrolled, the question under Answer and contrast. `TestTheQuestionTakesARowOfItsOwn` holds the question's CSS |
| `live-elements.ts` | `TestLiveElementsAreFoundByTheirName` | Nothing |
| `live-favicon.ts` | `TestLiveFaviconFollowsTheRun`, on the fake clock | Nothing |
| `setup.ts`, `live-setup.ts` | `TestSetupInTheBrowser`, `TestLiveSetup` | `TestTheSetupCardKeepsItsFolderAndChipsInIt` and `TestTheSetupShowsInPlaceOfTheLine` hold the CSS |
| `page.ts` | `TestPageInTheBrowser` | `TestPageLayoutInTheBrowser`, `page-layout.ts`: colours, the return paths, the steps panel's fit and the saved look on reload |
| `live-state.ts` | `TestLiveState`, `TestLiveStateOfALooprailWithNone` | `TestTheStateChipsLookPressable` holds the chips' cursor and border |
| `live-state-history.ts` | `TestLiveStateViewTruncatedHistory` | Nothing |
| `live-state-view.ts` | `TestLiveStateViewOfALooprailWithNone` | `TestLiveStateView`, at 390, 820 and 1440: focus, themes, stacking, overflow, back and reload |
| `live-state-io.ts` | `TestLiveStateIO`, `TestLiveStateIOOfAnAgentStep`, `TestLiveStateIOOfALooprailWithNone` | `TestLiveStateIOIsLegibleInEachTheme`, `live-state-io-legible.ts`: contrast and overflow |
| `live-state-render.ts` | `TestThePageDrawsTheStateAsTheLivePage` | Nothing |
| `live-state-line.ts` | `TestLiveStateOnTheLine`, `TestLiveStateOnTheLineOfALooprailWithNone` | `TestLiveStateOnTheLineInTheBrowser`, `live-state-line-layout.ts`: the fade, the bar's fit, the focus ring and the themes |
| `live-modal.ts` | None | `TestLiveModal`: the shell of the modals, whose focus, inert page, sizes and themes need a layout |
