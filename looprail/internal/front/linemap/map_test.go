package linemap

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

// repoRoot is the root of the checkout, from the package's folder.
var repoRoot = filepath.Join(pkgDir, "..", "..", "..", "..")

// looprailDirs are the folders of the repository whose looprail files the
// looprails check of nix/dev/looprail-dev/check.nu loads, from the root.
var looprailDirs = []string{".agents/looprails", "docs/examples"}

// The kinds fixture holds one step of each kind of spec.Kinds, so the
// checks of TestEachRowIsDrawn draw a stop of every kind, with its
// picture, its kind word, and a gate bar on the gates alone. A new kind
// fails here until the fixture has a step of it.
func TestEveryKindHasAStepInTheKindsFixture(t *testing.T) {
	page := filePage(t, filepath.Join(pkgDir, "testdata", "kinds", "kinds.toml"))
	if page == nil {
		t.Fatal("testdata/kinds/kinds.toml does not load")
	}
	d := pageDocument(t, page)
	var kinds []string
	for _, s := range d.Files[d.Root].Steps {
		kinds = append(kinds, s.Kind)
	}
	for _, k := range spec.Kinds {
		if !slices.Contains(kinds, k) {
			t.Errorf("testdata/kinds/kinds.toml has no step of kind %s", k)
		}
	}
}

// repoLooprails are the looprail files of looprailDirs, found by glob,
// each by its path from the root.
func repoLooprails(t *testing.T) []string {
	t.Helper()
	var out []string
	for _, dir := range looprailDirs {
		err := filepath.WalkDir(filepath.Join(repoRoot, dir), func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || filepath.Ext(p) != ".toml" {
				return err
			}
			rel, err := filepath.Rel(repoRoot, p)
			out = append(out, filepath.ToSlash(rel))
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(out) == 0 {
		t.Fatal("no looprail found in " + strings.Join(looprailDirs, " or "))
	}
	return out
}

// looprails draws every looprail file of the repository that the
// looprails check loads, and every fixture of testdata/ that loads on its
// own, each by a name for its sub-tests. It names no file: a new looprail
// in either folder or in testdata/ is one more case of each test that
// ranges over it.
func looprails(t *testing.T) []drawn {
	t.Helper()
	var all []drawn
	t.Run("load", func(t *testing.T) {
		t.Chdir(repoRoot)
		for _, path := range repoLooprails(t) {
			f, v := catalog.Load(path, ".")
			if !v.Valid {
				t.Errorf("%s does not load: %s", path, v.ErrorText())
				continue
			}
			page, err := HTML(f)
			if err != nil {
				t.Fatal(err)
			}
			all = append(all, drawn{path, page})
		}
	})
	for _, path := range fixtures(t) {
		if page := filePage(t, path); page != nil {
			all = append(all, drawn{"testdata/" + filepath.Base(filepath.Dir(path)) + "/" + filepath.Base(path), page})
		}
	}
	if len(all) == 0 {
		t.Fatal("no looprail draws")
	}
	return all
}

// Every looprail of looprails renders a page whose definition document
// shows a looprail. This test loads no page, so run alone it does not
// check how a page draws: TestLineComponents does, in jsdom, for each of
// them at each width (ts/linemap/walk.component.ts): no script error, both
// termini, one stop per step in the line's order, with no stop picked and
// with one, and the same in every looprail step dived into, at any depth,
// and the line left back after Back. TestLineModels holds what the maps
// write and every address with no page. TestTheKeyboardWalksTheLine
// measures what jsdom cannot on the few files of walks.
func TestEveryLooprailFileDraws(t *testing.T) {
	for _, p := range looprails(t) {
		d := pageDocument(t, p.page)
		if d.Files[d.Root] == nil {
			t.Errorf("%s: the page shows no looprail", p.name)
		}
	}
}

// Every looprail step of every looprail of looprails, at any depth, runs a
// file of its page's definition document, so the nested chip never draws
// its "file not found" form for a file spec accepted.
func TestEveryLooprailStepRunsAFileOfTheDocument(t *testing.T) {
	seen := 0
	for _, p := range looprails(t) {
		d := pageDocument(t, p.page)
		for key, f := range d.Files {
			for _, s := range f.Steps {
				if s.Kind != "looprail" && s.Runs == nil {
					continue
				}
				seen++
				if s.Runs == nil || d.Files[s.Runs.File] == nil {
					t.Errorf("%s: %s: step %s runs %+v, no file of the document", p.name, key, s.Name, s.Runs)
				}
			}
		}
	}
	if seen == 0 {
		t.Error("no looprail has a looprail step")
	}
}

// The keyboard walk in Chromium, on the files of the table of walks in
// VISUALS.md alone, at both widths: testdata/checks/any.ts and keys.ts,
// for what a browser alone measures, the reading order of the stops on the
// page, real focus and Tab, :focus-visible and that nothing is wider than
// the window. TestLineComponents walks every looprail of looprails the
// same way in jsdom.
func TestTheKeyboardWalksTheLine(t *testing.T) {
	browserWalks(t, false)
}

// The walk under reduced motion, on the files of the table of walks that
// say both: nothing animates, with a stop picked and dived in too.
func TestTheWalkHoldsStillUnderReducedMotion(t *testing.T) {
	browserWalks(t, true)
}

func browserWalks(t *testing.T, reduced bool) {
	t.Helper()
	opts := []browsertest.Option{browsertest.ExactViewport}
	if reduced {
		opts = append(opts, browsertest.ReducedMotion)
	}
	loads := 0
	for _, p := range walkPages(t, reduced) {
		for _, size := range widths {
			loads++
			t.Run(p.name+"@"+size, func(t *testing.T) {
				t.Parallel()
				query := url.Values{"viewport": {size}}
				if reduced {
					query.Set("motion", "reduce")
				}
				browse(t, size, checked(t, p.page, "any.ts+keys.ts", query, ""), opts...)
			})
		}
	}
	if loads == 0 {
		t.Fatal("no keyboard walk selected")
	}
	t.Logf("%d page loads", loads)
}

// maxWalks is how many files the walks load in Chromium, at most.
const maxWalks = 4

// walkPages are the pages of the files of the table of walks, each once;
// with still, only those of the rows that say both.
func walkPages(t *testing.T, still bool) []drawn {
	t.Helper()
	var names []string
	for _, row := range representatives(t) {
		if (!still || row.both) && !slices.Contains(names, row.name) {
			names = append(names, row.name)
		}
	}
	var out []drawn
	for _, p := range looprails(t) {
		if slices.Contains(names, p.name) {
			out = append(out, p)
		}
	}
	if len(out) != len(names) {
		t.Fatalf("of the walks %v, %d draw", names, len(out))
	}
	return out
}

type representative struct {
	feature, name string
	both          bool
}

func representatives(t *testing.T) []representative {
	t.Helper()
	pattern := regexp.MustCompile("(?m)^\\| ([a-z /-]+) \\| `([^`]+[.]toml)` \\| (normal|both) \\|$")
	var rows []representative
	for _, match := range pattern.FindAllStringSubmatch(read(t, filepath.Join(pkgDir, "VISUALS.md")), -1) {
		rows = append(rows, representative{match[1], match[2], match[3] == "both"})
	}
	return rows
}

func walkFeatures(d *Definition) map[string]bool {
	f := d.Files[d.Root]
	features := map[string]bool{}
	users := map[string]int{}
	for _, s := range f.Steps {
		for _, need := range s.Needs {
			users[need]++
		}
		if s.ForEach != nil && s.Runs == nil {
			features["fan"] = true
		}
		if s.OnFail != nil && !s.OnFail.Ahead {
			features["return path"] = true
		}
		if s.Runs != nil && d.Files[s.Runs.File] != nil {
			features["nested"] = true
		}
		if len(s.Name) > 40 {
			features["long/overflowing"] = true
		}
		if len(f.State) > 0 && len(s.StateUpdate) > 0 {
			features["layered state"] = true
		}
	}
	features["split/join"] = slices.ContainsFunc(f.Steps, func(s *StepDef) bool { return users[s.Name] > 1 }) && slices.ContainsFunc(f.Steps, func(s *StepDef) bool { return len(s.Needs) > 1 })
	return features
}

// walkNeeds are the features the walks in Chromium cover between them,
// and stillNeeds those the walks under reduced motion cover.
var (
	walkNeeds  = []string{"split/join", "fan", "return path", "nested", "long/overflowing", "layered state"}
	stillNeeds = []string{"nested", "return path"}
)

// The table of walks in VISUALS.md names at most maxWalks files, each of
// which has the feature of its row, and covers every feature of walkNeeds,
// those of stillNeeds under reduced motion too.
func TestWalkSelection(t *testing.T) {
	features := map[string]map[string]bool{}
	for _, p := range looprails(t) {
		features[p.name] = walkFeatures(pageDocument(t, p.page))
	}
	covered, still := map[string]bool{}, map[string]bool{}
	files := map[string]bool{}
	for _, row := range representatives(t) {
		have, ok := features[row.name]
		if !ok {
			t.Errorf("the walk of %s names %s, which is no input", row.feature, row.name)
			continue
		}
		if !have[row.feature] {
			t.Errorf("%s has no %s", row.name, row.feature)
		}
		files[row.name] = true
		covered[row.feature] = true
		if row.both {
			still[row.feature] = true
		}
	}
	if len(files) > maxWalks {
		t.Errorf("the walks load %d files in Chromium, more than %d", len(files), maxWalks)
	}
	for _, f := range walkNeeds {
		if !covered[f] {
			t.Errorf("no walk covers %s", f)
		}
	}
	for _, f := range stillNeeds {
		if !still[f] {
			t.Errorf("no walk under reduced motion covers %s", f)
		}
	}
}

func TestLineComponents(t *testing.T) {
	all := looprails(t)
	keys := checkScript(t, "keys.ts")
	full := fullLayers(t, all)
	definitions := componentDefinitions(t, all)
	// The cases of one looprail with no step: those of the first four
	// looprails, whichever batches hold them.
	var empty []string
	for _, p := range all[:min(4, len(all))] {
		empty = append(empty, p.name)
	}
	t.Parallel()
	// Each batch is a Node process of its own, which walks its looprails
	// at both widths, the largest first dealt out: browsertest.Split.
	size := func(p drawn) int { return len(definitions[p.name]) }
	browsertest.Split(t, all, size, func(t *testing.T, batch []drawn) {
		mine := []string{}
		for _, p := range batch {
			if slices.Contains(empty, p.name) {
				mine = append(mine, p.name)
			}
		}
		browsertest.Components(t, "../ts", "linemap", map[string]any{
			"definitions": componentDefinitions(t, batch), "page": string(all[0].page),
			"widths": widths, "keys": keys, "full": pick(full, batch), "empty": mine,
		})
	})
}

// pick is the entries of m of the looprails of batch.
func pick[V any](m map[string]V, batch []drawn) map[string]V {
	out := map[string]V{}
	for _, p := range batch {
		out[p.name] = m[p.name]
	}
	return out
}

// fullLayers are, for each looprail of all, the routes of its walk at
// which ts/linemap/walk.component.ts draws all sixteen sets of layers: at
// the first route a file of the same definition comes at, in the order of
// all and then of a walk of each looprail that dives into each looprail
// step in turn, as the walk does. At every other route it draws one set,
// so a file shared by many looprails or routes draws the sixteen once,
// whichever batch walks it. A route is the names of the steps dived into,
// joined by "/", and the root's is "".
func fullLayers(t *testing.T, all []drawn) map[string][]string {
	t.Helper()
	seen := map[string]bool{}
	out := map[string][]string{}
	for _, p := range all {
		var raw struct {
			Files map[string]json.RawMessage `json:"files"`
		}
		if err := json.Unmarshal(definitionJSON(t, p.page), &raw); err != nil {
			t.Fatal(err)
		}
		d := pageDocument(t, p.page)
		routes := []string{}
		ancestors := map[string]bool{}
		var visit func(file string, at []string)
		visit = func(file string, at []string) {
			f, body := d.Files[file], raw.Files[file]
			if f == nil || body == nil || ancestors[file] {
				t.Fatalf("%s: no file %s to walk at %v, or a cycle", p.name, file, at)
			}
			ancestors[file] = true
			var compact bytes.Buffer
			if err := json.Compact(&compact, body); err != nil {
				t.Fatal(err)
			}
			if signature := compact.String(); !seen[signature] {
				seen[signature] = true
				routes = append(routes, strings.Join(at, "/"))
			}
			for _, s := range f.Steps {
				if s.Runs != nil {
					visit(s.Runs.File, append(slices.Clip(at), s.Name))
				}
			}
			delete(ancestors, file)
		}
		visit(d.Root, nil)
		out[p.name] = routes
	}
	return out
}

// The line of every looprail of looprails, with no page and no window
// (ts/linemap/line/line.component.ts): every file of each at every route a
// dive reaches it by, the line's order, the address of every stop under
// each of the sixteen sets of layers, and the stops, badges, zones, chips,
// ledger rows and nested chips the wide and the narrow map write for each
// set, and the strip and spotlight card of every stop. TestLineComponents
// walks the same looprails on their pages in jsdom.
func TestLineModels(t *testing.T) {
	all := looprails(t)
	t.Parallel()
	browsertest.Components(t, "../ts", "linemap/line", map[string]any{"definitions": componentDefinitions(t, all)})
}
