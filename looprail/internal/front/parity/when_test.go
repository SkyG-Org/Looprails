package parity

import (
	"slices"
	"testing"
)

// The recorded runs of LRP-0052's batch, a looprail step with when, show
// it in the TUI and over MCP as the condition decided: skipped, with the
// step of its child skipped too, as it never runs, when it was not
// approved, and passed, with that step passed, when it was. The page
// shows the same, as TestTheSameRunShowsTheSameFacts holds it to the TUI.
func TestAConditionalLooprailStepShowsAsItsConditionDecided(t *testing.T) {
	els := []element{
		{Web: "line", Pane: "steps", Facts: []string{"steps"}},
		{Web: "outline", Pane: "steps", Facts: []string{"children"}},
	}
	for fixture, want := range map[string]map[string][]string{
		"when-skipped": {"steps": {"batch skipped", "status passed", "show skipped"}, "children": {"batch record skipped"}},
		"when-passed":  {"steps": {"batch passed", "status passed", "show passed"}, "children": {"batch record passed"}},
	} {
		t.Run(fixture, func(t *testing.T) {
			lines := eventLines(t, fixture)
			cs := cuts(t, lines)
			dir := runFolder(t, fixture, lines, cs[len(cs)-1])
			screen := screenFacts(t, dir, els)["steps"]
			mcp := mcpFacts(readMCP(t, mcpSession(t, dir, false)), els)
			for _, e := range els {
				f := e.Facts[0]
				if got := screen[f]; !slices.Equal(got, want[f]) {
					t.Errorf("the TUI's %s are %q, want %q", f, got, want[f])
				}
				if got := mcp[e.Web][f]; !slices.Equal(got, want[f]) {
					t.Errorf("MCP's %s are %q, want %q", f, got, want[f])
				}
			}
		})
	}
}
