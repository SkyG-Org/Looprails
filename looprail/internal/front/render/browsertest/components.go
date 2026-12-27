package browsertest

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Components runs a page's component tests together against fixtures made
// by the same renderers as its browser tests.
func Components(t *testing.T, dir string, fixtures any) {
	t.Helper()
	node, err := exec.LookPath("node")
	modules := os.Getenv("LOOPRAIL_PAGE_MODULES")
	if err != nil || modules == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("node and LOOPRAIL_PAGE_MODULES required; enter nix develop")
		}
		t.Skip("enter nix develop for node and jsdom")
	}
	tests, err := filepath.Glob(filepath.Join(dir, "*.component.js"))
	if err != nil || len(tests) == 0 {
		t.Fatalf("component tests in %s: %v, %v", dir, tests, err)
	}
	data, err := json.Marshal(fixtures)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "fixtures.json")
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), node, append([]string{"--test", "--test-isolation=none"}, tests...)...)
	cmd.Env = append(os.Environ(), "NODE_PATH="+modules, "LOOPRAIL_FIXTURES="+file)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("node --test: %v\n%s", err, out)
	}
}
