package sitetest

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func lookTool(t *testing.T, name string) string {
	t.Helper()
	p, err := exec.LookPath(name)
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal(name + " not found; nix develop provides it")
		}
		t.Skip(name + " not found; run the test in nix develop")
	}
	return p
}

// The site's TypeScript, site/ts/, and the tests', testdata/browser/ and
// testdata/node/, type-check in strict mode: the pages' with render's
// shared modules, the browser checks' with the shared testkit, and the
// node tests' with Node's declarations and the pages' emitted ones.
func TestSiteScriptsTypeCheck(t *testing.T) {
	tsc := lookTool(t, "tsc")
	for _, c := range []struct {
		name string
		args []string
	}{
		{"site/ts", []string{"-p", filepath.Join(Root(t), "site", "ts"), "--noEmit"}},
		{"testdata/browser", []string{"-p", filepath.Join("testdata", "browser")}},
		{"testdata/node", []string{"-p", filepath.Join("testdata", "node")}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			args := c.args
			if c.name == "testdata/node" {
				types := os.Getenv("LOOPRAIL_NODE_TYPES")
				if types == "" {
					if os.Getenv("CI") != "" {
						t.Fatal("LOOPRAIL_NODE_TYPES not set; nix develop provides it")
					}
					t.Skip("LOOPRAIL_NODE_TYPES not set; run the test in nix develop")
				}
				args = append(args, "--typeRoots", types)
			}
			if out, err := exec.Command(tsc, args...).CombinedOutput(); err != nil {
				t.Errorf("tsc %v: %v\n%s", args, err, out)
			}
		})
	}
}

// The site's TypeScript and the tests' pass biome's lint, with the rules
// and the HTML sink plugin of render's front/biome.json: site/ts/biome.json
// and testdata/biome.json.
func TestSiteScriptsLint(t *testing.T) {
	biome := lookTool(t, "biome")
	for _, dir := range []string{filepath.Join(Root(t), "site", "ts"), "testdata"} {
		t.Run(filepath.Base(dir), func(t *testing.T) {
			t.Parallel()
			cmd := exec.Command(biome, "lint", "--colors=off", "--max-diagnostics=none", "--error-on-warnings", ".")
			cmd.Dir = dir
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Errorf("biome lint in %s: %v\n%s", dir, err, out)
			}
		})
	}
}
