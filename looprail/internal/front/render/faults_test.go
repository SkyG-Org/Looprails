package render

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

// fault is one entry of testdata/faults.json: a change to the decisions of
// a page, which the Node tests named by tests must reject. file is the
// TypeScript file under internal/front/ it changes, and find and replace
// the text it changes, once, which is the same in its compiled script.
// new and old are the Go tests that hold the same decisions, the
// replacements and the journeys they sit beside, which nix/dev/web_faults.py
// runs on the fault too, as they need the page built again and Chromium.
type fault struct {
	ID      string   `json:"id"`
	Group   string   `json:"group"`
	Says    string   `json:"says"`
	File    string   `json:"file"`
	Find    string   `json:"find"`
	Replace string   `json:"replace"`
	Tests   []string `json:"tests"`
	New     []goRun  `json:"new"`
	Old     []goRun  `json:"old"`
}

type goRun struct {
	Package string `json:"package"`
	Run     string `json:"run"`
}

// script is the text a Node test runs of the TypeScript file under
// internal/front/: the compiled script of a page's file, as load.ts finds
// it in its tsconfig's outDir, or the file itself, as a test imports one
// of testdata.
func script(t *testing.T, file string) string {
	t.Helper()
	src := filepath.Join("..", filepath.FromSlash(file))
	path := src
	if rest, ok := strings.CutPrefix(file, "ts/"); ok {
		page := "expert"
		for _, p := range []string{"simple", "linemap", "mcpapp"} {
			if strings.HasPrefix(rest, p+"/") {
				page = p
			}
		}
		c, err := tsbuild.Read(filepath.Join("..", "ts", page))
		if err != nil {
			t.Fatal(err)
		}
		rel, err := filepath.Rel(c.Root(), src)
		if err != nil {
			t.Fatal(err)
		}
		path = filepath.Join(c.Out(), strings.TrimSuffix(rel, ".ts")+".js")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The pure transitions of the Line map, the run's controls and the read of
// a state entry's history, and the fake search the page's checks answer
// with, are held by Node tests with no window. Each fault of
// testdata/faults.json changes one decision of them, as load.ts puts it in
// the script it runs (LOOPRAIL_FAULT), and the tests it names must fail on
// an assertion: not pass, and not fail for another reason, as a fault that
// no longer applies. docs/contributing/web-baseline/state-transitions.md
// says which old tests reject the same faults.
func TestTheNodeTestsRejectTheirFaults(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	b, err := os.ReadFile(filepath.Join("testdata", "faults.json"))
	if err != nil {
		t.Fatal(err)
	}
	var faults []fault
	if err := json.Unmarshal(b, &faults); err != nil {
		t.Fatal(err)
	}
	groups := map[string]int{}
	seen := map[string]bool{}
	for _, f := range faults {
		if seen[f.ID] || f.ID == "" || f.Find == "" || f.Find == f.Replace || len(f.Tests) == 0 || len(f.Old) == 0 {
			t.Fatalf("fault %+v: each needs its own id, a change, its Node tests and the old tests beside them", f)
		}
		seen[f.ID] = true
		groups[f.Group]++
	}
	for _, g := range []string{"map", "controls", "history"} {
		if groups[g] == 0 {
			t.Errorf("no fault of the group %s", g)
		}
	}
	for _, f := range faults {
		t.Run(f.ID, func(t *testing.T) {
			t.Parallel()
			if n := strings.Count(script(t, f.File), f.Find); n != 1 {
				t.Fatalf("%q is in the script of %s %d times, not once", f.Find, f.File, n)
			}
			spec, err := json.Marshal(map[string]string{"file": f.File, "find": f.Find, "replace": f.Replace})
			if err != nil {
				t.Fatal(err)
			}
			args := []string{"--max-old-space-size=384", "--test"}
			for _, p := range f.Tests {
				args = append(args, filepath.Join("..", "ts", filepath.FromSlash(p)))
			}
			cmd := exec.Command(node, args...)
			cmd.Env = append(os.Environ(), "LOOPRAIL_FAULT="+string(spec))
			out, err := cmd.CombinedOutput()
			switch {
			case err == nil:
				t.Errorf("%s passed with the fault: %s", strings.Join(f.Tests, ", "), f.Says)
			case !strings.Contains(string(out), "ERR_ASSERTION"):
				t.Errorf("%s failed on no assertion with the fault: %v\n%s", strings.Join(f.Tests, ", "), err, out)
			}
		})
	}
}
