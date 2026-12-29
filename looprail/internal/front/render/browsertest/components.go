package browsertest

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// MaxLanes is the most component batches a test binary runs at once,
// however many CPUs it has: each is a Node process with a jsdom heap of
// its own, and past it a lane adds start-up and memory but saves little.
const MaxLanes = 8

// Lanes is how many component batches a test binary runs at once and
// splits a suite into: GOMAXPROCS, bounded by -test.parallel and MaxLanes.
func Lanes() int {
	n := min(runtime.GOMAXPROCS(0), MaxLanes)
	if f := flag.Lookup("test.parallel"); f != nil {
		if p, err := strconv.Atoi(f.Value.String()); err == nil && p > 0 {
			n = min(n, p)
		}
	}
	return max(1, n)
}

// Batches parts the items of the sizes given into min(len(sizes), lanes)
// nonempty batches of their indices, each in ascending order. It deals
// the items out largest first, ties by index, each to the batch holding
// the least, then the fewest, then the lowest numbered, so an item's
// batch depends on the sizes and lanes alone. No item answers no batch.
func Batches(sizes []int, lanes int) [][]int {
	if len(sizes) == 0 {
		return nil
	}
	n := min(len(sizes), max(1, lanes))
	order := make([]int, len(sizes))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(sizes[b], sizes[a]) })
	batches := make([][]int, n)
	loads := make([]int, n)
	for _, item := range order {
		to := 0
		for b := 1; b < n; b++ {
			if c := cmp.Or(cmp.Compare(loads[b], loads[to]), cmp.Compare(len(batches[b]), len(batches[to]))); c < 0 {
				to = b
			}
		}
		batches[to] = append(batches[to], item)
		loads[to] += sizes[item]
	}
	for _, b := range batches {
		slices.Sort(b)
	}
	return batches
}

// Split runs run on each batch of items Batches makes for Lanes, in a
// parallel subtest of its own named by the batch's number, each batch's
// items in the order of items. A test that checks what every batch found
// together calls Split in a subtest of its own, which returns once every
// batch has run. It fails when there is no item.
func Split[T any](t *testing.T, items []T, size func(T) int, run func(t *testing.T, batch []T)) {
	t.Helper()
	split(t, items, size, Lanes(), run)
}

func split[T any](t *testing.T, items []T, size func(T) int, lanes int, run func(t *testing.T, batch []T)) {
	t.Helper()
	if len(items) == 0 {
		t.Fatal("no component inputs to split")
	}
	sizes := make([]int, len(items))
	for i, item := range items {
		sizes[i] = size(item)
	}
	for i, indices := range Batches(sizes, lanes) {
		batch := make([]T, len(indices))
		for j, k := range indices {
			batch[j] = items[k]
		}
		t.Run(strconv.Itoa(i), func(t *testing.T) {
			t.Parallel()
			run(t, batch)
		})
	}
}

// lane holds a slot for each Node process a test binary runs, Lanes of
// them, so the component suites of one binary run no more processes at
// once than it has lanes, whatever -test.parallel its tests share.
var lane = sync.OnceValue(func() chan struct{} { return make(chan struct{}, Lanes()) })

// inLane runs f once slots has room for it, or answers ctx's error.
func inLane(ctx context.Context, slots chan struct{}, f func()) error {
	select {
	case slots <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-slots }()
	f()
	return nil
}

// suiteFiles are the component tests of dir, *.component.ts, or an error
// when it has none.
func suiteFiles(dir string) ([]string, error) {
	tests, err := filepath.Glob(filepath.Join(dir, "*.component.ts"))
	if err == nil && len(tests) == 0 {
		err = errors.New("none found")
	}
	if err != nil {
		return nil, fmt.Errorf("component tests in %s: %w", dir, err)
	}
	return tests, nil
}

// nodePath is node's path, or skips the test outside nix develop, and
// fails it in CI.
func nodePath(t *testing.T) string {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil || os.Getenv("LOOPRAIL_PAGE_MODULES") == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("node and LOOPRAIL_PAGE_MODULES required; enter nix develop")
		}
		t.Skip("enter nix develop for node and jsdom")
	}
	return node
}

// Components runs a page's component tests together against fixtures made
// by the same renderers as its browser tests.
func Components(t *testing.T, root, suite string, fixtures any) {
	t.Helper()
	node := nodePath(t)
	// A suite is strict TypeScript that node runs by stripping its types,
	// as it runs dom.ts and load.ts.
	tests, err := suiteFiles(filepath.Join(root, suite))
	if err != nil {
		t.Fatal(err)
	}
	components(t, node, root, tests, fixtures)
}

// ComponentFiles runs the component tests of files together in one Node
// process, as Components runs a suite's: a batch of Split. Its caller
// globs the files, so that the Go test cache sees their directories.
func ComponentFiles(t *testing.T, root string, files []string, fixtures any) {
	t.Helper()
	node := nodePath(t)
	if len(files) == 0 {
		t.Fatal("no component test files")
	}
	for _, f := range files {
		if !strings.HasSuffix(f, ".component.ts") {
			t.Fatalf("%s is no component test", f)
		}
	}
	components(t, node, root, files, fixtures)
}

func components(t *testing.T, node, root string, tests []string, fixtures any) {
	t.Helper()
	// The Go test cache sees the globbed directories but cannot see
	// which files the Node child opens. Track their metadata here.
	for _, path := range append(slices.Clone(tests), filepath.Join(root, "dom.ts"), filepath.Join(root, "load.ts"), filepath.Join(root, "package.json")) {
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
	// to gigabytes on 8 GiB CI runner containers. With no isolation node
	// runs the files one after another in this one process, which keeps
	// the scripts it compiles for every page.
	args := append([]string{"--max-old-space-size=384", "--no-global-search-paths", "--test", "--test-isolation=none"}, tests...)
	var (
		out    []byte
		failed error
	)
	if err := inLane(t.Context(), lane(), func() {
		cmd := exec.CommandContext(t.Context(), node, args...)
		cmd.Env = append(os.Environ(), "LOOPRAIL_FIXTURES="+file)
		out, failed = cmd.CombinedOutput()
	}); err != nil {
		t.Fatal(err)
	}
	if failed != nil {
		t.Fatalf("node --test %s: %v\n%s", strings.Join(tests, " "), failed, out)
	}
}

// Replay lets a migration run its earlier browser assertions alongside
// the component tests, independently of the other migrations.
func Replay(group string) bool {
	return slices.Contains(strings.Split(os.Getenv("LOOPRAIL_BROWSER_REPLAY"), ","), group)
}
