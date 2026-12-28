package linemap

import (
	"io/fs"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/BurntSushi/toml"
)

// ownSources are the page's sources, by their extension: its Go, its
// TypeScript, its styles and its template.
var ownSources = []string{".go", ".ts", ".css", ".tmpl"}

// sources are the non-test files of the page's Go package and of its
// TypeScript folder, testdata/ and the compiled scripts left out.
func sources(t *testing.T) []string {
	t.Helper()
	var out []string
	for _, root := range []string{pkgDir, filepath.Join(pkgDir, "..", "ts", "linemap")} {
		err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() && (d.Name() == "testdata" || d.Name() == "gen") {
				return filepath.SkipDir
			}
			base := d.Name()
			if d.IsDir() || strings.HasSuffix(base, "_test.go") || strings.HasSuffix(base, ".test.ts") || strings.HasSuffix(base, ".component.ts") || base == "ts_gen.go" || !slices.Contains(ownSources, filepath.Ext(base)) {
				return nil
			}
			out = append(out, p)
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(out) == 0 {
		t.Fatal("no source found")
	}
	return out
}

// The page's sources name no looprail of this repository, by its file's
// name or by its [metadata] name: what the page shows comes from the
// definition document alone. Step names are not looked for: they are
// ordinary words; that no step's name is built in is held by the row
// tests, which take every text they expect from the document.
func TestNoRepositoryNames(t *testing.T) {
	files, err := filepath.Glob(filepath.Join(pkgDir, "..", "..", "..", "..", ".agents", "looprails", "*.toml"))
	if err != nil {
		t.Fatal(err)
	}
	if len(files) == 0 {
		t.Fatal("no looprail found in .agents/looprails/")
	}
	var names []string
	for _, path := range files {
		names = append(names, strings.TrimSuffix(filepath.Base(path), ".toml"))
		var head struct {
			Metadata struct{ Name string } `toml:"metadata"`
		}
		if _, err := toml.DecodeFile(path, &head); err != nil {
			t.Fatal(err)
		}
		if head.Metadata.Name != "" {
			names = append(names, head.Metadata.Name)
		}
	}
	texts := map[string]string{}
	for _, path := range sources(t) {
		texts[path] = read(t, path)
	}
	for _, name := range names {
		word := regexp.MustCompile(`(^|[^\w-])` + regexp.QuoteMeta(name) + `($|[^\w-])`)
		for path, text := range texts {
			if word.MatchString(text) {
				rel, _ := filepath.Rel(pkgDir, path)
				t.Errorf("%s names the looprail %q", rel, name)
			}
		}
	}
}
