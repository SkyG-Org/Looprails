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

// checked writes page with the script testdata/checks/<check> first in
// its head, and answers its file: address, with query and hash. A check
// of the form "a.js+b.js" puts each script in the head, in that order.
func checked(t *testing.T, page []byte, check string, query url.Values, hash string) string {
	t.Helper()
	var scripts strings.Builder
	for name := range strings.SplitSeq(check, "+") {
		scripts.WriteString("<script>" + read(t, filepath.Join(pkgDir, "testdata", "checks", name)) + "</script>\n")
	}
	src := strings.Replace(string(page), "<head>\n", "<head>\n"+scripts.String(), 1)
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

func rowIDs(t *testing.T, suite string) []string {
	t.Helper()
	source := read(t, filepath.Join(pkgDir, "testdata", "checks", "rows.js"))
	_, body, ok := strings.Cut(source, "  const "+suite+" = {\n")
	if !ok {
		t.Fatalf("no %s checks", suite)
	}
	body, _, ok = strings.Cut(body, "\n  };")
	if !ok {
		t.Fatalf("unclosed %s checks", suite)
	}
	var ids []string
	for _, m := range checkRow.FindAllStringSubmatch(body, -1) {
		if slices.Contains(ids, m[1]) {
			t.Errorf("%s registers %s twice", suite, m[1])
		}
		ids = append(ids, m[1])
	}
	return ids
}

func TestEveryRowHasASubTest(t *testing.T) {
	rows := visualRows(t)
	browser := rowIDs(t, "rows")
	semantic := rowIDs(t, "semantic")
	doc := read(t, filepath.Join(pkgDir, "VISUALS.md"))
	listed := func(owner string) []string {
		m := regexp.MustCompile(`(?m)^\| ` + regexp.QuoteMeta(owner) + ` \| ([A-Z0-9 ]+) \|$`).FindStringSubmatch(doc)
		if m == nil {
			t.Fatalf("missing %s list", owner)
		}
		return strings.Fields(m[1])
	}
	only := listed("TestRowComponents")
	mixed := listed("TestRowComponents and TestEachRowIsDrawn")
	want := slices.Concat(only, mixed)
	slices.Sort(want)
	slices.Sort(semantic)
	if !slices.Equal(want, semantic) {
		t.Errorf("component owners %v, registered %v", want, semantic)
	}
	for _, id := range rows {
		if _, skip := untested[id]; !skip && slices.Contains(browser, id) == slices.Contains(only, id) {
			t.Errorf("wrong browser ownership for %s", id)
		}
	}
	for _, id := range slices.Concat(browser, semantic) {
		if _, skip := untested[id]; skip || !slices.Contains(rows, id) {
			t.Errorf("no shipped row for %s", id)
		}
	}
	if len(slices.Compact(slices.Sorted(slices.Values(rows)))) != len(rows) {
		t.Errorf("duplicate row in VISUALS.md: %v", rows)
	}
}

func TestRowComponents(t *testing.T) {
	drawn := pages(t)
	if len(drawn) == 0 {
		t.Fatal("no row fixtures")
	}
	definitions := componentDefinitions(t, drawn)
	t.Parallel()
	browsertest.Components(t, "../ts", "linemap/rows", map[string]any{
		"definitions": definitions, "page": string(drawn[0].page), "widths": widths,
		"checks": read(t, filepath.Join(pkgDir, "testdata", "checks", "rows.js")), "ids": rowIDs(t, "semantic"),
	})
}

// Each row of VISUALS.md is drawn as the definition says, on the page of
// every fixture and folder of testdata/, at both widths: one sub-test per
// row id, which reads what the row's check found on each page.
func TestEachRowIsDrawn(t *testing.T) {
	type found struct {
		page, size string
		rows       map[string]string
	}
	var (
		mu  sync.Mutex
		all []found
	)
	dived := map[string]bool{}
	registered := rowIDs(t, "rows")
	query := url.Values{}
	for _, id := range rowIDs(t, "semantic") {
		group := "map-rows"
		if strings.HasPrefix(id, "SP") || strings.HasPrefix(id, "U") || strings.HasPrefix(id, "P") || strings.HasPrefix(id, "K") || strings.HasPrefix(id, "V") {
			group = "detail-rows"
		}
		if browsertest.Replay(group) && !slices.Contains(registered, id) {
			registered = append(registered, id)
			query.Add(group, id)
		}
	}
	drawnPages := pages(t)
	t.Parallel()
	t.Run("pages", func(t *testing.T) {
		for _, p := range drawnPages {
			for _, size := range widths {
				t.Run(p.name+"@"+size, func(t *testing.T) {
					t.Parallel()
					tag := bodyTag.FindString(browse(t, size, checked(t, p.page, "rows.js", query, ""), browsertest.ExactViewport))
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

// The shell, at both widths: the address names the page that opens, and
// the page writes it back with every part that names nothing in the
// definition dropped; a click on the menu is one entry of the history,
// at the top; Back and Forward come back. Nothing is fetched or logged as
// an error, no element of a run's progress is drawn, and on a phone
// nothing is wider than the window and the menu's controls are 40 px
// square at least. Under reduced motion nothing animates. The page each
// other address opens, and the address it writes back, are cases of
// ts/linemap/address.test.ts, as they change only what address.ts reads.
func TestTheShell(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "shape", "a.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	d := pageDocument(t, page)
	key := d.Files[d.Root].State[0].Name
	cases := []struct{ name, hash, page, back string }{
		{"none", "", "map", "#map"},
		{"unknown parts", "#setup&at=nowhere&layers=facts+none+cond&sel=nowhere/x&touch=" + key + "&card=1&view=toml&block=nowhere&file=x", "setup", "#setup&layers=cond+facts&touch=" + key},
	}
	for _, c := range cases {
		for _, size := range widths {
			t.Run(c.name+"@"+size, func(t *testing.T) {
				t.Parallel()
				browse(t, size, checked(t, page, "shell.js", url.Values{"page": {c.page}, "hash": {c.back}}, c.hash))
			})
		}
	}
	for _, size := range widths {
		t.Run("still@"+size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, checked(t, page, "shell.js", url.Values{"page": {"map"}, "hash": {"#map"}}, ""), browsertest.ReducedMotion)
		})
	}
}

// The page's colours follow the theme: in every style, light and dark,
// and every colour-vision correction, its background, a track and a
// string token of the TOML view take their variables' colours, which
// change with the style and the mode (testdata/checks/theme.js).
func TestTheColoursFollowTheTheme(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "card", "card.toml"))
	if page == nil {
		t.Fatal("the fixture does not load")
	}
	for _, size := range widths {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, checked(t, page, "theme.js", nil, ""), browsertest.ReducedMotion)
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
			browse(t, size, checked(t, page, "picker.js", nil, "#map&file=noinput.toml&sel=make&card=1"))
		})
	}
}
