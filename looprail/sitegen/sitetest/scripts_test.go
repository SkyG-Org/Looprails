package sitetest

import (
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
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

var (
	siteMarkupCall = regexp.MustCompile(`\blooprail\.markup\.(put|add)\(`)
	siteMarkupUse  = regexp.MustCompile(`\blooprail\.markup\b`)
	siteReadmeRow  = regexp.MustCompile("(?m)^\\| `(site/ts/[^`]+)` \\| (\\d+) \\|")
)

// Every script of site/ts/ that hands a string it built to the page through
// looprail.markup is a row of render's lint/README.md, with the number of
// its calls, as render's own scripts are, and calls it by name, so that the
// count sees each call: a new call fails until someone has read it and
// said there why its HTML is safe.
func TestEverySiteMarkupCallIsARowOfTheLintReadme(t *testing.T) {
	t.Parallel()
	got := map[string]int{}
	root := Root(t)
	err := filepath.WalkDir(filepath.Join(root, "site", "ts"), func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".ts") {
			return err
		}
		src, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		uses, calls := len(siteMarkupUse.FindAllIndex(src, -1)), len(siteMarkupCall.FindAllIndex(src, -1))
		if uses != calls {
			t.Errorf("%s names looprail.markup %d times but calls put or add %d: call them by name, so each call is counted", name, uses, calls)
		}
		if calls > 0 {
			got[name] = calls
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	readme, err := os.ReadFile(filepath.Join(root, "looprail", "internal", "front", "lint", "README.md"))
	if err != nil {
		t.Fatal(err)
	}
	rows := map[string]int{}
	for _, m := range siteReadmeRow.FindAllStringSubmatch(string(readme), -1) {
		n, err := strconv.Atoi(m[2])
		if err != nil {
			t.Fatal(err)
		}
		rows[m[1]] = n
	}
	if !maps.Equal(rows, got) {
		t.Errorf("lint/README.md's rows of site/ts/ are %v, and the scripts call looprail.markup %v times: read each call, and say in lint/README.md why its HTML is safe", rows, got)
	}
}
