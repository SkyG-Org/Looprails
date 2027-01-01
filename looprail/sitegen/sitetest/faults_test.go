package sitetest

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

// siteFault is one entry of testdata/faults.json: a change to the site's
// scripts, its templates, the theme-head script every page runs, or a Go
// source a site or CLI test holds, which its tests must reject. file is its
// source under the repository's root, and find and replace the text it
// changes, once, which is the same in its compiled script. tests are the
// Node tests of testdata/node that must fail on the assertions fails
// names; a fault with none is held by Go tests alone. new and old are the
// Go tests beside them, the replacements and the tests they replaced,
// which nix/dev/web_faults.py runs on the fault, with the site built again.
type siteFault struct {
	ID      string                 `json:"id"`
	Group   string                 `json:"group"`
	Says    string                 `json:"says"`
	File    string                 `json:"file"`
	Find    string                 `json:"find"`
	Replace string                 `json:"replace"`
	Tests   []string               `json:"tests"`
	Fails   []browsertest.NodeFail `json:"fails"`
	New     []json.RawMessage      `json:"new"`
	Old     []json.RawMessage      `json:"old"`
}

// compiled is the text a test reads of the fault's file: a script of
// site/ts/ as go generate compiled it, render's theme-head script as every
// page carries it, or the file itself.
func compiled(t *testing.T, file string) string {
	t.Helper()
	if file == "looprail/internal/front/ts/expert/theme/theme-head.ts" {
		return string(render.ThemeHead())
	}
	path := filepath.Join(Root(t), filepath.FromSlash(file))
	if rest, ok := strings.CutPrefix(file, "site/ts/"); ok {
		path = filepath.Join("..", "build", "assets", "gen", "site", "ts", filepath.FromSlash(strings.TrimSuffix(rest, ".ts")+".js"))
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// named is a --test-name-pattern that runs only the tests fails names.
func named(fails []browsertest.NodeFail) string {
	var names []string
	for _, f := range fails {
		names = append(names, regexp.QuoteMeta(f.Test))
	}
	return "^(" + strings.Join(names, "|") + ")$"
}

// The site's pages decide the look they open with, the release they show,
// what the search finds and where each thing of the Spec page is, and the
// Node tests of testdata/node hold those decisions. Each fault of
// testdata/faults.json changes one, as site.ts puts it in the pages it reads
// and scripts.ts in the scripts it runs (LOOPRAIL_FAULT), and the tests it
// names must fail on the assertions it names: not pass, and not fail for
// another reason. A fault of a template or a Go source is held by Go tests
// alone, which web_faults.py runs; here its text must still be in its file
// once. docs/contributing/web-baseline/simple-decisions.md says which old
// tests reject the same faults.
func TestTheSiteTestsRejectTheirFaults(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil || os.Getenv("LOOPRAIL_PAGE_MODULES") == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("node and LOOPRAIL_PAGE_MODULES required; enter nix develop")
		}
		t.Skip("enter nix develop for node and jsdom")
	}
	t.Parallel()
	b, err := os.ReadFile(filepath.Join("testdata", "faults.json"))
	if err != nil {
		t.Fatal(err)
	}
	var faults []siteFault
	if err := json.Unmarshal(b, &faults); err != nil {
		t.Fatal(err)
	}
	groups := map[string]int{}
	seen := map[string]bool{}
	for _, f := range faults {
		if seen[f.ID] || f.ID == "" || f.Find == "" || f.Find == f.Replace || len(f.Tests) != 0 && len(f.Fails) == 0 || len(f.Old) == 0 {
			t.Fatalf("fault %s: each needs its own id, a change, the assertions its Node tests fail on, if any, and the old tests beside it", f.ID)
		}
		seen[f.ID] = true
		groups[f.Group]++
	}
	for _, g := range []string{"theme", "release", "search", "content", "navigation", "cli"} {
		if groups[g] == 0 {
			t.Errorf("no fault of the group %s", g)
		}
	}
	out, fixtures := Build(t, testVersion), nodeFixtures(t)
	for _, f := range faults {
		t.Run(f.ID, func(t *testing.T) {
			t.Parallel()
			if n := strings.Count(compiled(t, f.File), f.Find); n != 1 {
				t.Fatalf("%q is in %s %d times, not once", f.Find, f.File, n)
			}
			if len(f.Tests) == 0 {
				return
			}
			// A page carries each script once: the fault's text is in no
			// page more than once, so site.ts changes the script alone.
			for _, name := range Pages {
				if n := strings.Count(Page(t, out, name), f.Find); n > 1 {
					t.Fatalf("%q is in %s %d times", f.Find, name, n)
				}
			}
			spec, err := json.Marshal(map[string]string{"file": f.File, "find": f.Find, "replace": f.Replace})
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
			defer cancel()
			args := []string{"--no-global-search-paths", "--test", "--test-reporter=spec", "--test-name-pattern=" + named(f.Fails)}
			for _, test := range f.Tests {
				args = append(args, filepath.Join("testdata", "node", filepath.FromSlash(test)))
			}
			cmd := exec.CommandContext(ctx, node, args...)
			cmd.Env = append(os.Environ(), "LOOPRAIL_SITE="+out, "LOOPRAIL_FIXTURES="+fixtures, "LOOPRAIL_FAULT="+string(spec))
			got, exited := cmd.CombinedOutput()
			why := browsertest.Caught(string(got), exited, f.Fails)
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				why = "it timed out"
			}
			if why != "" {
				t.Errorf("%s did not catch %q (%s): %s\n%s", strings.Join(f.Tests, ", "), f.ID, f.Says, why, got)
			}
		})
	}
}
