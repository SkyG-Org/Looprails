package memo

import (
	"sync"
	"testing"
)

// A full cache forgets what it kept when a new key comes, and not when a
// kept key is put again.
func TestAFullCacheStartsOver(t *testing.T) {
	c := New[string, int](2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Put("b", 3)
	if v, ok := c.Get("a"); !ok || v != 1 {
		t.Fatalf("a = %d, %t after putting a kept key; want 1, true", v, ok)
	}
	c.Put("c", 4)
	if _, ok := c.Get("a"); ok {
		t.Error("a is still kept after a third key filled a cache of two")
	}
	if v, ok := c.Get("c"); !ok || v != 4 {
		t.Errorf("c = %d, %t; want 4, true", v, ok)
	}
}

// Goroutines that get and put at once see only the value put for their
// key, and the cache never holds more than its bound. CI runs it under
// -race, which fails it on an unguarded read or write.
func TestACacheIsSafeForConcurrentUse(t *testing.T) {
	const bound = 8
	c := New[int, int](bound)
	var wg sync.WaitGroup
	for g := range 8 {
		wg.Go(func() {
			for i := range 200 {
				k := (g + i) % (2 * bound)
				if v, ok := c.Get(k); ok && v != k*k {
					t.Errorf("Get(%d) = %d; want %d", k, v, k*k)
				}
				c.Put(k, k*k)
			}
		})
	}
	wg.Wait()
	if n := len(c.by); n > bound {
		t.Errorf("the cache holds %d values; want at most %d", n, bound)
	}
}
