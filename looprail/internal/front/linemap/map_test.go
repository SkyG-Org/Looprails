package linemap

import (
	"encoding/json"
	"io/fs"
	"path/filepath"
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
// run first in the one load of each page at each width and motion mode
// that TestTheKeyboardWalksTheLine and
// TestTheWalkHoldsStillUnderReducedMotion make: no script error, both
// termini, one stop per step and nothing wider than the window, with no
// stop picked and with one, and after the walk the same in every looprail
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

// The keyboard walks the line of every looprail of looprails at both
// widths, as section 8 of the design says, once the checks of any.js that
// TestEveryLooprailFileDraws names pass in the same load.
func TestTheKeyboardWalksTheLine(t *testing.T) {
	for _, p := range looprails(t) {
		for _, size := range widths {
			t.Run(p.name+"@"+size, func(t *testing.T) {
				t.Parallel()
				browse(t, size, checked(t, p.page, "any.js+keys.js", nil, ""))
			})
		}
	}
}

// The walk of TestTheKeyboardWalksTheLine under reduced motion moves
// nothing on the page, the way back's drift included wherever the file has
// an on_fail. At least one of them has one, so the drift is held still
// somewhere. It is a test of its own so that each of the two runs within
// the web check's timeout.
func TestTheWalkHoldsStillUnderReducedMotion(t *testing.T) {
	all := looprails(t)
	if !slices.ContainsFunc(all, func(p drawn) bool {
		d := pageDocument(t, p.page)
		return slices.ContainsFunc(d.Files[d.Root].Steps, func(s *StepDef) bool { return s.OnFail != nil })
	}) {
		t.Fatal("no looprail has an on_fail, so no way back is held still")
	}
	for _, p := range all {
		for _, size := range widths {
			t.Run(p.name+"@"+size, func(t *testing.T) {
				t.Parallel()
				browse(t, size, checked(t, p.page, "any.js+keys.js", nil, ""), browsertest.ReducedMotion)
			})
		}
	}
}
