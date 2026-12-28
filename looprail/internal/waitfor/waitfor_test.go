package waitfor

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestUntilBacksOffToTwentyMilliseconds(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		want := []time.Duration{0, 1, 2, 5, 10, 20, 20, 20}
		last := time.Now()
		polls := 0
		ok := Until(func() bool {
			now := time.Now()
			if delay := now.Sub(last); delay != want[polls]*time.Millisecond {
				t.Fatalf("poll %d after %s, want %dms", polls, delay, want[polls])
			}
			last = now
			polls++
			return polls == len(want)
		})
		if !ok || polls != len(want) {
			t.Errorf("Until returned %v after %d polls, want true after %d", ok, polls, len(want))
		}
	})
}
