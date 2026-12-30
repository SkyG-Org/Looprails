package linemap

import (
	"encoding/json"
	"fmt"
	"html"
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

// browse loads url in a tab of the test binary's one browser context, as
// no check of the package writes storage or changes the theme, and a
// context per page would cost about half a CPU-second each.
func browse(t *testing.T, size, url string, opts ...browsertest.Option) string {
	t.Helper()
	return browsertest.Shared(t).Browse(t, 20*time.Second, size, url, opts...)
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

// Each row of VISUALS.md is drawn as the definition says, on the page of
// every fixture and folder of testdata/, at both widths, in jsdom: every
// check of rows.ts runs, all but what a browser alone measures (layout,
// computed style, scrolling and real focus). The pages are drawn in
// batches, each a Node process of its own, and at each width every page
// is drawn once and some page dives into a looprail step.
func TestRowComponents(t *testing.T) {
	all := pages(t)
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

// eachRowIsDrawn loads each page of rowPages at both widths with load,
// side by side when parallel, and checks each measured row on them all.
func eachRowIsDrawn(t *testing.T, parallel bool, load func(t *testing.T, size, url string) string) {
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
			for _, size := range widths {
				t.Run(p.name+"@"+size, func(t *testing.T) {
					if parallel {
						t.Parallel()
					}
					tag := bodyTag.FindString(load(t, size, checked(t, p.page, "rows.ts", nil, "")))
					m := bodyAttr("rows").FindStringSubmatch(tag)
					if m == nil {
						t.Fatalf("the checks wrote no rows: %s", tag)
					}
					rows := map[string]string{}
					if err := json.Unmarshal([]byte(html.UnescapeString(m[1])), &rows); err != nil {
						t.Fatal(err)
					}
					for id := range rows {
						if !slices.Contains(registered, id) {
							t.Errorf("unregistered row %s ran", id)
						}
					}
					mu.Lock()
					defer mu.Unlock()
					all = append(all, found{p.name, size, rows})
					if bodyAttr("dived").MatchString(tag) {
						dived[size] = true
					}
				})
			}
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
// change with the style and the mode (testdata/checks/theme.ts).
func TestTheColoursFollowTheTheme(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "card", "card.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	for _, size := range widths {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, checked(t, page, "theme.ts", nil, ""), browsertest.ReducedMotion)
		})
	}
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
			browse(t, size, checked(t, page, "picker.ts", nil, "#map&file=noinput.toml&sel=make&card=1"))
		})
	}
}
