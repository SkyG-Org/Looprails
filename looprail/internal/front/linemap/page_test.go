package linemap

import (
	"encoding/json"
	"fmt"
	"html"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	checkts "github.com/SkyG-Org/Looprail/looprail/internal/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/hometest"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

func TestMain(m *testing.M) { os.Exit(hometest.Run(func() int { return browsertest.Run(m) })) }

// widths are the two window sizes every page test runs at: a phone and a
// desktop.
var widths = []string{"390,844", "1440,1000"}

// drawn is the page of a fixture or of a folder of testdata/, by a name
// for its sub-tests.
type drawn struct {
	name string
	page []byte
}

// filePage draws the fixture at path, loaded from inside its folder, or
// answers nil when it does not load on its own, as a looprail that only
// loads from the looprail that runs it.
func filePage(t *testing.T, path string) []byte {
	t.Helper()
	var page []byte
	t.Run("load "+filepath.Base(path), func(t *testing.T) {
		t.Chdir(filepath.Dir(path))
		f, v := catalog.Load(filepath.Base(path), ".")
		if !v.Valid {
			return
		}
		var err error
		if page, err = HTML(f); err != nil {
			t.Fatal(err)
		}
	})
	return page
}

// folderPage draws the folder dir of testdata/ as looprail render does,
// from inside it.
func folderPage(t *testing.T, dir string) []byte {
	t.Helper()
	var page []byte
	t.Run("load "+filepath.Base(dir), func(t *testing.T) {
		t.Chdir(dir)
		files, err := catalog.Files(".")
		if err != nil {
			t.Fatal(err)
		}
		read := spec.NewFiles()
		entries := make([]Entry, len(files))
		for i, path := range files {
			entries[i].Path = path
			f, v := catalog.LoadIn(read, path, ".")
			if v.Valid {
				entries[i].File = f
			} else {
				entries[i].Errors = v.ErrorText()
			}
		}
		if page, err = Folder(filepath.Base(dir), ".", entries); err != nil {
			t.Fatal(err)
		}
	})
	if page == nil {
		t.FailNow()
	}
	return page
}

// pages draws every fixture of testdata/, and every folder of them.
func pages(t *testing.T) []drawn {
	t.Helper()
	var out []drawn
	dirs := map[string]bool{}
	for _, path := range fixtures(t) {
		dir := filepath.Dir(path)
		dirs[dir] = true
		if page := filePage(t, path); page != nil {
			out = append(out, drawn{filepath.Base(dir) + "/" + filepath.Base(path), page})
		}
	}
	for _, dir := range slices.Sorted(func(yield func(string) bool) {
		for d := range dirs {
			if !yield(d) {
				return
			}
		}
	}) {
		out = append(out, drawn{filepath.Base(dir) + "/", folderPage(t, dir)})
	}
	return out
}

// checksDir holds the page's browser checks: strict TypeScript on the
// shared testkit, ts/testkit, compiled once per test binary.
var checksDir = filepath.Join(pkgDir, "testdata", "checks")

// checkScript is the testkit and the checks of checksDir named, compiled
// to one script, in that order.
func checkScript(t *testing.T, names ...string) string {
	t.Helper()
	return checkts.CompileChecks(t, checksDir, names...)
}

// checked writes page with the check testdata/checks/<check> first in its
// head, and answers its file: address, with query and hash. A check of the
// form "a.ts+b.ts" puts both in the head, in that order.
func checked(t *testing.T, page []byte, check string, query url.Values, hash string) string {
	t.Helper()
	script := "<script>" + checkScript(t, strings.Split(check, "+")...) + "</script>\n"
	src := strings.Replace(string(page), "<head>\n", "<head>\n"+script, 1)
	file := filepath.Join(t.TempDir(), "page.html")
	if err := os.WriteFile(file, []byte(src), 0o600); err != nil {
		t.Fatal(err)
	}
	u := "file://" + file
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	return u + hash
}

// The checks compile under tsc --strict with the testkit, even where no
// browser runs them.
func TestTheChecksTypeCheck(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"any.ts", "keys.ts", "rows.ts", "shell.ts", "picker.ts", "theme.ts"} {
		if js := checkScript(t, name); !strings.Contains(js, "looprailTest") {
			t.Errorf("%s compiled to no script on the testkit", name)
		}
	}
}

// browse loads url in a tab the test borrows from the binary's pool, which
// clears what the page before it stored: a tab and a context per page would
// cost a renderer and about half a CPU-second each.
func browse(t *testing.T, size, url string, opts ...browsertest.Option) string {
	t.Helper()
	return browsertest.Pooled(t).Browse(t, 20*time.Second, size, url, opts...)
}

// browseAlone is browse in a new tab, for a page that moves through its
// history with history.go: in a borrowed tab it could reach the page of the
// test before.
func browseAlone(t *testing.T, size, url string) string {
	t.Helper()
	return browsertest.Shared(t).Browse(t, 20*time.Second, size, url)
}

// dataBlock is the definition document's block of a page.
var dataBlock = regexp.MustCompile(`(?s)<script type="application/json" id="looprail-definition">(.*?)</script>`)

func definitionJSON(t *testing.T, page []byte) json.RawMessage {
	t.Helper()
	blocks := dataBlock.FindAllSubmatch(page, -1)
	if len(blocks) != 1 {
		t.Fatalf("the page has %d definition blocks", len(blocks))
	}
	return blocks[0][1]
}

func componentDefinitions(t *testing.T, pages []drawn) map[string]json.RawMessage {
	t.Helper()
	definitions := map[string]json.RawMessage{}
	for _, p := range pages {
		if _, exists := definitions[p.name]; exists {
			t.Fatalf("duplicate fixture %s", p.name)
		}
		definitions[p.name] = definitionJSON(t, p.page)
	}
	return definitions
}

// pageDocument is the definition document a page carries, in its one block.
func pageDocument(t *testing.T, page []byte) *Definition {
	t.Helper()
	var d Definition
	if err := json.Unmarshal(definitionJSON(t, page), &d); err != nil {
		t.Fatalf("the definition block is no JSON: %v", err)
	}
	return &d
}

var (
	visualRow = regexp.MustCompile(`(?m)^\| ([A-Z]+[0-9]+) \|`)
	checkRow  = regexp.MustCompile(`(?m)^    ([A-Z]+[0-9]+): `)
	bodyTag   = regexp.MustCompile(`<body[^>]*>`)
	bodyAttr  = func(name string) *regexp.Regexp { return regexp.MustCompile(` data-` + name + `="([^"]*)"`) }
)

// untested are the rows of VISUALS.md with no check, and why.
var untested = map[string]string{
	"L15": "the demo's signal arrow, which the page does not draw",
}

// visualRows are the row ids of VISUALS.md, in its order.
func visualRows(t *testing.T) []string {
	t.Helper()
	var ids []string
	for _, m := range visualRow.FindAllStringSubmatch(read(t, filepath.Join(pkgDir, "VISUALS.md")), -1) {
		ids = append(ids, m[1])
	}
	if len(ids) == 0 {
		t.Fatal("VISUALS.md has no row")
	}
	return ids
}

// rowIDs are the ids of the checks of testdata/checks/rows.ts, in its
// order: the keys of its one table of checks, rows.
func rowIDs(t *testing.T) []string {
	t.Helper()
	source := read(t, filepath.Join(checksDir, "rows.ts"))
	_, body, ok := strings.Cut(source, "  const rows: Record<string, Row> = {\n")
	if !ok {
		t.Fatal("rows.ts has no table of checks")
	}
	body, _, ok = strings.Cut(body, "\n  };")
	if !ok {
		t.Fatal("rows.ts does not close its table of checks")
	}
	var ids []string
	for _, m := range checkRow.FindAllStringSubmatch(body, -1) {
		if slices.Contains(ids, m[1]) {
			t.Errorf("rows.ts registers %s twice", m[1])
		}
		ids = append(ids, m[1])
	}
	return ids
}

// measuredRow is an id of the set measured of rows.ts.
var measuredRow = regexp.MustCompile(`'([A-Z]+[0-9]+)'`)

// measuredIDs are the ids of the rows whose checks measure what only a
// browser can, the set measured of testdata/checks/rows.ts, which
// Chromium runs alone.
func measuredIDs(t *testing.T) []string {
	t.Helper()
	source := read(t, filepath.Join(checksDir, "rows.ts"))
	_, body, ok := strings.Cut(source, "  const measured = new Set([\n")
	if !ok {
		t.Fatal("rows.ts has no set measured")
	}
	body, _, ok = strings.Cut(body, "\n  ]);")
	if !ok {
		t.Fatal("rows.ts does not close its set measured")
	}
	var ids []string
	for _, m := range measuredRow.FindAllStringSubmatch(body, -1) {
		ids = append(ids, m[1])
	}
	return ids
}

// Every row of VISUALS.md but those untested has one check, and every
// check a row; every row Chromium measures has a check.
func TestEveryRowHasASubTest(t *testing.T) {
	rows := visualRows(t)
	checks := rowIDs(t)
	measured := measuredIDs(t)
	if len(measured) == 0 {
		t.Error("rows.ts measures no row in Chromium")
	}
	for _, id := range measured {
		if !slices.Contains(checks, id) {
			t.Errorf("rows.ts measures %s, which has no check", id)
		}
	}
	for _, id := range rows {
		if _, skip := untested[id]; !skip && !slices.Contains(checks, id) {
			t.Errorf("no check for %s", id)
		}
	}
	for _, id := range checks {
		if _, skip := untested[id]; skip || !slices.Contains(rows, id) {
			t.Errorf("no shipped row for %s", id)
		}
	}
	if len(slices.Compact(slices.Sorted(slices.Values(rows)))) != len(rows) {
		t.Errorf("duplicate row in VISUALS.md: %v", rows)
	}
}

// pageOnly are the rows of VISUALS.md no model holds, and why: a page
// alone draws them. rows.ts holds them in jsdom on componentRowPages, and
// in Chromium what only a browser measures.
var pageOnly = map[string]string{
	"H1":  "the header and its picker, which app.ts writes into the page",
	"H2":  "the header, which app.ts writes into the page",
	"H3":  "the menu of the template, which app.ts marks",
	"H4":  "the Theme button and the shared dialog",
	"H5":  "the header and the tab's title, which app.ts writes",
	"Z1":  "the footer, which app.ts writes",
	"B1":  "the sticky bar, which app.ts sets from the header's box",
	"B2":  "the Show chips, which app.ts draws and their clicks toggle",
	"C2":  "the zone of a fan, whose captions the wide map sets by measuring",
	"C4":  "the skip track, which the maps draw through measured points",
	"S7":  "the ledger's lines, ticks and guides, drawn by measuring",
	"F5":  "the narrow map's rails and key, drawn through measured points",
	"L5":  "the pass-through lanes, where a track sits on the page",
	"L14": "hover, focus and the spotlight's dimming, which CSS draws",
	"K1":  "the panel or the sheet, which the width and the scrim decide",
}

// modelRows are the ids of the rows TestLineModels holds on every input:
// the keys of the tables rows and cardRows of pages.component.ts and the
// list owns of line.component.ts.
func modelRows(t *testing.T) []string {
	t.Helper()
	var ids []string
	pages := read(t, filepath.Join(pkgDir, "..", "ts", "linemap", "line", "pages.component.ts"))
	for _, table := range []string{"const rows: Record<string, RouteCheck> = {\n", "const cardRows: Record<string, CardCheck> = {\n"} {
		_, body, ok := strings.Cut(pages, table)
		if !ok {
			t.Fatalf("pages.component.ts has no table %q", table)
		}
		body, _, _ = strings.Cut(body, "\n};")
		for _, m := range regexp.MustCompile(`(?m)^  ([A-Z]+[0-9]+): `).FindAllStringSubmatch(body, -1) {
			ids = append(ids, m[1])
		}
	}
	line := read(t, filepath.Join(pkgDir, "..", "ts", "linemap", "line", "line.component.ts"))
	_, owns, ok := strings.Cut(line, "const owns = [")
	if !ok {
		t.Fatal("line.component.ts has no list owns")
	}
	owns, _, _ = strings.Cut(owns, "];")
	for _, m := range measuredRow.FindAllStringSubmatch(owns, -1) {
		ids = append(ids, m[1])
	}
	return ids
}

// Every row of VISUALS.md but those untested has an owner: a model, which
// holds it on every file of every input at every route with no page, or,
// for those of pageOnly, the page alone. rows.ts holds every row on the
// pages of componentRowPages too.
func TestEveryRowHasAnOwner(t *testing.T) {
	rows := visualRows(t)
	models := modelRows(t)
	if len(models) == 0 {
		t.Fatal("no model holds a row")
	}
	for _, id := range rows {
		_, skip := untested[id]
		_, page := pageOnly[id]
		model := slices.Contains(models, id)
		switch {
		case skip:
		case model && page:
			t.Errorf("%s is held by a model and listed as drawn by a page alone", id)
		case !model && !page:
			t.Errorf("no model holds %s, and it is not listed as drawn by a page alone", id)
		}
	}
	for _, id := range append(slices.Clone(models), slices.Collect(maps.Keys(pageOnly))...) {
		if !slices.Contains(rows, id) {
			t.Errorf("%s is no row of VISUALS.md", id)
		}
	}
}

// componentRowPages are the pages TestRowComponents draws in jsdom: between
// them they hold every feature any page of testdata/ holds, as
// TestRowPageSelection holds, a dive two levels deep, a folder with a
// picker and a stop of every kind.
var componentRowPages = []string{"layers/layers.toml", "lines/lines.toml", "env/env.toml", "nested/", "shape/a.toml", "kinds/kinds.toml", "shell/long.toml"}

// Each row of VISUALS.md is drawn as the definition says, and the page's
// own bindings move it, on the pages of componentRowPages, at both widths,
// in jsdom: every check of rows.ts runs, all but what a browser alone
// measures (layout, computed style, scrolling and real focus). The pages
// are drawn in batches, each a Node process of its own, and at each width
// every page is drawn once and some page dives into a looprail step.
// TestLineModels holds what each row writes on every input, with no page.
func TestRowComponents(t *testing.T) {
	var all []drawn
	for _, p := range pages(t) {
		if slices.Contains(componentRowPages, p.name) {
			all = append(all, p)
		}
	}
	if len(all) != len(componentRowPages) {
		t.Fatalf("of the row pages %v, testdata/ draws %d", componentRowPages, len(all))
	}
	if len(all) == 0 {
		t.Fatal("no row fixtures")
	}
	definitions := componentDefinitions(t, all)
	checks := checkScript(t, "rows.ts")
	ids := rowIDs(t)
	t.Parallel()
	reports := t.TempDir()
	t.Run("batches", func(t *testing.T) {
		size := func(p drawn) int { return len(definitions[p.name]) }
		browsertest.Split(t, all, size, func(t *testing.T, batch []drawn) {
			f, err := os.CreateTemp(reports, "rows-*.jsonl")
			if err != nil {
				t.Fatal(err)
			}
			if err := f.Close(); err != nil {
				t.Fatal(err)
			}
			browsertest.Components(t, "../ts", "linemap/rows", map[string]any{
				"definitions": componentDefinitions(t, batch), "page": string(all[0].page), "widths": widths,
				"checks": checks, "ids": ids, "report": f.Name(),
			})
		})
	})
	if t.Failed() {
		return
	}
	files, err := filepath.Glob(filepath.Join(reports, "*.jsonl"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no batch reported: %v, %v", files, err)
	}
	drew, dived := map[string][]string{}, map[string]bool{}
	for _, file := range files {
		for line := range strings.Lines(read(t, file)) {
			var r struct {
				Size         string
				Names, Dived []string
			}
			if err := json.Unmarshal([]byte(line), &r); err != nil {
				t.Fatalf("%s: %v", file, err)
			}
			drew[r.Size] = append(drew[r.Size], r.Names...)
			dived[r.Size] = dived[r.Size] || len(r.Dived) > 0
		}
	}
	var names []string
	for _, p := range all {
		names = append(names, p.name)
	}
	slices.Sort(names)
	for _, size := range widths {
		if got := slices.Sorted(slices.Values(drew[size])); !slices.Equal(got, names) {
			t.Errorf("at %s the batches drew %v, not each page once: %v", size, got, names)
		}
		if !dived[size] {
			t.Errorf("no nested dive at %s", size)
		}
	}
}

// rowPages are the pages TestEachRowIsDrawn loads in Chromium: between
// them they draw every row a browser measures, a file of each layer, of
// every track, of state keys, of lifetimes and of a dive two levels deep,
// and a folder with a picker.
var rowPages = []string{"layers/layers.toml", "lines/lines.toml", "env/env.toml", "nested/"}

// Each row of VISUALS.md is drawn as the definition says in Chromium too,
// where its check measures what jsdom cannot: on the pages of rowPages, at
// both widths, the rows of the set measured of rows.ts alone, and of them
// only what jsdom cannot hold, one sub-test per row id, which reads what
// the row's check found on each page.
func TestEachRowIsDrawn(t *testing.T) {
	eachRowIsDrawn(t, true, func(t *testing.T, size, url string) string {
		return browse(t, size, url, browsertest.ExactViewport)
	})
}

// OneTabEnv, set, runs TestEachRowIsDrawnInOneTab.
const OneTabEnv = "LOOPRAIL_WEB_ONE_TAB"

// TestEachRowIsDrawnInOneTab is TestEachRowIsDrawn with every page loaded
// in one Tab, one after another, the history of the loads before each
// kept. It tells the web baseline's ledger whether the rows that read
// history need a tab of their own, and runs only when OneTabEnv is set.
func TestEachRowIsDrawnInOneTab(t *testing.T) {
	if os.Getenv(OneTabEnv) == "" {
		t.Skip(OneTabEnv + " is not set")
	}
	tab := browsertest.NewTab(t)
	eachRowIsDrawn(t, false, func(t *testing.T, size, url string) string {
		return tab.Browse(t, 20*time.Second, size, url, browsertest.ExactViewport)
	})
}

// eachRowIsDrawn loads each page of rowPages with load, side by side when
// parallel, in one load that looks at both widths, and checks each
// measured row on them all.
// With no Chromium it skips, or fails when CI is set, as its pages would:
// it checks what they found once they have all loaded.
func eachRowIsDrawn(t *testing.T, parallel bool, load func(t *testing.T, size, url string) string) {
	browsertest.Chromium(t)
	type found struct {
		page, size string
		rows       map[string]string
	}
	var (
		mu  sync.Mutex
		all []found
	)
	dived := map[string]bool{}
	registered := measuredIDs(t)
	var chosen []drawn
	for _, p := range pages(t) {
		if slices.Contains(rowPages, p.name) {
			chosen = append(chosen, p)
		}
	}
	if len(chosen) != len(rowPages) {
		t.Fatalf("of the row pages %v, testdata/ draws %d", rowPages, len(chosen))
	}
	if parallel {
		t.Parallel()
	}
	t.Run("pages", func(t *testing.T) {
		for _, p := range chosen {
			t.Run(p.name, func(t *testing.T) {
				if parallel {
					t.Parallel()
				}
				// rows.ts runs the rows at each of widths in one load, a
				// look each, and writes each look's answers by its size.
				tag := bodyTag.FindString(load(t, widths[0], checked(t, p.page, "rows.ts", nil, "")))
				m := bodyAttr("rows").FindStringSubmatch(tag)
				if m == nil {
					t.Fatalf("the checks wrote no rows: %s", tag)
				}
				bySize := map[string]map[string]string{}
				if err := json.Unmarshal([]byte(html.UnescapeString(m[1])), &bySize); err != nil {
					t.Fatal(err)
				}
				var divedAt []string
				if d := bodyAttr("dived").FindStringSubmatch(tag); d != nil {
					if err := json.Unmarshal([]byte(html.UnescapeString(d[1])), &divedAt); err != nil {
						t.Fatal(err)
					}
				}
				mu.Lock()
				defer mu.Unlock()
				for _, size := range widths {
					rows, ok := bySize[size]
					if !ok {
						t.Fatalf("the checks wrote no rows at %s: %s", size, tag)
					}
					for id := range rows {
						if !slices.Contains(registered, id) {
							t.Errorf("unregistered row %s ran", id)
						}
					}
					all = append(all, found{p.name, size, rows})
					if slices.Contains(divedAt, size) {
						dived[size] = true
					}
				}
			})
		}
	})
	if t.Failed() {
		return
	}
	for _, size := range widths {
		if !dived[size] {
			t.Errorf("no fixture dived into a looprail step at %s", size)
		}
	}
	for _, id := range registered {
		t.Run(id, func(t *testing.T) {
			for _, f := range all {
				got, ok := f.rows[id]
				switch {
				case !ok:
					t.Errorf("%s at %s: no check ran", f.page, f.size)
				case got != "":
					t.Errorf("%s at %s: %s", f.page, f.size, got)
				}
			}
		})
	}
}

// The shell at both widths, in jsdom (ts/linemap/shell/shell.component.ts):
// the page an address opens and the address it writes back, the menu's
// mark, the title, one history entry per click, Back and Forward, and no
// element of a run's progress, on the page of testdata/shape/a.toml.
func TestShellComponents(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "shape", "a.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	definition := definitionJSON(t, page)
	t.Parallel()
	browsertest.Components(t, "../ts", "linemap/shell", map[string]any{
		"page": string(page), "definition": definition, "widths": widths,
	})
}

// The shell on a phone, where only a browser measures it: on each page
// the menu opens, nothing is wider than the window and the menu's controls
// are 40 px square at least (testdata/checks/shell.ts). What page an
// address opens and the address it writes back are cases of
// ts/linemap/address.test.ts; the menu, the title, the history and what
// the page leaves out are those of TestShellComponents.
func TestTheShell(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "shape", "a.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	browse(t, "390,844", checked(t, page, "shell.ts", nil, ""))
}

// The page's colours follow the theme: in every style, light and dark,
// and every colour-vision correction, its background, a track and a
// string token of the TOML view take their variables' colours, which
// change with the style and the mode, at both widths, in one load, a look
// each (testdata/checks/theme.ts).
func TestTheColoursFollowTheTheme(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "card", "card.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	t.Parallel()
	browse(t, widths[0], checked(t, page, "theme.ts", nil, ""), browsertest.ReducedMotion)
}

func TestLooprailPicker(t *testing.T) {
	dir := t.TempDir()
	write := func(name, src string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"noinput.toml", "nooutput.toml"} {
		write(name, read(t, filepath.Join(pkgDir, "testdata", "ends", name)))
	}
	long := read(t, filepath.Join(pkgDir, "testdata", "shell", "long.toml"))
	write("copy.toml", long)
	write("original.toml", long)
	for i := range 10 {
		name := fmt.Sprintf("long-%02d", i)
		write(name+".toml", strings.Replace(long, "A looprail", name+" looprail", 1))
	}
	page := folderPage(t, dir)
	for _, size := range []string{"390,844", "1280,900"} {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browseAlone(t, size, checked(t, page, "picker.ts", nil, "#map&file=noinput.toml&sel=make&card=1"))
		})
	}
}

// rowFeatures are what a page's definition document holds of what the
// rows of VISUALS.md draw: each a reason a row's check has something to
// hold on it, the file a page starts from and every file it dives into.
func rowFeatures(d *Definition) map[string]bool {
	out := map[string]bool{}
	has := func(name string, ok bool) {
		if ok {
			out[name] = true
		}
	}
	has("folder", d.Folder != nil)
	var depth func(key string, seen map[string]bool) int
	depth = func(key string, seen map[string]bool) int {
		f := d.Files[key]
		if f == nil || seen[key] {
			return 0
		}
		seen[key] = true
		defer delete(seen, key)
		most := 0
		for _, s := range f.Steps {
			if s.Runs != nil && d.Files[s.Runs.File] != nil {
				most = max(most, 1+depth(s.Runs.File, seen))
			}
		}
		return most
	}
	for key, f := range d.Files {
		n := depth(key, map[string]bool{})
		has("nested", n >= 1)
		has("nested twice", n >= 2)
		has("json", f.Format == "json")
		has("masked", d.Hidden != "" && strings.Contains(f.Source, d.Hidden))
		has("no input", len(f.Inputs) == 0)
		has("no output", len(f.Outputs) == 0)
		has("tmpdirs", len(f.Tmpdirs) > 0)
		has("config", len(f.Config) > 0)
		has("limits", len(f.Limits) > 0)
		has("operator", f.Operator != nil)
		has("other tables", slices.ContainsFunc(f.Tables, func(t TableDef) bool { return t.Name != "metadata" && t.Name != "config" }))
		has("env below", len(f.EnvBelow) > 0)
		for _, e := range f.Env {
			has("env "+e.Group, true)
		}
		for _, a := range f.Agents {
			has("agent "+map[bool]string{true: "run", false: "step"}[a.Lifetime == "run"], true)
			has("operator agent", a.Operator)
		}
		for _, k := range f.State {
			has("state set", len(k.SetBy) > 0)
			has("state append", len(k.AppendedBy) > 0)
			has("state read", len(k.ReadBy) > 0)
			has("state file", len(k.FileReadBy) > 0)
			has("state output", len(k.Outputs) > 0)
		}
		users := map[string]int{}
		for _, s := range f.Steps {
			for _, n := range s.Needs {
				users[n]++
			}
		}
		for _, s := range f.Steps {
			has("fork", users[s.Name] > 1)
			has("join", len(s.Needs) > 1)
			has("gate", s.Gate)
			has("when", s.When != "")
			has("one of", len(s.OneOf) > 0)
			has("fan", s.ForEach != nil && s.Runs == nil && s.Kind != "looprail")
			has("stacked ring", s.ForEach != nil && (s.Runs != nil || s.Kind == "looprail"))
			has("way back", s.OnFail != nil && !s.OnFail.Ahead)
			has("way on", s.OnFail != nil && s.OnFail.Ahead)
			has("brief", s.Brief != nil)
			has("until", s.Until != nil)
			has("human", s.Kind == "human")
			has("long name", len(s.Name) > 40)
			has("state file", s.ReadsStateFile)
			has("kind "+s.Kind, true)
		}
	}
	return out
}

// The pages of componentRowPages, which TestRowComponents alone draws in
// jsdom, hold between them every feature of rowFeatures that any page of
// testdata/ holds: a fixture with a feature none of them has fails here
// until one of them has it, or it takes one of their places. The pages of
// rowPages, which TestEachRowIsDrawn loads in Chromium, are among them.
func TestRowPageSelection(t *testing.T) {
	all := pages(t)
	for _, name := range rowPages {
		if !slices.Contains(componentRowPages, name) {
			t.Errorf("Chromium loads %s of rowPages, which componentRowPages leaves out", name)
		}
	}
	for _, name := range componentRowPages {
		if !slices.ContainsFunc(all, func(p drawn) bool { return p.name == name }) {
			t.Errorf("%s of componentRowPages is no page of testdata/", name)
		}
	}
	features := map[string]map[string]bool{}
	covered := map[string]bool{}
	for _, p := range all {
		features[p.name] = rowFeatures(pageDocument(t, p.page))
		if slices.Contains(componentRowPages, p.name) {
			maps.Copy(covered, features[p.name])
		}
	}
	if len(covered) == 0 {
		t.Fatal("no page of componentRowPages holds a feature")
	}
	for _, p := range all {
		for f := range features[p.name] {
			if !covered[f] {
				t.Errorf("%s holds %s, which no page of componentRowPages holds", p.name, f)
			}
		}
	}
}
