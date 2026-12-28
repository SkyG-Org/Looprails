package install

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestOpenCodePathSelection(t *testing.T) {
	sel, err := ParseSelection("opencode:mcp")
	if err != nil {
		t.Fatal(err)
	}

	for _, global := range []bool{false, true} {
		// 1. Neither exists -> creates opencode.jsonc.
		f1 := newCheckFixture(t)
		o1 := f1.options(global)
		o1.Selection = sel
		f1.install(t, o1)
		base := f1.project
		if global {
			base = filepath.Join(f1.home, ".config/opencode")
		}
		if _, err := os.Stat(filepath.Join(base, "opencode.jsonc")); err != nil {
			t.Errorf("global=%v: opencode.jsonc missing: %v", global, err)
		}
		if _, err := os.Stat(filepath.Join(base, "opencode.json")); !os.IsNotExist(err) {
			t.Errorf("global=%v: opencode.json should not exist", global)
		}

		// 2. Existing opencode.json alone -> updates opencode.json, creates no opencode.jsonc.
		f2 := newCheckFixture(t)
		o2 := f2.options(global)
		o2.Selection = sel
		base2 := f2.project
		if global {
			base2 = filepath.Join(f2.home, ".config/opencode")
		}
		jsonPath := filepath.Join(base2, "opencode.json")
		put(t, jsonPath, `{"model": "gpt-5"}`+"\n")
		r2 := Install(o2)
		if r2.Failed() {
			t.Fatalf("global=%v: install failed: %+v", global, r2.Files)
		}
		if _, err := os.Stat(filepath.Join(base2, "opencode.jsonc")); !os.IsNotExist(err) {
			t.Errorf("global=%v: opencode.jsonc created when opencode.json existed", global)
		}
		if got := read(t, jsonPath); !strings.Contains(got, `"model": "gpt-5"`) || !strings.Contains(got, `"looprail"`) {
			t.Errorf("global=%v: opencode.json not updated:\n%s", global, got)
		}

		// 3. Both opencode.jsonc and opencode.json exist -> prefers opencode.jsonc.
		f3 := newCheckFixture(t)
		o3 := f3.options(global)
		o3.Selection = sel
		base3 := f3.project
		if global {
			base3 = filepath.Join(f3.home, ".config/opencode")
		}
		jsoncPath3 := filepath.Join(base3, "opencode.jsonc")
		jsonPath3 := filepath.Join(base3, "opencode.json")
		put(t, jsoncPath3, `{"model": "from-jsonc"}`+"\n")
		put(t, jsonPath3, `{"model": "from-json"}`+"\n")
		f3.install(t, o3)
		if got := read(t, jsoncPath3); !strings.Contains(got, `"looprail"`) {
			t.Errorf("global=%v: opencode.jsonc not updated:\n%s", global, got)
		}
		if got := read(t, jsonPath3); got != "{\"model\": \"from-json\"}\n" {
			t.Errorf("global=%v: opencode.json was modified when opencode.jsonc existed:\n%s", global, got)
		}
	}
}

func TestOpenCodeXDGConfigHome(t *testing.T) {
	f := checkFixture{project: t.TempDir(), home: t.TempDir(), path: t.TempDir()}
	xdg := t.TempDir()
	opencodeDir := filepath.Join(xdg, "opencode")
	if err := os.MkdirAll(opencodeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	sel, err := ParseSelection("opencode:mcp")
	if err != nil {
		t.Fatal(err)
	}
	o := Options{
		Dir: f.project, Home: f.home, Global: true, Path: f.path,
		Getenv:    func(k string) string { return map[string]string{"XDG_CONFIG_HOME": xdg}[k] },
		Command:   []string{"/opt/bin/looprail"},
		Selection: sel,
	}
	r := Install(o)
	if r.Failed() {
		t.Fatalf("install failed: %+v", r.Files)
	}
	if slices.Contains(r.Skipped, "OpenCode") {
		t.Errorf("skipped %v, expected OpenCode found via XDG_CONFIG_HOME/opencode", r.Skipped)
	}
	cfgPath := filepath.Join(opencodeDir, "opencode.jsonc")
	if got := read(t, cfgPath); !strings.Contains(got, `["/opt/bin/looprail", "mcp", "--global"]`) {
		t.Errorf("xdg opencode.jsonc:\n%s", got)
	}
	if _, err := os.Stat(filepath.Join(f.home, ".config/opencode")); !os.IsNotExist(err) {
		t.Errorf("wrote ~/.config/opencode when XDG_CONFIG_HOME was set")
	}
	if _, err := os.Stat(filepath.Join(f.home, ".agents/skills/looprail/SKILL.md")); err != nil {
		t.Errorf("global skill missing: %v", err)
	}
	wantCurrent(t, "after XDG install", o)
}

func TestOpenCodeNotesAndSkipped(t *testing.T) {
	const (
		liveNote    = "OpenCode reloads config changes live; no restart is required for OpenCode sessions."
		restartNote = "Restart the harness sessions to load the tools and the skill."
	)

	// OpenCode alone: live-reload note only, no restart note.
	f := newCheckFixture(t)
	o := f.options(false)
	o.Selection, _ = ParseSelection("opencode:mcp")
	r := Install(o)
	if !slices.Contains(r.Notes, liveNote) {
		t.Errorf("opencode alone missing live note: %v", r.Notes)
	}
	if slices.Contains(r.Notes, restartNote) {
		t.Errorf("opencode alone unexpectedly emitted restart note: %v", r.Notes)
	}

	// OpenCode + Claude Code: both notes.
	o.Selection, _ = ParseSelection("claude:mcp,opencode:mcp")
	r = Install(o)
	if !slices.Contains(r.Notes, liveNote) || !slices.Contains(r.Notes, restartNote) {
		t.Errorf("claude+opencode notes = %v", r.Notes)
	}

	// Claude Code alone: restart note only, no live-reload note.
	o.Selection, _ = ParseSelection("claude:mcp")
	r = Install(o)
	if slices.Contains(r.Notes, liveNote) || !slices.Contains(r.Notes, restartNote) {
		t.Errorf("claude alone notes = %v", r.Notes)
	}

	// No harness chosen: the restart note stays, as it did before OpenCode.
	o.Selection = Selection{Explicit: true}
	r = Install(o)
	if slices.Contains(r.Notes, liveNote) || !slices.Contains(r.Notes, restartNote) {
		t.Errorf("no harness notes = %v", r.Notes)
	}

	// Absent OpenCode is skipped.
	bare := checkFixture{project: t.TempDir(), home: t.TempDir(), path: t.TempDir()}
	ob := bare.options(false)
	rb := Install(ob)
	if !slices.Contains(rb.Skipped, "OpenCode") {
		t.Errorf("skipped = %v, want OpenCode", rb.Skipped)
	}
	if _, err := os.Stat(filepath.Join(bare.project, "opencode.jsonc")); !os.IsNotExist(err) {
		t.Errorf("absent OpenCode wrote opencode.jsonc")
	}
}
