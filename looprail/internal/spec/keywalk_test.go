package spec

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/BurntSushi/toml"
)

// keyWalkFile sets fields at every depth: under maps, as agents and env,
// in a list of tables, and keys that are no field, which end a walk.
const keyWalkFile = `
spec = "1.2"
name = "walk"
unknown = 1

[env]
FOO = "bar"

[agents.writer]
harness = "claude"

[[agents.writer.llm]]
model = "a"

[[step]]
name = "one"
kind = "shell"
run = "true"
nope.deeper = 2

[step.env]
X = "y"
`

// keyPlacesOf gives keyPlaces' answer for every key of a file, when it
// walks the key first and when it finds the key kept.
func TestKeyPlacesOfKeepsKeyPlaces(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "front", "render", "testdata", "looprails", "*.toml"))
	if err != nil {
		t.Fatal(err)
	}
	sources := map[string]string{"keyWalkFile": keyWalkFile}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		sources[f] = string(b)
	}
	for name, src := range sources {
		var v map[string]any
		md, err := toml.Decode(src, &v)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		found := false
		for _, k := range md.Keys() {
			want := keyPlaces(k)
			found = found || len(want) > 0
			for range 2 {
				if got := keyPlacesOf(k); !reflect.DeepEqual(got, want) {
					t.Errorf("%s: keyPlacesOf(%v) gave %v, keyPlaces gives %v", name, k, got, want)
				}
			}
		}
		if !found {
			t.Fatalf("%s: keyPlaces found no field", name)
		}
	}
}
