// Package memo keeps what is slow to make and asked for again, by a key,
// safe for concurrent use: a Cache holds at most its bound of values, and
// forgets them all when a new one would go over it, so a long-lived
// process, such as mcp, never grows it without end. A cache that a process
// keeps for its whole life, by key, goes through it. It imports nothing of
// looprail.
package memo

import "sync"

// Cache is a bounded map from K to V. Its zero value is not usable: make
// one with New. Gets share a read lock, so callers that find their value
// kept do not wait on each other, only on a Put.
type Cache[K comparable, V any] struct {
	mu    sync.RWMutex
	by    map[K]V
	bound int
}

// New makes a Cache that keeps at most bound values.
func New[K comparable, V any](bound int) *Cache[K, V] {
	return &Cache[K, V]{by: map[K]V{}, bound: bound}
}

// Get is the value kept for k, if there is one.
func (c *Cache[K, V]) Get(k K) (V, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	v, ok := c.by[k]
	return v, ok
}

// Put keeps v for k, first forgetting every value when the cache is full.
func (c *Cache[K, V]) Put(k K, v V) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.by[k]; !ok && len(c.by) >= c.bound {
		clear(c.by)
	}
	c.by[k] = v
}
