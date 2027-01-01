# The Expert page's scenarios

A scenario of the Expert page is a strict TypeScript check of this folder, on [the testkit](../../../ts/testkit/), which `internal/browsertest` compiles once per checkout, kept under its key in `looprail/.tmp/tsbuild/` and read by every test binary, with the declarations the Expert page's TypeScript emits. Each check is one IIFE or block, since the checks compile as one program.

- `live-prelude.ts` runs first on a live page in place of the server: it fakes `EventSource` and `fetch`, and reads the test's fixture, a `LiveFixture`, from `<meta name="looprail-test-live">`, typing each part it puts on `window`.
- It gives the checks after it `check`, `until`, `$`, `$$`, `click`, `send`, `push`, `sendParts`, `posted`, `route`, `liveFeed`, `liveDesign`, `stateRun`, `pass`, `MARKDOWN` and `markdownShows`. It puts them on `globalThis`, as `prelude.d.ts` declares them, so a check calls each by its bare name and Biome holds each file to what it uses. `live-search.ts` puts `fakeSearch` there too. The Simple page's, `internal/cli`'s and `front/parity`'s checks run after it too.
- `live-search.ts` answers the content route's search as the server does, which web's `TestTheLivePreludeSearchesAsTheServerDoes` holds. It freezes each record it indexes, so a check changes a record by putting a changed copy in its place, and indexes again when a place holds another record.
- `livePrelude` and `liveCheck` in `render/live_test.go` put the prelude and a check in a live page's head, and `liveFile` takes the checks by name, `live-core.ts`.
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
| `live-setup.ts` | `TestLiveSetup` | `TestTheSetupCardKeepsItsFolderAndChipsInIt` and `TestTheSetupShowsInPlaceOfTheLine` hold the CSS |
| `live-state.ts` | `TestLiveState`, `TestLiveStateOfALooprailWithNone` | `TestTheStateChipsLookPressable` holds the chips' cursor and border |
| `live-state-history.ts` | `TestLiveStateViewTruncatedHistory` | Nothing |
| `live-state-view.ts` | `TestLiveStateViewOfALooprailWithNone` | `TestLiveStateView`, at 390, 820 and 1440: focus, themes, stacking, overflow, back and reload |
| `live-state-io.ts` | `TestLiveStateIO`, `TestLiveStateIOOfAnAgentStep`, `TestLiveStateIOOfALooprailWithNone` | `TestLiveStateIOIsLegibleInEachTheme`, `live-state-io-legible.ts`: contrast and overflow |
| `live-state-line.ts` | `TestLiveStateOnTheLine`, `TestLiveStateOnTheLineOfALooprailWithNone` | `TestLiveStateOnTheLineInTheBrowser`, `live-state-line-layout.ts`: the fade, the bar's fit, the focus ring and the themes |
| `live-modal.ts` | `TestLiveComponents`, `expert/shell/modal.component.ts`: make, the attributes and sizes, Esc and the scrim, busy, the toast, the queue, the free callback and what stands down while a modal is open | `TestLiveModal`: focus in and back, Tab kept in, the page behind still, the sizes, the foot in view, the body that scrolls and busy moving focus. `TestTheModalTintsColourTheEdgeAndTheHead` holds the tints |
| `live-trail.ts` | `TestLiveComponents`, by `expert/core/live.component.ts`, at 390 alone | `TestLiveTrail`: sticky headers, the index scrolling within itself, jumps and select scrolled into sight, follow-live by scrolling, the node shown on the Line and the native value viewer |
| `live-keys.ts` | The same | `TestLiveKeys`: the line of keys, selections in sight, gg and G scrolling, focus, and the Line's and a step's details' own keys |
| `live-flat.ts`, `live-link.ts` | `TestLiveComponents`, by `expert/trail/live-trail.component.ts`: `live-flat.ts` at 1440 alone, `live-link.ts` at 390 alone, its phone's tap and then what a desktop checks | `TestLiveFlat`: the columns each width shows, the drag, the native value viewer, a phone's two-line rows, follow-live by scrolling and the view over a reload. `TestLiveLink`, at 1440 alone: the selected row scrolled into sight, and nothing after it |
| `live-notes.ts` | `TestLiveComponents`, `expert/notes/notes.component.ts` | `TestLiveNotes`: the margin or under, the note level with its row, the drag, the reload, reduced motion and Follow live |
| `live-opwork.ts` | `TestLiveComponents`, `expert/op/op.component.ts` and `expert/shell/retitle.component.ts` | `TestLiveOperatorLayout`: the column beside the evidence, the view's scroll and fit, and the title above the name |
| `live-opctl.ts` | `TestLiveComponents`, `expert/op/opctl.component.ts` | `TestLiveServedAskOperatorIsTheSimplePagesControl`: the control's cursor, font, radius, height and fit |
| `live-outputs.ts` | `TestLiveComponents`, `expert/shell/outputs.component.ts` | `TestLiveOutputs`: the modal's width, the foot in view, focus, and the native value viewer |
| `live-scroll.ts` | None | `TestLiveServedHeaderStaysWhileAModalScrolls`: all of it is scrolling |
| `live-end.ts`, `live-header.ts`, `live-inputs.ts`, `live-io.ts`, `live-lanes.ts`, `live-line.ts`, `live-panel.ts`, `live-splits.ts`, `returns.ts` | None; `kit.test.ts` and `live.test.ts` hold the paths and references they read | Their tests, each a layout, a fit, an animation or real focus |
| `live-parity.ts` | `front/parity`'s replay, by `expert/core/parity/parity.component.ts`, which reads the page's facts | Nothing |

- Trail, Keys, Flat and Link boot once in jsdom, at the width whose code covers the other's: a phone only adds the sheet and the peek bar, and jsdom lays out no panel, so Flat's is narrow at either width.
- What they decide with no page, the keys, the search's walk, the selection, follow-live, the bounds, the links to the notes and the rules a width changes, is `ts/expert/trail/live-trail-walk.test.ts`'s and `live-link-model.test.ts`'s, at both widths.
- A replay of a group, `LOOPRAIL_BROWSER_REPLAY=trail` and the like, boots its scenario at both widths again, as `widths` in `ts/dom.ts` says, and adds its Chromium assertions, for parity with the old journeys.

`TestLiveControl`, `TestLiveServedStatusBarHoldsTheControls`, `TestLiveOutline`, `TestLiveOperator`, `TestLiveOperatorUpdate` and `TestLiveGone` run nothing in Chromium any more: `expert/shell/control.component.ts`, `outline.component.ts` and `expert/op/op.component.ts` hold them in jsdom, and `TestTheEmptyStatusBarHides` and `TestTheStepListStatesRead` their CSS.
