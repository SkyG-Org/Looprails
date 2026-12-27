package linemap

import (
	"encoding/json"
	"fmt"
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
// shows a looprail. This test loads no page in a browser, so run alone it
// does not check how a page draws. Those checks, testdata/checks/any.js,
// run first in the one load of each page at each width
// that TestTheKeyboardWalksTheLine and
// TestTheWalkHoldsStillUnderReducedMotion make: no script error, both
// termini, one stop per step and nothing wider than the window, with no
// stop picked and with one, and after any walk the same in every looprail
// step dived into, at any depth, and the line left back after Back.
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

// A looprail with no step, which no file can be since spec refuses one,
// still draws both termini, joined by one track, with no script error. The
// page is the first looprail of looprails with its steps and outputs taken
// out.
func TestALooprailWithNoStepDraws(t *testing.T) {
	page := looprails(t)[0].page
	d := pageDocument(t, page)
	f := d.Files[d.Root]
	f.Steps = []*StepDef{}
	f.Outputs = nil
	doc, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	block := dataBlock.FindSubmatchIndex(page)
	empty := slices.Concat(page[:block[2]], doc, page[block[3]:])
	for _, size := range widths {
		t.Run(size, func(t *testing.T) {
			t.Parallel()
			browse(t, size, checked(t, empty, "any.js", nil, ""))
		})
	}
}

func TestTheKeyboardWalksTheLine(t *testing.T) {
	browserWalks(t, false)
}

func TestTheWalkHoldsStillUnderReducedMotion(t *testing.T) {
	browserWalks(t, true)
}

func browserWalks(t *testing.T, reduced bool) {
	t.Helper()
	all := looprails(t)
	plan := walkPlan(all, representatives(t), widths)
	opts := []browsertest.Option{browsertest.ExactViewport}
	if reduced {
		opts = append(opts, browsertest.ReducedMotion)
	}
	loads, walks := 0, 0
	for _, p := range all {
		for _, size := range widths {
			full, ok := plan[walkCase{p.name, size, reduced}]
			if browsertest.Replay("walks") {
				full, ok = true, true
			}
			if !ok {
				continue
			}
			loads++
			scripts := "any.js"
			if full {
				scripts += "+keys.js"
				walks++
			}
			t.Run(p.name+"@"+size, func(t *testing.T) {
				t.Parallel()
				query := url.Values{"viewport": {size}}
				if reduced {
					query.Set("motion", "reduce")
				}
				browse(t, size, checked(t, p.page, scripts, query, ""), opts...)
			})
		}
	}
	if walks == 0 {
		t.Fatal("no keyboard walk selected")
	}
	t.Logf("%d page loads including %d full walks", loads, walks)
}

type walkCase struct {
	name, size string
	reduced    bool
}

func walkPlan(all []drawn, rows []representative, sizes []string) map[walkCase]bool {
	plan := map[walkCase]bool{}
	for _, p := range all {
		for _, size := range sizes {
			plan[walkCase{p.name, size, false}] = false
		}
	}
	for _, row := range rows {
		for _, size := range sizes {
			plan[walkCase{row.name, size, false}] = true
			if row.both {
				plan[walkCase{row.name, size, true}] = true
			}
		}
	}
	return plan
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

func walkFeatures(name string, d *Definition) map[string]bool {
	f := d.Files[d.Root]
	features := map[string]bool{
		"linear":           len(f.Steps) == 1 && f.Steps[0].Runs == nil,
		"complex workflow": strings.HasPrefix(name, ".agents/looprails/") && len(f.Steps) >= 8 && len(d.Files) > 1,
	}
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

func TestWalkSelection(t *testing.T) {
	all := looprails(t)
	rows := representatives(t)
	plan := walkPlan(all, rows, widths)
	inventory := map[string]map[string]bool{}
	for _, p := range all {
		if inventory[p.name] != nil {
			t.Fatalf("duplicate input %s", p.name)
		}
		inventory[p.name] = walkFeatures(p.name, pageDocument(t, p.page))
	}
	validate := func(rows []representative, plan map[walkCase]bool) error {
		for _, size := range []string{"390,844", "1440,1000"} {
			for name := range inventory {
				if _, ok := plan[walkCase{name, size, false}]; !ok {
					return fmt.Errorf("no smoke load for %s at %s", name, size)
				}
			}
			covered := map[string]bool{}
			for _, row := range rows {
				feature, name := row.feature, row.name
				if !inventory[name][feature] || !plan[walkCase{name, size, false}] {
					return fmt.Errorf("missing %s walk for %s at %s", feature, name, size)
				}
				covered[feature] = true
				if row.both {
					if !plan[walkCase{name, size, true}] {
						return fmt.Errorf("no reduced motion walk for %s at %s", name, size)
					}
					covered["still "+feature] = true
				}
			}
			for _, feature := range []string{"linear", "split/join", "fan", "return path", "nested", "long/overflowing", "layered state", "complex workflow", "still nested", "still return path"} {
				if !covered[feature] {
					return fmt.Errorf("no walk covers %s at %s", feature, size)
				}
			}
		}
		return nil
	}
	if err := validate(rows, plan); err != nil {
		t.Fatal(err)
	}
	// A single file may own several features. Removing the only row
	// for one of them must fail even if the file is still selected.
	for _, row := range rows {
		without := slices.DeleteFunc(slices.Clone(rows), func(r representative) bool { return r.feature == row.feature })
		if validate(without, walkPlan(all, without, widths)) == nil {
			t.Errorf("accepted missing feature %s", row.feature)
		}
	}
	for _, size := range widths {
		if validate(rows, walkPlan(all, rows, []string{size})) == nil {
			t.Errorf("accepted only viewport %s", size)
		}
	}
	for c, walk := range plan {
		delete(plan, c)
		if validate(rows, plan) == nil {
			t.Errorf("accepted missing load %+v", c)
		}
		if walk && !c.reduced {
			plan[c] = false
			if validate(rows, plan) == nil {
				t.Errorf("accepted missing keyboard walk %+v", c)
			}
		}
		plan[c] = walk
	}
	t.Logf("%d inputs, %d original loads, %d selected loads", len(inventory), len(inventory)*2*len(widths), len(plan))
}

func TestLineComponents(t *testing.T) {
	all := looprails(t)
	keys := read(t, filepath.Join(pkgDir, "testdata", "checks", "keys.js"))
	// Keep the number of Node processes bounded even as the inventory
	// grows. Each takes a batch of inputs and both viewport sizes.
	t.Parallel()
	for i := range 4 {
		var batch []drawn
		for j := i; j < len(all); j += 4 {
			batch = append(batch, all[j])
		}
		if len(batch) == 0 {
			break
		}
		t.Run(fmt.Sprint(i), func(t *testing.T) {
			t.Parallel()
			browsertest.Components(t, "../ts", "linemap", map[string]any{
				"definitions": componentDefinitions(t, batch), "page": string(batch[0].page),
				"widths": widths, "keys": keys,
			})
		})
	}
}
