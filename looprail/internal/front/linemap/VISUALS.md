# The line map page, visual by visual

Each row is one element the page draws: what it shows, where the looprail file says it, the field of the definition document it is drawn from, and the TypeScript module and function under `ts/linemap/` that draws it. The doc comment of each drawing function names the rows it draws.

`TestEachRowIsDrawn` in `page_test.go` has a sub-test per row id, run at 390 px and at 1440 px on the pages of every fixture of `testdata/`; the checks are in `testdata/checks/rows.js`, and each takes what it expects from the fixture's definition document. `TestEveryRowHasASubTest` reads the ids from the tables here and fails when one has no check, or a check no row.

Columns:

- **In the file**: the table and key of the looprail file.
- **Go today**: the type and field in `internal/spec/`.
- **Definition field**: the field of the definition document, `Definition` in `definition.go`.
- **New**: the module under `ts/linemap/` and its function, or the template, `assets/page.html.tmpl`.
- **Theme**: the theme variables of `theme.css`, or the shared shape or icon.

## Header and menu

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | The looprail's name, a link to the Line map | `[metadata].name` | `File.Name` | `files[root].name` | The template's `#lm-name`; `app.ts: head()` | `--fg`, `--accent` on hover |
| H2 | The file's path and its description, the description clipped to two lines under 900 px | the file's path; `[metadata].description` | `File.Path`, `File.Description` | `files[root].path`, `.description` | `#lm-path`, `#lm-lead`; `app.ts: head()` | `--muted`, `--mono` |
| H3 | The menu: Line map, State, Setup, the page shown marked `aria-current="page"` | none (page chrome) | none | none | The template's `nav.lm-menu a[data-page]`; `app.ts: pages()`, `setPage()`; `address.ts: read()`, `write()` | `--accent`, `--on-accent`, `--line` |
| H4 | The Theme button and its dialog | none | none | none | The template's `#theme-open`; the dialog is `common/theme.ts`, carried through `render.SharedScript("common/theme.js")`, not rewritten | the shared dialog's own, in `theme.css` |
| H5 | The header names the **root** looprail when dived in; the tab's title and the footer name the one shown | as H1 | as H1 | `root`, or the folder's `file=`; the file at `at` for the title | `app.ts: head()`, with `data.ts: at()` | |

## Footer

| # | Visual | In the file | Go today | Definition field | New | Theme |
| --- | --- | --- | --- | --- | --- | --- |
| Z1 | Footer: "Rendered by looprail render from `<file>`.", "A static reading of the file: what the looprail is set to do, not a run of it." and the version | the file's path | `File.Path`; `render.Version` | `files[k].path` of the looprail shown, `version` | The template's `footer.lm-foot`; `app.ts: head()` | `--muted` |
