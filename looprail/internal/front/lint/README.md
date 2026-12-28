# The lint of the pages' TypeScript

`../biome.json` lints every `.ts` file under `looprail/internal/front/`, wherever it lies, with the `biome` that `nix develop` provides. It leaves out `render/testdata/` and every git-ignored file. The compiled output is `.js`, which the config never reads. `render/tslint_test.go` runs it, as part of `looprail-dev check web`, and holds the same files to the rules biome has no rule for.

## The rules

| Rule | Enforced by |
| --- | --- |
| No `any`, unless a `// biome-ignore lint/suspicious/noExplicitAny: <why>` says why. Biome fails a suppression with no reason. | `noExplicitAny`, `noImplicitAnyLet` |
| No unused code. | `noUnusedVariables`, `noUnusedImports`, `noUnusedFunctionParameters`, `noUnusedPrivateClassMembers`, `noUnusedLabels`, `noUnreachable` |
| No floating promise: await, return or `void` it. | `noFloatingPromises`, `noMisusedPromises` |
| No `// @ts-ignore`. | `noTsIgnore` |
| No `// @ts-nocheck`. | The Go test: biome has no rule for it. |
| A namespace is written with `namespace`, never `module`. | `useNamespaceKeyword` |
| A `///` directive is only `/// <reference path="..." />`. tsconfig sets the types and the libs. | The Go test: biome has no rule for it. |
| No suppression in a source but of an `any`. Every other exception goes in `biome.json`. | The Go test. |
| No HTML sink fed with markup that is not static, and no `document.write`. A string a script built reaches the page only through `looprail.markup`, by a row of the table below. | `html-sinks.grit`, and the Go test for the table. |
| No literal character of the private use area, U+E000 to U+F8FF, which shows as nothing and an editor may strip: a source writes it as an escape, `\uE000`. | The Go test. |

Biome skips its type inference under a folder named `.cache` or `node_modules`, so a checkout there would pass a floating promise. The test's own cases run under the repo's git-ignored `.tmp/`, so a checkout in such a place fails them.

## HTML sinks

The pages build their HTML as strings, and a lint cannot tell an escaped string from an unescaped one once it sits in a variable. So `html-sinks.grit` holds the line at the sink: a script writes `innerHTML` or `outerHTML` (with `=` or `+=`), or calls `insertAdjacentHTML`, only with a string literal, or a template literal with no substitution. Every other value is an error.

It catches the sink by its name, `el.innerHTML`, by its name quoted in brackets, `el['innerHTML']` or ``el[`innerHTML`]``, and after optional chaining, `el?.insertAdjacentHTML(…)`. A key in brackets that is not a quoted name, `el[k]`, is not caught: the lint cannot know what `k` holds. `document.write` and `document.writeln` are errors whatever they write.

A string a script built crosses into the page through one place, `ts/common/markup.ts`: `looprail.markup.put(el, html)` sets an element's content, and `looprail.markup.add(el, where, html)` inserts at `where`, as `insertAdjacentHTML` does. It is the one file `biome.json` leaves out of the plugin's `includes`, and it escapes nothing: each caller escapes what it passes, or passes HTML a server or markdown-it rendered.

Each script that calls it is a row below, with the number of its calls and why its HTML is safe. `TestEveryMarkupCallIsARowOfTheLintReadme` in `render/tslint_test.go` holds the rows to `markupCalls` there and to the calls in the sources, so a new call fails until someone has read it and added it to both. A script calls the helpers by name, `looprail.markup.put(`, never through an alias, so that each call is counted.

| Script | Calls | Why its HTML is safe |
| --- | --- | --- |
| `ts/simple/page.ts` | 2 | It swaps in the parts of the page as the server rendered them, with Go's `html/template`, which escapes every value, and reads the same HTML through a `<template>` to compare it. It builds no HTML itself. |
| `ts/common/live-header.ts` | 1 | It swaps the header's inputs and status bar into the Expert page as the server rendered them for the Simple page, with Go's `html/template`, which escapes every value. It builds no HTML itself. |
| `ts/common/markdown.ts` | 1 | It takes what `html` renders: markdown-it with `html: false`, so raw HTML shows as text, and rules that escape every text, listing, alt text and reference. A link reaches the page only when `allowed` passes it. |
| `ts/common/json.ts` | 2 | It takes what `value` and `html` draw: every key, string and name goes through `looprail.escape.esc`, a number is what `JSON.stringify` writes of it, and the rest is its own fixed tags, classes and words. |
| `ts/expert/page/line.ts` | 6 | Every page or run value goes through `looprail.kit.esc`, or `encodeURIComponent` in an address. The rest is numbers, the markup `looprail.kit.mini`, `icon` and `defs` draw for one of the format's kinds, and the state: a word of letters the page's own classes carry, so no markup can ride on it. |
| `ts/expert/page/chooser.ts` | 1 | It draws the looprail chooser's rows as strings. Every value read from the page goes through `looprail.kit.esc`, or into an address through `encodeURIComponent`. |
| `ts/expert/line/live-io.ts` | 3 | It takes the In and out button, the head of its modal and what a node took and gave. Every page or run value goes through `looprail.escape.esc`, or `looprail.json` draws it. The rest is the markup `looprail.kit.mini` and `icon` draw for a kind. |
| `ts/expert/line/live-rows.ts` | 2 | It draws the rows, folds and timelines of the Line as strings, with the tracks of `live-track.ts`. Every page or run value goes through `looprail.escape.esc`. The rest is numbers, times of day and the markup `looprail.kit.mini`, `icon` and `defs` draw for a kind. |
| `ts/expert/line/live-runs.ts` | 1 | It draws a stop's switch of its runs and why its gate sent the run back as strings. Every run value goes through `looprail.escape.esc`. The rest is numbers and its own fixed words and marks. |
| `ts/expert/notes/live-notes.ts` | 1 | It takes a note's lines as `live-notes-model.ts` writes them, with `looprail.escape.esc` as the escape: every run value, key and path goes through it. The rest is numbers, its own fixed tags and marks, and the class and part a row's kind picks from its own fixed words. |
| `ts/expert/state/live-design.ts` | 3 | It draws the live page's header and view from the run's design event as strings, as render draws a file. Every value of the design and every brief goes through `looprail.escape.esc`. The rest is numbers, its own fixed words and chip names, and the markup `looprail.kit.icon` draws for a kind. |
| `ts/expert/trail/live-trail.ts` | 3 | It draws the trail's head, its jump index and the phone's peek bar as strings. Every page or run value goes through `looprail.escape.esc`, or `looprail.json` draws it. The rest is numbers, times of day, its own words and marks, and what `looprail.kit.mini` draws for a kind. |
| `ts/expert/trail/live-trail-episodes.ts` | 1 | It draws the Episodes view of the trail as strings. Every page or run value goes through `looprail.escape.esc`. The rest is numbers, times of day, its own fixed words and marks, the markup `looprail.kit.mini` draws for a kind, and what `looprail.markdown` renders of an agent's text. |
| `ts/expert/trail/live-trail-flat.ts` | 2 | It draws the flat view of the trail as strings: its fixed head, and rows in which every page or run value goes through `looprail.escape.esc`. The rest is numbers, times of day, its own fixed words and marks, and the markup `looprail.kit.mini` draws for a kind. |
| `ts/linemap/map.ts` | 3 | It writes the Line map page's fixed parts, clears the page with an empty string, and writes the child's head of `trail.ts: childHead()`. |
| `ts/linemap/trail.ts` | 1 | It writes Back and the trail of the looprails dived through. Every step name, file name and looprail name goes through `looprail.escape.esc`, and an address through `looprail.escape.esc` after `encodeURIComponent`. The rest is its own fixed tags, words and chevron. |
| `ts/linemap/spotlight.ts` | 4 | It writes the strip, the "Marked" strip and the spotlight card. Each glance part, name, kind, key and description goes through `looprail.escape.esc`, and the values of `card.ts: remarks()` through the tokenizers of `syntax.ts`. The rest is shapes of `marks.ts` and `looprail.kit`, and its own tags. |
| `ts/linemap/state-page.ts` | 2 | It writes the State page, or empties it. Every name, key, description and address goes through `looprail.escape.esc`, and every schema, default and line of the file through the escaping tokenizers of `syntax.ts`, by way of `source.ts` and `card.ts`. The rest is its own fixed tags and words. |
| `ts/linemap/setup-page.ts` | 1 | It writes the Setup page. Every name, key, path, description, error and address goes through `looprail.escape.esc`, and every value and line of the file through the tokenizers of `syntax.ts`. A limit's colour names a kind only when it matches `[\w-]+`. The rest is numbers and its own words. |
| `ts/linemap/map-wide.ts` | 3 | It draws the wide map, its zones' captions, ways back's labels and ledger, from `marks.ts` and `ledger()`. Every name and caption of the document goes through `looprail.escape.esc`. The rest is numbers, its own tags and words, and what `looprail.kit.mini`, `icon` and `defs` draw for a kind. |
| `ts/linemap/map-narrow.ts` | 2 | It draws the narrow map from `marks.ts`, as `map-wide.ts` does. The rest is numbers and its own fixed tags. |
| `ts/linemap/card.ts` | 1 | It writes the full card, or empties it. Every name, key and description goes through `looprail.escape.esc`, and every value through the escaping tokenizers of `syntax.ts`, as the lines of `source.ts` do. The rest is shapes of `marks.ts` and `looprail.kit`, and its own tags. |
| `ts/linemap/app.ts` | 1 | It writes the Show chips: the names and titles of the layers of `address.ts`, its own fixed words, each through `looprail.escape.esc`. |
| `ts/linemap/legend.ts` | 1 | It draws the key to the map. Every kind of the definition document goes through `looprail.escape.esc`, or into `looprail.kit.mini`, which escapes it. The rest is its own fixed words and marks. |

### The site's scripts

The website's TypeScript, `site/ts/`, is linted with the same rules and plugin by `site/ts/biome.json`, and calls `looprail.markup` the same way. Its scripts are rows of this table, which `TestEverySiteMarkupCallIsARowOfTheLintReadme` in `sitegen/sitetest/scripts_test.go` holds to the calls in `site/ts/`. Every page of the site is the site's own text: no visitor's or run's value reaches these strings.

| Script | Calls | Why its HTML is safe |
| --- | --- | --- |
| `site/ts/landing/landing.ts` | 4 | It draws the kinds' shapes, the rail, the mock's list and the mock's Line from its own fixed steps, names and states. Each name, subtitle and state goes through `looprail.escape.esc`, a kind into `looprail.kit.mini`, which escapes it, and the rest is numbers and its own tags. |
| `site/ts/docs/demo.ts` | 9 | Table names, state words and terminal commands go through `looprail.escape.esc`; the player's bar and the robot's rail are its own tags and numbers. The captions and outputs its helpers take are the Docs scripts' own fixed HTML. |
| `site/ts/docs/cookbook.ts` | 3 | It draws fixed steps through `demo.step`, which escapes their names, and a checkpoint line that is one of its own fixed strings. |
| `site/ts/docs/pictures.ts` | 9 | It draws the pictures from its own fixed words, numbers and kinds: each word a visitor can pick, as a command's, goes through `looprail.escape.esc`, a kind into `looprail.kit.mini`, and a state's icon through `demo.sti`, from its own fixed state names. |
