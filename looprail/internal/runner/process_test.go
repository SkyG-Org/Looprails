package runner

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/mcpauth"
)

// Spawn hands the runner the auth folder beside the runs folder it starts
// the run in, wherever the runner works, and keeps one it is given.
func TestSpawnAuthBesideItsRuns(t *testing.T) {
	t.Parallel()
	// The stand-in runner keeps the options it reads in its run folder.
	keep := []string{"sh", "-c", `IFS= read -r line; printf '%s' "$line" > "$2/options.json"`, "sh"}
	for name, tt := range map[string]struct{ given, want string }{
		"default": {want: ""},
		"given":   {given: "/elsewhere/auth", want: "/elsewhere/auth"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			runs := filepath.Join(t.TempDir(), "runs")
			p, err := Spawn{Command: keep, Runs: runs, Dir: t.TempDir()}.Start(Options{Path: "x.toml", Auth: tt.given})
			if err != nil {
				t.Fatal(err)
			}
			<-p.done
			b, err := os.ReadFile(filepath.Join(p.Dir, "options.json"))
			if err != nil {
				t.Fatal(err)
			}
			var got Options
			if err := json.Unmarshal(b, &got); err != nil {
				t.Fatalf("%v: %s", err, b)
			}
			want := tt.want
			if want == "" {
				want = mcpauth.Dir(runs)
			}
			if got.Auth != want {
				t.Errorf("auth %s, want %s", got.Auth, want)
			}
		})
	}
}
