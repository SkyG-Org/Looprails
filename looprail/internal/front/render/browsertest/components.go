package browsertest

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// Components runs a page's component tests together against fixtures made
// by the same renderers as its browser tests.
func Components(t *testing.T, root, suite string, fixtures any) {
	t.Helper()
	node, err := exec.LookPath("node")
	modules := os.Getenv("LOOPRAIL_PAGE_MODULES")
	if err != nil || modules == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("node and LOOPRAIL_PAGE_MODULES required; enter nix develop")
		}
		t.Skip("enter nix develop for node and jsdom")
	}
	dir := filepath.Join(root, suite)
	// A suite is strict TypeScript that node runs by stripping its types,
	// as it runs dom.ts and load.ts.
	tests, err := filepath.Glob(filepath.Join(dir, "*.component.ts"))
	if err != nil || len(tests) == 0 {
		t.Fatalf("component tests in %s: %v, %v", dir, tests, err)
	}
	// The Go test cache sees the globbed directories but cannot see
	// which files the Node child opens. Track their metadata here.
	for _, path := range append(tests, filepath.Join(root, "dom.ts"), filepath.Join(root, "load.ts"), filepath.Join(root, "package.json")) {
		if _, err := os.Stat(path); err != nil {
			t.Fatal(err)
		}
	}
	data, err := json.Marshal(fixtures)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "fixtures.json")
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	// Bound V8's old space so jsdom component suites GC instead of bloating
	// to gigabytes on 8 GiB CI runner containers, and hand GOMAXPROCS on so
	// Node worker pools match the Go process's CPU quota.
	args := append([]string{"--max-old-space-size=384", "--no-global-search-paths", "--test", "--test-isolation=none"}, tests...)
	cmd := exec.CommandContext(t.Context(), node, args...)
	cmd.Env = append(os.Environ(), "LOOPRAIL_FIXTURES="+file, "LOOPRAIL_NODE_WORKERS="+strconv.Itoa(max(1, runtime.GOMAXPROCS(0))))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("node --test: %v\n%s", err, out)
	}
}

// Replay lets a migration run its earlier browser assertions alongside
// the component tests, independently of the other migrations.
func Replay(group string) bool {
	return slices.Contains(strings.Split(os.Getenv("LOOPRAIL_BROWSER_REPLAY"), ","), group)
}
