package linemap

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

// load loads a fixture from inside its folder, so the paths its looprail
// steps name are relative to it, as they are to where looprail starts.
func load(t *testing.T, path string) *spec.File {
	t.Helper()
	if !filepath.IsAbs(path) {
		path = filepath.Join(pkgDir, path)
	}
	dir, file := filepath.Split(path)
	t.Chdir(dir)
	f, v := catalog.Load(file, ".")
	if !v.Valid {
		t.Fatalf("%s does not load: %s", path, v.ErrorText())
	}
	return f
}

// document is the definition document of a fixture, as the page gets it,
// and decoded.
func document(t *testing.T, path string) ([]byte, *Definition) {
	t.Helper()
	b, err := Document(load(t, path))
	if err != nil {
		t.Fatal(err)
	}
	var d Definition
	if err := json.Unmarshal(b, &d); err != nil {
		t.Fatalf("the document is no JSON: %v", err)
	}
	return b, &d
}

// pkgDir is the package's folder, which the fixtures' paths are relative
// to wherever a test has moved to.
var pkgDir, _ = os.Getwd()

// fixtures are the looprail files of the folders of testdata/, all but
// testdata/checks/, which holds the browser checks and their tsconfig.json.
func fixtures(t *testing.T) []string {
	t.Helper()
	var out []string
	for _, pattern := range []string{"testdata/*/*.toml", "testdata/*/*.json"} {
		found, err := filepath.Glob(filepath.Join(pkgDir, pattern))
		if err != nil {
			t.Fatal(err)
		}
		for _, p := range found {
			if filepath.Dir(p) != checksDir {
				out = append(out, p)
			}
		}
	}
	if len(out) == 0 {
		t.Fatal("no fixture found")
	}
	return out
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
