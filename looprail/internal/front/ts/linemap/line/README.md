# The line map's models

`TestLineModels` in `linemap/map_test.go` runs the two suites of this folder in one Node process, with no page and no window, on every input of `modelInputs`. [The line map's visuals](../../../linemap/VISUALS.md) say what each row draws and which test holds it. This page says who owns each row, which faults the old and the new tests reject, and what they cost.

- `line.component.ts` holds the line: its order, every stop's address under each of the sixteen sets of layers, what both map shapes write for each set, and the tracks, dots, gate bars, fans and ways back worked out from the needs. It holds the strip and spotlight card of every stop and every move of `nav.ts` too, and each file drawn with no step.
- `pages.component.ts` holds the trail, the key to the map, the State and Setup pages, and the full card of every stop and of the overview in both views. Each row is held in full on the first of the routes that draw alike: the same file, the files it runs and what a mask reads as.
- The addresses of every step link, the crumbs, a folder's chooser, and the rows whose markup depends on the route are held on every route (`everyRoute`): the strips, the trail, the child's head, and the table links and dives of "Environment and secrets". So a leaf two routes reach keeps its addresses at each. A row no input exercises fails, and `examples` holds some rows to values written out by hand.
- `line.component.ts` names its rows in its list `owns`, and `pages.component.ts` by the keys of its tables `rows` and `cardRows`.

A component suite runs with `node --test --test-isolation=none`, which passes a file that throws as it registers its tests and leaves out every test after the throw. So each suite of `ts/linemap/` registers a first test that fails unless the file ran to its end.

## Owners

Every row is held on every input by a model, or is drawn by a page alone. `rows.ts` holds every row on `componentRowPages` in jsdom, and what a browser measures on `rowPages` in Chromium.

| Rows | Model on every input (`TestLineModels`) | Page alone (`pageOnly`) |
| --- | --- | --- |
| Header, menu, footer | none | H1-H5, Z1: `app.ts` writes them into the page |
| Show bar | B3, B5 (`pages.component.ts`); B4 (`line.component.ts`) | B1, B2 |
| Conditions | C1, C3, C5 | C2, C4: drawn through measured boxes |
| State | S1-S6, S8 | S7 |
| Lifetimes | F1-F4 | F5 |
| Facts | X1-X3 | none |
| The line | L1-L4, L6-L13 | L5, L14 |
| Trail bar | T1-T3 | none |
| State page | SP1-SP9 | none |
| Setup page | U1-U17 | none |
| Spotlight card | P1-P8 (`line.component.ts`) | none |
| Full card | K2-K12 | K1 |
| TOML view | V1-V5 | none |
| Key to the map | G1-G5 | none |

The assertions of the walks that ran on every input at both widths now have these owners.

| Former assertion of `TestLineComponents` on every input | Owner now |
| --- | --- |
| Both termini and one stop per step in stage order, at every route | `TestLineModels`, the line's order; `TestLineComponents` on the walks |
| The sixteen sets of layers on each distinct file: badges, zones, lives, ledger rows and marks, narrow chips | `TestLineModels`, both map shapes for every set at every route; `TestLineComponents` clicks every chip on the walks |
| Arrow keys, Home, End and Escape at every nested route | `TestLineModels`, `nav.step` at every route; `TestLineComponents` and the Chromium walks, the real keys |
| The address of each place read back | `TestLineModels`, every stop under every set, and every step link of every card and page |
| A dive into every nested chip and Back, at any depth | `TestLineModels`, the dive and Back moves; `TestLineComponents` on the walks, the clicks |
| A leaf two routes reach, at both | `TestLineModels`, with the addresses of each (`pages.component.ts`) |
| The first four inputs drawn with no step | `TestLineModels`, every file of every input with its steps taken out, on both maps; `TestLineComponents`, the first file of the walks on its page |

## Faults the old and the new tests reject

Each fault was put in the TypeScript of the start revision, `44964fcb`, under its tests, and of this change, under theirs, with `go generate` run after each. **Old** and **new** are the failing suites of the three: `TestLineModels`, `TestLineComponents` and `TestRowComponents`.

| Group | Fault | Old | New |
| --- | --- | --- | --- |
| Layers | Facts hidden while State is on (`marks.shownOf`) | all three | all three |
| Marks | No fork dot on the wide map | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |
| Marks | No append mark in the ledger | all three | all three |
| Cards | Line numbers of the TOML view one off (`source.ts`) | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |
| Cards | The lines of the TOML view one off | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |
| Cards | A masked remark shows as text (`card.ts`) | `TestLineModels` | `TestLineModels` |
| Cards | The crumbs' root is the file shown, not the file the page starts from | none | `TestLineModels` (K2) |
| Links | A step link's address leaves its route | none | `TestLineModels` |
| Clicks | A nested chip dives nowhere (`app.ts`) | `TestLineComponents`, `TestRowComponents` | `TestLineComponents`, `TestRowComponents` |
| Clicks | A Show chip toggles nothing (`map.ts`) | `TestLineComponents`, `TestRowComponents` | `TestLineComponents`, `TestRowComponents` |
| Keys | ArrowLeft moves on (`nav.ts`) | `TestLineModels`, `TestLineComponents` | `TestLineModels`, `TestLineComponents` |
| Spotlight | The stop before is the stop itself | all three | all three |
| Trail | Back stays at its level | `TestLineComponents`, `TestRowComponents` | all three |
| State page | "read by" leaves out the whole state file | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |
| Setup page | Limits after Named agents | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |
| Key to the map | No inputs shape | `TestRowComponents` | `TestLineModels`, `TestRowComponents` |

## What the suites cost

The web check's two `linemap` runs, first attempts, each test binary built beforehand, on CPUs 0 and 1 with `GOMAXPROCS=2`, on a shared 32-CPU host, three samples of each revision. CPU is user and system time; node is the Node processes' own, by suite, from `LOOPRAIL_WEB_TRACE`. Wave 1 is the pinned warm median of [the baseline report](../../../../../../docs/contributing/web-baseline/report.md#each-run-of-checksweb).

| Run | Wave 1 wall s, CPU s | Start revision, first attempt | Start revision, median | This change, first attempt | This change, median |
| --- | --- | --- | --- | --- | --- |
| `-run ^TestLineComponents$` | 39.19, 74.43 | 42.66, 75.19 | 46.99, 86.42 | 4.10, 6.53 | 4.02, 6.38 |
| `-skip ^TestLineComponents$` | 51.96, 96.77 | 74.21, 124.95 | 74.21, 124.95 | 39.41, 64.08 | 39.41, 65.48 |

| Suite, per sample | Start revision: processes, node CPU s | This change: processes, node CPU s |
| --- | --- | --- |
| Models, `linemap/line` | 1, 3.0 to 4.0 | 1, 9.2 to 9.3 |
| Walks in jsdom, `linemap` | 2, 74.9 to 107.7 | 2, 6.1 to 6.3 |
| Rows in jsdom, `linemap/rows` | 2, 61.6 to 99.8 | 2, 21.9 to 23.2 |
| Shell in jsdom, `linemap/shell` | 1, 0.8 to 1.0 | 1, 0.7 to 0.8 |
| Chromium | 25 loads, 25.9 to 38.9 s of load wall time | 25 loads, 28.0 to 28.5 s of load wall time |

The models cost about 6 CPU-s more, for every route of every input and the folders, and the walks and rows in jsdom about 110 to 180 CPU-s less. Both revisions start six Node processes on two CPUs. Holding the Setup page's table links and dives on every route, and each file with no step, came after these samples: `TestLineModels` alone then took 8.7 to 10.3 s and 11.2 to 12.7 CPU-s in two runs on the same two CPUs. The Chromium tests are unchanged. The host's load varied, so the start revision's samples range widely; CI has not measured either.
