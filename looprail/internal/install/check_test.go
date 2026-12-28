package install

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// checkFixture is a project and a home with every harness found, pi and
// grok on its PATH.
type checkFixture struct {
	project, home, path string
}

func newCheckFixture(t *testing.T) checkFixture {
	t.Helper()
	f := checkFixture{project: t.TempDir(), home: t.TempDir(), path: t.TempDir()}
	for _, name := range []string{"grok", "pi", "opencode"} {
		if err := os.WriteFile(filepath.Join(f.path, name), []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func (f checkFixture) options(global bool, command ...string) Options {
	if len(command) == 0 {
		command = []string{"looprail"}
		if global {
			command = []string{"/opt/bin/looprail"}
		}
	}
	return Options{Dir: f.project, Home: f.home, Global: global, Path: f.path, Getenv: func(string) string { return "" }, Command: command}
}

func (f checkFixture) install(t *testing.T, o Options) {
	t.Helper()
	if r := Install(o); r.Failed() {
		t.Fatalf("install: %+v", r.Files)
	}
}

// outdated is the check's files by path, as "status reason".
func outdated(t *testing.T, o Options) (map[string]string, Report) {
	t.Helper()
	r := Check(o)
	out := map[string]string{}
	for _, f := range r.Files {
		out[f.Path] = strings.TrimSpace(f.Status + " " + f.Reason)
	}
	return out, r
}

func wantCurrent(t *testing.T, what string, o Options) {
	t.Helper()
	files, r := outdated(t, o)
	if !*r.Installed || *r.Outdated || len(files) != 0 {
		t.Errorf("%s: installed %v, outdated %v: %v", what, *r.Installed, *r.Outdated, files)
	}
}

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestCheckAfterInstallIsCurrent(t *testing.T) {
	for _, global := range []bool{false, true} {
		f := newCheckFixture(t)
		o := f.options(global)
		if _, r := outdated(t, o); *r.Installed || *r.Outdated {
			t.Errorf("global %v: nothing installed, but installed %v, outdated %v", global, *r.Installed, *r.Outdated)
		}
		f.install(t, o)
		wantCurrent(t, "after install", o)
		for _, it := range newPlan(o).items {
			data := read(t, it.file.Path)
			if it.marker != nil && readMarker([]byte(data)) == "" {
				t.Errorf("global %v: %s has no marker:\n%s", global, it.file.Path, data)
			}
			if it.marker == nil {
				if _, ok := readManifest(f.home).Files[it.file.Path]; !ok {
					t.Errorf("global %v: the manifest does not list %s", global, it.file.Path)
				}
			}
		}
	}
}

func TestCheckSkillKeepsFrontMatterFirst(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	f.install(t, o)
	skill := read(t, filepath.Join(f.project, ".claude/skills/looprail/SKILL.md"))
	if !strings.HasPrefix(skill, "---\nname: looprail\n") || !strings.Contains(skill, "\n---\n<!-- looprail-install: sha256:") {
		t.Errorf("SKILL.md:\n%s", skill)
	}
	toml := read(t, filepath.Join(f.project, ".codex/config.toml"))
	if !strings.Contains(toml, "[mcp_servers.looprail]\n# looprail-install: sha256:") {
		t.Errorf("config.toml:\n%s", toml)
	}
	f.install(t, f.options(true))
	yml := read(t, filepath.Join(f.home, ".config/goose/config.yaml"))
	if !strings.Contains(yml, "extensions:\n  # looprail-install: sha256:") {
		t.Errorf("config.yaml:\n%s", yml)
	}
}

// TestCheckLegacyInstall is an install an older build made, with no
// markers and no manifest: every file counts as outdated, even one whose
// body is what this build writes.
func TestCheckLegacyInstall(t *testing.T) {
	f := newCheckFixture(t)
	p := func(rel string) string { return filepath.Join(f.project, rel) }
	put(t, p(".mcp.json"), `{"mcpServers": {"looprail": {"command": "looprail", "args": ["mcp"]}}}`)
	put(t, p(".claude/skills/looprail/SKILL.md"), Skill)
	put(t, p(".codex/config.toml"), "[mcp_servers.looprail]\ncommand = \"looprail\"\nargs = [\"mcp\"]\n")
	files, r := outdated(t, f.options(false))
	if !*r.Installed || !*r.Outdated || r.Update != "looprail install" {
		t.Fatalf("installed %v, outdated %v, update %q", *r.Installed, *r.Outdated, r.Update)
	}
	for _, rel := range []string{".mcp.json", ".claude/skills/looprail/SKILL.md", ".codex/config.toml"} {
		if files[p(rel)] != "outdated "+ReasonNoMarker {
			t.Errorf("%s: %q", rel, files[p(rel)])
		}
	}
	if files[p(".pi/mcp.json")] != Missing {
		t.Errorf(".pi/mcp.json: %q", files[p(".pi/mcp.json")])
	}
	f.install(t, f.options(false))
	wantCurrent(t, "after install", f.options(false))
}

// TestCheckCodexInlineEntry is a Codex entry written as an inline table,
// which holds no marker: the manifest holds its checksum, so install makes
// it current and keeps its form.
func TestCheckCodexInlineEntry(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	codex := filepath.Join(f.project, ".codex/config.toml")
	inline := "[mcp_servers]\nlooprail = { command = \"looprail\", args = [\"mcp\"] }\n"
	put(t, codex, inline)
	if files, _ := outdated(t, o); files[codex] != "outdated "+ReasonNoMarker {
		t.Errorf("before install: %q", files[codex])
	}
	f.install(t, o)
	wantCurrent(t, "after install", o)
	if got := read(t, codex); got != inline {
		t.Errorf("install rewrote the inline entry:\n%s", got)
	}
}

func TestCheckFindsEdits(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	f.install(t, o)
	skill := filepath.Join(f.project, ".claude/skills/looprail/SKILL.md")
	stamped := read(t, skill)

	put(t, skill, string(stripMarker([]byte(stamped))))
	if files, _ := outdated(t, o); files[skill] != "outdated "+ReasonNoMarker {
		t.Errorf("removed marker: %q", files[skill])
	}

	put(t, skill, stamped+"my own line\n")
	if files, _ := outdated(t, o); files[skill] != "outdated "+ReasonEdited {
		t.Errorf("edited body: %q", files[skill])
	}

	put(t, skill, string(stamp(skill, []byte("an older skill\n"))))
	if files, _ := outdated(t, o); files[skill] != "outdated "+ReasonOlder {
		t.Errorf("older build: %q", files[skill])
	}

	codex := filepath.Join(f.project, ".codex/config.toml")
	put(t, codex, strings.Replace(read(t, codex), `command = "looprail"`, `command = "/mine/looprail"`, 1))
	if files, _ := outdated(t, o); files[codex] != "outdated "+ReasonEdited {
		t.Errorf("edited TOML entry: %q", files[codex])
	}

	f.install(t, o)
	wantCurrent(t, "after install", o)
	if read(t, skill) != stamped {
		t.Error("install did not bring the skill back")
	}
}

// TestCheckCommandChanges is two binaries sharing a global install, and a
// dev build: each registers its own path, so each finds the other's install
// outdated, by its content alone.
func TestCheckCommandChanges(t *testing.T) {
	f := newCheckFixture(t)
	a, b := f.options(true, "/a/looprail"), f.options(true, "/b/looprail-dev")
	f.install(t, a)
	wantCurrent(t, "a", a)
	files, r := outdated(t, b)
	if !*r.Outdated {
		t.Fatal("b finds a's install current")
	}
	for _, rel := range []string{".claude.json", ".codex/config.toml", ".config/goose/config.yaml", ".config/opencode/opencode.jsonc", ".claude/settings.json"} {
		if got := files[filepath.Join(f.home, rel)]; got != "outdated "+ReasonOlder {
			t.Errorf("%s: %q", rel, got)
		}
	}
	f.install(t, b)
	wantCurrent(t, "b", b)
	settings := read(t, filepath.Join(f.home, ".claude/settings.json"))
	if strings.Count(settings, "hook post-tool-use") != 1 {
		t.Errorf("a binary not named looprail added a second hook:\n%s", settings)
	}
}

// TestCheckProjectCopied is a project installed on one machine and copied
// to another, whose manifest does not list its JSON files.
func TestCheckProjectCopied(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	f.install(t, o)
	if err := os.RemoveAll(StateDir(f.home)); err != nil {
		t.Fatal(err)
	}
	files, r := outdated(t, o)
	if !*r.Installed || !*r.Outdated {
		t.Fatalf("installed %v, outdated %v", *r.Installed, *r.Outdated)
	}
	for path, got := range files {
		if ext := filepath.Ext(path); (ext != ".json" && ext != ".jsonc") || got != "outdated "+ReasonNoMarker {
			t.Errorf("%s: %q", path, got)
		}
	}
	f.install(t, o)
	wantCurrent(t, "after install", o)
}

func TestCheckAndInstallRemoveOnlyMarkedFiles(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	f.install(t, o)
	dir := filepath.Join(f.project, ".pi/extensions/looprail")
	old := filepath.Join(dir, "old.ts")
	put(t, old, string(stamp(old, []byte("export {};\n"))))
	mine := filepath.Join(dir, "mine.ts")
	put(t, mine, "export {};\n")
	files, r := outdated(t, o)
	if !*r.Outdated || files[old] != ToRemove || files[mine] != "" {
		t.Fatalf("outdated %v: %v", *r.Outdated, files)
	}
	r = Install(o)
	removed := false
	for _, file := range r.Files {
		if file.Path == old && file.Status == Removed {
			removed = true
		}
	}
	if !removed {
		t.Errorf("install did not report removing %s: %+v", old, r.Files)
	}
	if _, err := os.Stat(old); err == nil {
		t.Error("install left the file with the marker")
	}
	if _, err := os.Stat(mine); err != nil {
		t.Errorf("install removed a file without the marker: %v", err)
	}
	wantCurrent(t, "after install", o)
}

// TestCheckAndInstallRemoveRetiredPaths checks that a file the manifest
// lists, in a folder this build no longer writes into, is removed when it
// carries the marker, and that a config this build no longer writes is
// left with a note and forgotten.
func TestCheckAndInstallRemoveRetiredPaths(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	f.install(t, o)
	skill := filepath.Join(f.project, ".old/skills/looprail/SKILL.md")
	put(t, skill, string(stamp(skill, []byte("old skill\n"))))
	mine := filepath.Join(f.project, ".old/skills/looprail/notes.md")
	put(t, mine, "my notes\n")
	config := filepath.Join(f.project, ".old/mcp.json")
	put(t, config, `{"mcpServers": {"looprail": {"command": "looprail", "args": ["mcp"]}}}`)
	err := saveManifest(f.home, func(m Manifest) {
		m.Files[skill] = ManifestEntry{Sum: "sha256:x", Kind: KindSkill, Scope: f.project, Harnesses: []string{"Old"}}
		m.Files[mine] = ManifestEntry{Sum: "sha256:x", Kind: KindSkill, Scope: f.project, Harnesses: []string{"Old"}}
		m.Files[config] = ManifestEntry{Sum: "sha256:x", Kind: KindMCP, Scope: f.project, Harnesses: []string{"Old"}}
	})
	if err != nil {
		t.Fatal(err)
	}
	files, r := outdated(t, o)
	if !*r.Outdated || files[skill] != ToRemove || files[mine] != "" || files[config] != "" || len(files) != 1 {
		t.Fatalf("outdated %v: %v", *r.Outdated, files)
	}
	if !slices.ContainsFunc(r.Notes, func(n string) bool { return strings.HasPrefix(n, config+" ") }) {
		t.Errorf("check says nothing of %s: %v", config, r.Notes)
	}
	r = Install(o)
	if !slices.ContainsFunc(r.Notes, func(n string) bool { return strings.HasPrefix(n, config+" ") }) {
		t.Errorf("install says nothing of %s: %v", config, r.Notes)
	}
	if _, err := os.Stat(skill); err == nil {
		t.Error("install left the retired file with the marker")
	}
	for _, kept := range []string{mine, config} {
		if _, err := os.Stat(kept); err != nil {
			t.Errorf("install removed %s: %v", kept, err)
		}
	}
	m := readManifest(f.home)
	for _, gone := range []string{skill, config} {
		if _, ok := m.Files[gone]; ok {
			t.Errorf("the manifest still lists %s", gone)
		}
	}
	wantCurrent(t, "after install", o)
}

// TestCheckStrayMarkedFileIsNotAnInstall checks that a marked file left in
// a looprail folder, with no registration and no manifest entry, does not
// make the scope installed.
func TestCheckStrayMarkedFileIsNotAnInstall(t *testing.T) {
	f := newCheckFixture(t)
	o := f.options(false)
	old := filepath.Join(f.project, ".pi/extensions/looprail/old.ts")
	put(t, old, string(stamp(old, []byte("export {};\n"))))
	files, r := outdated(t, o)
	if *r.Installed || *r.Outdated || files[old] != ToRemove {
		t.Errorf("installed %v, outdated %v: %v", *r.Installed, *r.Outdated, files)
	}
}

// TestInstallFailsWhenTheManifestCannotBeWritten checks that install
// reports the manifest failed, so an auto-update is not taken for done.
func TestInstallFailsWhenTheManifestCannotBeWritten(t *testing.T) {
	f := newCheckFixture(t)
	put(t, StateDir(f.home), "not a folder\n")
	r := Install(f.options(false))
	if !r.Failed() || !slices.ContainsFunc(r.Files, func(file File) bool {
		return file.Kind == KindManifest && file.Status == Failed && file.Path == manifestPath(f.home)
	}) {
		t.Errorf("install did not report the manifest failed: %+v", r.Files)
	}
}

// TestCheckKeepsAHarnessNotFound checks that a harness install no longer
// finds keeps its files: its folder is not checked.
func TestCheckKeepsAHarnessNotFound(t *testing.T) {
	f := newCheckFixture(t)
	f.install(t, f.options(false))
	o := f.options(false)
	o.Path = t.TempDir()
	files, _ := outdated(t, o)
	for path, got := range files {
		if strings.Contains(path, ".pi") {
			t.Errorf("%s: %q", path, got)
		}
	}
}

func TestCheckReadsOnly(t *testing.T) {
	f := newCheckFixture(t)
	p := filepath.Join(f.project, ".mcp.json")
	put(t, p, `{"mcpServers": {"looprail": {"command": "/old", "args": ["mcp"]}}}`)
	Check(f.options(false))
	Check(f.options(true))
	if got := read(t, p); !strings.Contains(got, "/old") {
		t.Errorf("check changed %s", p)
	}
	entries, _ := os.ReadDir(f.project)
	home, _ := os.ReadDir(f.home)
	if len(entries) != 1 || len(home) != 0 {
		t.Errorf("check wrote files: %v %v", entries, home)
	}
}

func TestUserconfigMatchesHarnesses(t *testing.T) {
	if len(userconfig.InstallHarnessSpecs) != len(Harnesses) {
		t.Fatalf("userconfig has %d harnesses, install has %d", len(userconfig.InstallHarnessSpecs), len(Harnesses))
	}
	for i, h := range Harnesses {
		spec := userconfig.InstallHarnessSpecs[i]
		if spec.ID != h.ID {
			t.Errorf("harness %d: userconfig ID %q, install ID %q", i, spec.ID, h.ID)
		}
		var wantModes []string
		for _, m := range h.Modes {
			wantModes = append(wantModes, m.ID)
		}
		if !slices.Equal(spec.Modes, wantModes) {
			t.Errorf("harness %s: userconfig modes %v, install modes %v", h.ID, spec.Modes, wantModes)
		}
		if len(h.Modes) == 0 || !h.Modes[0].Default {
			t.Errorf("harness %s: default mode must be first: %+v", h.ID, h.Modes)
		}
	}
}

func TestSelectionModesAndCleanup(t *testing.T) {
	f := newCheckFixture(t)
	sel, err := ParseSelection("claude:mcp,codex")
	if err != nil {
		t.Fatal(err)
	}
	o := f.options(true)
	o.Selection = sel
	r := Install(o)
	if r.Failed() {
		t.Fatalf("install failed: %+v", r.Files)
	}
	wantSelected := []SelectedHarness{
		{ID: "claude", Name: "Claude Code", Mode: ModeMCP},
		{ID: "codex", Name: "Codex", Mode: ModeMCP},
	}
	if !slices.Equal(r.Selected, wantSelected) {
		t.Errorf("selected = %+v, want %+v", r.Selected, wantSelected)
	}
	if wantDeselected := []string{"Grok", "goose", "pi", "OpenCode"}; !slices.Equal(r.Deselected, wantDeselected) {
		t.Errorf("deselected = %v, want %v", r.Deselected, wantDeselected)
	}
	if _, err := os.Stat(filepath.Join(f.home, ".claude/settings.json")); !os.IsNotExist(err) {
		t.Errorf("claude:mcp wrote .claude/settings.json: %v", err)
	}
	wantCurrent(t, "claude:mcp,codex", o)

	// Narrowing pi:full to pi:mcp reports extension files as to remove on Check
	// and deletes them on Install.
	f2 := newCheckFixture(t)
	piFull, err := ParseSelection("pi:full")
	if err != nil {
		t.Fatal(err)
	}
	oFull := f2.options(true)
	oFull.Selection = piFull
	f2.install(t, oFull)

	piMCP, err := ParseSelection("pi:mcp")
	if err != nil {
		t.Fatal(err)
	}
	oMCP := f2.options(true)
	oMCP.Selection = piMCP
	files, checkRep := outdated(t, oMCP)
	if !*checkRep.Outdated {
		t.Fatalf("pi:full -> pi:mcp Check not outdated: %+v", checkRep)
	}
	indexPath := filepath.Join(f2.home, ".pi/agent/extensions/looprail/index.ts")
	pkgPath := filepath.Join(f2.home, ".pi/agent/extensions/looprail/package.json")
	if files[indexPath] != ToRemove || files[pkgPath] != ToRemove {
		t.Errorf("pi:mcp Check files = %v", files)
	}
	r = Install(oMCP)
	removed := map[string]bool{}
	for _, file := range r.Files {
		if file.Status == Removed {
			removed[file.Path] = true
		}
	}
	if !removed[indexPath] || !removed[pkgPath] {
		t.Errorf("pi:mcp Install did not remove extension files: %+v", r.Files)
	}
	for _, p := range []string{indexPath, pkgPath} {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Errorf("%s still exists after removal", p)
		}
	}
	wantCurrent(t, "after pi:mcp", oMCP)

	// Narrowing claude:full to claude:mcp strips looprail's hook and status line
	// from settings.json while preserving user-owned keys, and emits no false
	// "older looprail install" note.
	f3 := newCheckFixture(t)
	settingsPath := filepath.Join(f3.home, ".claude/settings.json")
	put(t, settingsPath, `{"theme": "dark"}`+"\n")
	cFull, _ := ParseSelection("claude:full")
	oCFull := f3.options(true)
	oCFull.Selection = cFull
	f3.install(t, oCFull)
	cMCP, _ := ParseSelection("claude:mcp")
	oCMCP := f3.options(true)
	oCMCP.Selection = cMCP
	files, checkRep = outdated(t, oCMCP)
	if !*checkRep.Outdated || files[settingsPath] != ToRemove {
		t.Fatalf("claude:full -> claude:mcp Check: outdated=%v files=%v", *checkRep.Outdated, files)
	}
	r = Install(oCMCP)
	if got := read(t, settingsPath); !strings.Contains(got, `"theme"`) || strings.Contains(got, "hook post-tool-use") || strings.Contains(got, "statusline") {
		t.Errorf("claude:mcp settings.json = %s", got)
	}
	for _, n := range r.Notes {
		if strings.Contains(n, "older looprail install") {
			t.Errorf("unexpected older-install note: %s", n)
		}
	}
	wantCurrent(t, "after claude:mcp", oCMCP)

	// Narrowing claude:full to claude:mcp deletes settings.json when it held only
	// looprail's hook and status line.
	f4 := newCheckFixture(t)
	settingsOnly := filepath.Join(f4.home, ".claude/settings.json")
	o4Full := f4.options(true)
	o4Full.Selection = cFull
	f4.install(t, o4Full)
	o4MCP := f4.options(true)
	o4MCP.Selection = cMCP
	r = Install(o4MCP)
	if _, err := os.Stat(settingsOnly); !os.IsNotExist(err) {
		t.Errorf("empty settings.json still exists: %v", err)
	}
	if !slices.ContainsFunc(r.Files, func(file File) bool { return file.Path == settingsOnly && file.Status == Removed }) {
		t.Errorf("settings.json not reported removed: %+v", r.Files)
	}
	wantCurrent(t, "after claude:mcp empty settings", o4MCP)

	// Deselecting a harness emits a selection note (not "older looprail install")
	// for its shared config file, and does not advise installing deselected skipped harnesses.
	f5 := newCheckFixture(t)
	f5.install(t, f5.options(true))
	oCodex := f5.options(true)
	oCodex.Path = t.TempDir() // grok and pi not found
	oCodex.Selection, _ = ParseSelection("codex")
	r = Install(oCodex)
	notesJoined := strings.Join(r.Notes, "\n")
	if strings.Contains(notesJoined, "older looprail install") {
		t.Errorf("deselected configs reported as older install:\n%s", notesJoined)
	}
	if !strings.Contains(notesJoined, "no longer managed by your harness selection") {
		t.Errorf("missing deselected config note:\n%s", notesJoined)
	}
	if strings.Contains(notesJoined, "Grok not found") || strings.Contains(notesJoined, "pi not found") {
		t.Errorf("advised installing deselected skipped harnesses:\n%s", notesJoined)
	}

	// Shared .agents/skills/looprail/SKILL.md is kept when Codex/goose are
	// deselected while pi is selected and temporarily absent from PATH.
	f6 := newCheckFixture(t)
	f6.install(t, f6.options(false))
	skillPath := filepath.Join(f6.project, ".agents/skills/looprail/SKILL.md")
	oClaudePi := f6.options(false)
	oClaudePi.Path = t.TempDir() // pi temporarily not on PATH
	oClaudePi.Selection, _ = ParseSelection("claude,pi")
	files, _ = outdated(t, oClaudePi)
	if files[skillPath] == ToRemove {
		t.Errorf("shared SKILL.md marked to remove while pi is selected and skipped: %v", files)
	}
	Install(oClaudePi)
	if _, err := os.Stat(skillPath); err != nil {
		t.Errorf("shared SKILL.md deleted while pi is selected and skipped: %v", err)
	}

	// Malformed retired .claude/settings.json is reported outdated by Check,
	// fails Install without being forgotten from the manifest, and cleans up
	// once fixed.
	f7 := newCheckFixture(t)
	badSettings := filepath.Join(f7.home, ".claude/settings.json")
	o7Full := f7.options(true)
	o7Full.Selection = cFull
	f7.install(t, o7Full)
	put(t, badSettings, "{broken json")
	o7MCP := f7.options(true)
	o7MCP.Selection = cMCP
	files, checkRep = outdated(t, o7MCP)
	if !*checkRep.Outdated || !strings.HasPrefix(files[badSettings], Outdated+" ") {
		t.Fatalf("malformed retired settings Check: outdated=%v files=%v", *checkRep.Outdated, files)
	}
	r = Install(o7MCP)
	if !r.Failed() {
		t.Fatalf("malformed retired settings Install did not fail: %+v", r.Files)
	}
	if _, ok := readManifest(f7.home).Files[badSettings]; !ok {
		t.Errorf("malformed retired settings was forgotten from manifest")
	}
	// Fix syntax back to valid JSON containing looprail's hook; next Install cleans it.
	put(t, badSettings, `{"theme": "dark", "statusLine": {"type": "command", "command": "/opt/bin/looprail statusline"}}`+"\n")
	r = Install(o7MCP)
	if r.Failed() {
		t.Fatalf("fixed retired settings Install failed: %+v", r.Files)
	}
	if got := read(t, badSettings); !strings.Contains(got, `"theme"`) || strings.Contains(got, "statusline") {
		t.Errorf("fixed retired settings not cleaned: %s", got)
	}
	wantCurrent(t, "after fixing malformed retired settings", o7MCP)

	// Symlinked .claude/settings.json whose only keys were looprail's keeps
	// the symlink intact and writes {} to its target instead of deleting it.
	f8 := newCheckFixture(t)
	dotfile := filepath.Join(t.TempDir(), "claude-settings.json")
	put(t, dotfile, "{}\n")
	linkPath := filepath.Join(f8.home, ".claude/settings.json")
	if err := os.MkdirAll(filepath.Dir(linkPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(dotfile, linkPath); err != nil {
		t.Fatal(err)
	}
	o8Full := f8.options(true)
	o8Full.Selection = cFull
	f8.install(t, o8Full)
	o8MCP := f8.options(true)
	o8MCP.Selection = cMCP
	r = Install(o8MCP)
	if r.Failed() {
		t.Fatalf("symlink settings cleanup failed: %+v", r.Files)
	}
	if fi, err := os.Lstat(linkPath); err != nil || fi.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("symlink was removed or replaced: %v", err)
	}
	if got := read(t, dotfile); got != "{}\n" {
		t.Errorf("symlink target = %q, want {}\n", got)
	}
	wantCurrent(t, "after symlink settings cleanup", o8MCP)

	// Moving CODEX_HOME while codex is still selected does not falsely blame
	// the user's harness selection in leftNotes.
	f9 := newCheckFixture(t)
	oldCodexHome := t.TempDir()
	newCodexHome := t.TempDir()
	codexEnv := oldCodexHome
	o9 := f9.options(true)
	o9.Getenv = func(k string) string {
		if k == "CODEX_HOME" {
			return codexEnv
		}
		return ""
	}
	f9.install(t, o9)
	codexEnv = newCodexHome
	r = Install(o9)
	notes9 := strings.Join(r.Notes, "\n")
	if strings.Contains(notes9, "no longer managed by your harness selection") {
		t.Errorf("still-selected moved CODEX_HOME blamed selection:\n%s", notes9)
	}
	if !strings.Contains(notes9, filepath.Join(oldCodexHome, "config.toml")+" was written by an older looprail install") {
		t.Errorf("still-selected moved CODEX_HOME missing older-install note:\n%s", notes9)
	}
}

func TestSettingsBackedByUserconfig(t *testing.T) {
	home := t.TempDir()
	if s := LoadSettings(home); s.AutoUpdate || s.Harnesses != "all" {
		t.Fatalf("default settings = %+v", s)
	}
	if err := SaveHarnesses(home, "claude:mcp,codex"); err != nil {
		t.Fatal(err)
	}
	if err := SaveSettings(home, Settings{AutoUpdate: true}); err != nil {
		t.Fatal(err)
	}
	s := LoadSettings(home)
	if !s.AutoUpdate || s.Harnesses != "claude:mcp,codex" {
		t.Errorf("settings = %+v, want AutoUpdate=true and Harnesses=claude:mcp,codex", s)
	}
}

func TestCheckOpenCodeEditAndRestore(t *testing.T) {
	f := newCheckFixture(t)
	sel, err := ParseSelection("opencode:mcp")
	if err != nil {
		t.Fatal(err)
	}
	o := f.options(false)
	o.Selection = sel
	cfg := filepath.Join(f.project, "opencode.jsonc")
	put(t, cfg, "{\n  // keep comment\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"type\": \"local\",\n        \"command\": [\"looprail\", \"mcp\"],\n        \"codemode\": false,\n      },\n    },\n  },\n}\n")
	f.install(t, o)
	wantCurrent(t, "after opencode install", o)

	edited := strings.Replace(read(t, cfg), `"looprail", "mcp"`, `"/custom/looprail", "mcp"`, 1)
	put(t, cfg, edited)
	files, r := outdated(t, o)
	if !*r.Outdated || files[cfg] != "outdated "+ReasonEdited {
		t.Fatalf("after edit: outdated=%v files=%v", *r.Outdated, files)
	}

	f.install(t, o)
	wantCurrent(t, "after opencode restore", o)
	got := read(t, cfg)
	for _, want := range []string{"// keep comment", `"codemode": false,`, `"command": ["looprail", "mcp"],`} {
		if !strings.Contains(got, want) {
			t.Errorf("restored opencode.jsonc missing %q:\n%s", want, got)
		}
	}
}
