package cli

import (
	"net/http"
	"slices"
	"testing"
)

// startStates are the start_state of every run a snapshot's step views
// name: of a step, its attempts and their items.
func startStates(snap map[string]any) []string {
	var out []string
	var add func(v map[string]any)
	add = func(v map[string]any) {
		if p, _ := v["start_state"].(string); p != "" && !slices.Contains(out, p) {
			out = append(out, p)
		}
		for _, key := range []string{"attempts", "items"} {
			list, _ := v[key].([]any)
			for _, x := range list {
				if m, ok := x.(map[string]any); ok {
					add(m)
				}
			}
		}
	}
	steps, _ := snap["steps"].([]any)
	for _, s := range steps {
		if m, ok := s.(map[string]any); ok {
			add(m)
		}
	}
	return out
}

// TestStatusWebPageDrawsTheRecordedStateRun serves the recorded state run
// once and loads the page in jsdom with its snapshot and records for
// each scenario:
//
//   - render's checks/live-state-io.ts, also fed what each run of a step saw at its start
//     as content?of=state gives it, checks the State part of In and out:
//     fix of ticket 415 with its three runs, the third seeing one error and
//     mode deep and setting errors to the empty list, no run of a step of
//     415 seeing other than its first change's before, and ticket and its
//     items with the outputs and state of their runs and Open in State.
//   - render's checks/live-state-view.ts checks that the State view lists the run, its
//     three tickets by their labels and the checks under each, opens on the
//     run, shows the 13 changes of ticket 415's errors in their History,
//     oldest first, and offers the three runs of its checks.
//   - status-state-line.js checks that the Line shows the state chips the run
//     gives plan and ticket, the same kinds on the line of single-ticket
//     opened with Go inside, the pips of the item rows, and the trace of
//     errors of single-ticket, which Clear, the same chip and Esc end.
func TestStatusWebPageDrawsTheRecordedStateRun(t *testing.T) {
	t.Parallel()
	r := serveStateRun(t)
	t.Run("pages", func(t *testing.T) {
		snap := snapshotNow(t, r.url)
		page := statusFixture(t, r.url, "expert", snap, recordedStates(t, r.url, snap))
		statusComponents(t, map[string]string{
			"../front/render/testdata/checks/live-state-io.ts":   page,
			"../front/render/testdata/checks/live-state-view.ts": page,
			"testdata/status-state-line.js":                      page,
		})
	})
	r.release()
	if code := r.exit(t); code != 0 {
		t.Errorf("status --web exit %d: %s", code, r.stderr.String())
	}
}

func recordedStates(t *testing.T, url string, snap map[string]any) map[string]any {
	t.Helper()
	states := map[string]any{}
	for _, p := range startStates(snap) {
		code, got := startStateOf(t, url, p)
		if code != http.StatusOK {
			t.Fatalf("content?of=state of %s: %d %v", p, code, got)
		}
		states[p] = got["state"]
	}
	if len(states) < 10 {
		t.Fatalf("the snapshot names %d start states", len(states))
	}
	return states
}
