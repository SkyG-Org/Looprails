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

// fieldUses lists the fields the keys of a file pass through as keyPlaces
// lists them, each once, in the order they first come.
func TestWalkKeyFollowsKeyPlaces(t *testing.T) {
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
		var want []placeUse
		seen := map[string]bool{}
		for _, k := range md.Keys() {
			for _, u := range keyPlaces(k) {
				if !seen[u.field] {
					seen[u.field] = true
					want = append(want, u)
				}
			}
		}
		if len(want) == 0 {
			t.Fatalf("%s: keyPlaces found no field", name)
		}
		if got := fieldUses(md.Keys()); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: fieldUses gave\n%v\nkeyPlaces gives\n%v", name, got, want)
		}
	}
}
