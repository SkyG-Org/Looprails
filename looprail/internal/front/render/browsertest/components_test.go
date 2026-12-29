package browsertest

import (
	"context"
	"errors"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Batches deals every item to one nonempty batch, the largest first, so
// that an item's batch depends on the sizes and lanes alone.
func TestBatches(t *testing.T) {
	for _, c := range []struct {
		name  string
		sizes []int
		lanes int
		want  [][]int
	}{
		{"empty", nil, 2, nil},
		{"empty at one lane", []int{}, 1, nil},
		{"one item", []int{5}, 32, [][]int{{0}}},
		{"fewer items than lanes", []int{1, 3, 2}, 32, [][]int{{1}, {2}, {0}}},
		{"one lane", []int{4, 1, 9, 2}, 1, [][]int{{0, 1, 2, 3}}},
		{"no lane is one lane", []int{4, 1}, 0, [][]int{{0, 1}}},
		{"two lanes, uneven", []int{9, 1, 1, 1, 8, 2}, 2, [][]int{{0, 1, 2}, {3, 4, 5}}},
		{"one large item", []int{1, 100, 1, 1, 1}, 2, [][]int{{1}, {0, 2, 3, 4}}},
		{"duplicate sizes", []int{3, 3, 3, 3, 3}, 2, [][]int{{0, 2, 4}, {1, 3}}},
		{"empty items spread", []int{0, 0, 0, 0}, 3, [][]int{{0, 3}, {1}, {2}}},
		{"thirty-two lanes", []int{7, 7, 1, 2, 3, 4, 5, 6}, 32, [][]int{{0}, {1}, {7}, {6}, {5}, {4}, {3}, {2}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			got := Batches(c.sizes, c.lanes)
			if !reflect.DeepEqual(got, c.want) {
				t.Fatalf("Batches(%v, %d) = %v, want %v", c.sizes, c.lanes, got, c.want)
			}
			if again := Batches(slices.Clone(c.sizes), c.lanes); !reflect.DeepEqual(again, got) {
				t.Fatalf("the second call made %v, the first %v", again, got)
			}
			var all []int
			for _, b := range got {
				if len(b) == 0 {
					t.Errorf("an empty batch in %v", got)
				}
				if !slices.IsSorted(b) {
					t.Errorf("batch %v is out of order", b)
				}
				all = append(all, b...)
			}
			slices.Sort(all)
			for i, item := range all {
				if item != i {
					t.Fatalf("the batches %v hold %v, not every item once", got, all)
				}
			}
			if len(got) != min(len(c.sizes), max(1, c.lanes)) {
				t.Errorf("%d batches for %d items at %d lanes", len(got), len(c.sizes), c.lanes)
			}
		})
	}
}

// split runs each batch in a parallel subtest of its own, no more batches
// than its lanes, each batch's items in their order. That no more Node
// processes run at once than lanes is lane's, which
// TestComponentsRunAtMostLanesAtOnce checks.
func TestSplit(t *testing.T) {
	items := []string{"bb", "a", "dddd", "ccc", "e"}
	for _, c := range []struct {
		lanes int
		want  [][]string
	}{
		{1, [][]string{{"bb", "a", "dddd", "ccc", "e"}}},
		{2, [][]string{{"a", "dddd", "e"}, {"bb", "ccc"}}},
		{32, [][]string{{"dddd"}, {"ccc"}, {"bb"}, {"a"}, {"e"}}},
	} {
		var (
			mu  sync.Mutex
			got = map[string][]string{}
		)
		lanes := strconv.Itoa(c.lanes)
		t.Run(lanes, func(t *testing.T) {
			split(t, items, func(s string) int { return len(s) }, c.lanes, func(t *testing.T, batch []string) {
				mu.Lock()
				defer mu.Unlock()
				got[t.Name()] = batch
			})
		})
		var batches [][]string
		for i := range len(got) {
			batches = append(batches, got[t.Name()+"/"+lanes+"/"+strconv.Itoa(i)])
		}
		if !reflect.DeepEqual(batches, c.want) {
			t.Errorf("at %d lanes the batches are %v, want %v", c.lanes, batches, c.want)
		}
		if len(got) > c.lanes {
			t.Errorf("at %d lanes split ran %d batches", c.lanes, len(got))
		}
	}
}

// inLane runs no more at once than its slots, and answers the context's
// error when it ends before a slot is free.
func TestInLane(t *testing.T) {
	slots := make(chan struct{}, 2)
	var (
		wg           sync.WaitGroup
		active, peak atomic.Int32
		full         = make(chan struct{})
		once         sync.Once
	)
	for range 6 {
		wg.Go(func() {
			err := inLane(t.Context(), slots, func() {
				n := active.Add(1)
				defer active.Add(-1)
				for p := peak.Load(); n > p && !peak.CompareAndSwap(p, n); p = peak.Load() {
				}
				if n == 2 {
					once.Do(func() { close(full) })
				}
				<-full
			})
			if err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if p := peak.Load(); p != 2 {
		t.Errorf("%d ran at once in two slots", p)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	slots <- struct{}{}
	slots <- struct{}{}
	ran := false
	if err := inLane(ctx, slots, func() { ran = true }); !errors.Is(err, context.Canceled) || ran {
		t.Errorf("with no slot free and the context done, inLane ran %v and answered %v", ran, err)
	}
}

// Components waits for a slot of lane, which has Lanes of them, before it
// starts Node: however many of its tests -test.parallel lets run at once,
// as many Node processes run at once as lanes, and no more, each in a slot
// of lane. Each stand-in Node run holds its slot until lanes of them run
// together.
func TestComponentsRunAtMostLanesAtOnce(t *testing.T) {
	n := Lanes()
	if got := cap(lane()); got != n {
		t.Fatalf("lane has %d slots, Lanes() is %d", got, n)
	}
	root := t.TempDir()
	for _, name := range []string{"dom.ts", "load.ts", "package.json", filepath.Join("suite", "a.component.ts")} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(root, name)), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var (
		active, peak, runs atomic.Int32
		outside            atomic.Bool
		together           = make(chan struct{})
		once               sync.Once
	)
	old := runNode
	t.Cleanup(func() { runNode = old })
	runNode = func(cmd *exec.Cmd) ([]byte, error) {
		runs.Add(1)
		a := active.Add(1)
		defer active.Add(-1)
		for p := peak.Load(); a > p && !peak.CompareAndSwap(p, a); p = peak.Load() {
		}
		// Each run holds a slot of lane from before it starts until after
		// it ends.
		if len(lane()) < int(a) {
			outside.Store(true)
		}
		if int(a) == n {
			once.Do(func() { close(together) })
		}
		select {
		case <-together:
			return nil, nil
		case <-time.After(time.Minute):
			return nil, errors.New("fewer Node processes than lanes ran at once")
		}
	}
	suites := 2*n + 1
	t.Run("suites", func(t *testing.T) {
		for i := range suites {
			t.Run(strconv.Itoa(i), func(t *testing.T) {
				t.Parallel()
				Components(t, root, "suite", nil)
			})
		}
	})
	if outside.Load() {
		t.Error("Node ran without a slot of lane")
	}
	if got := int(runs.Load()); got != suites {
		t.Errorf("%d of %d suites ran Node", got, suites)
	}
	if got := int(peak.Load()); got != n {
		t.Errorf("%d Node processes ran at once, in %d lanes", got, n)
	}
}

// Lanes follows GOMAXPROCS and -test.parallel, up to MaxLanes.
func TestLanes(t *testing.T) {
	if n := Lanes(); n < 1 || n > MaxLanes {
		t.Fatalf("Lanes() = %d", n)
	}
	parallel, err := strconv.Atoi(flag.Lookup("test.parallel").Value.String())
	if err != nil {
		t.Fatal(err)
	}
	for _, procs := range []int{1, 2, 32} {
		old := runtime.GOMAXPROCS(procs)
		got := Lanes()
		runtime.GOMAXPROCS(old)
		if want := min(procs, MaxLanes, parallel); got != want {
			t.Errorf("at GOMAXPROCS %d Lanes() = %d, want %d", procs, got, want)
		}
	}
}

// A suite with no component test is an error, not a pass.
func TestSuiteFiles(t *testing.T) {
	dir := t.TempDir()
	if tests, err := suiteFiles(dir); err == nil {
		t.Fatalf("an empty suite has the tests %v", tests)
	}
	if tests, err := suiteFiles(filepath.Join(dir, "missing")); err == nil {
		t.Fatalf("a missing suite has the tests %v", tests)
	}
	for _, name := range []string{"b.component.ts", "a.component.ts", "a.test.ts"} {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	tests, err := suiteFiles(dir)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{filepath.Join(dir, "a.component.ts"), filepath.Join(dir, "b.component.ts")}; !reflect.DeepEqual(tests, want) {
		t.Errorf("suiteFiles = %v, want %v", tests, want)
	}
}
