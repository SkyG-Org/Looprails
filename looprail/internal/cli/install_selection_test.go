package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	tea "github.com/charmbracelet/bubbletea"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/install"
	"github.com/SkyG-Org/Looprail/looprail/internal/install/opencode"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// Acceptance criteria 1 & 2: --harnesses claude:mcp,codex --json writes only
// those harnesses/modes, populates selected and deselected, persists to
// ~/.looprail/config.toml, and an immediate --check --json exits 0 with
// outdated: false even when pi is on PATH.
func TestInstallHarnessesFlagAndCheck(t *testing.T) {
	f := newInstallFixture(t)
	r := f.install(t, "--global", "--harnesses", "claude:mcp,codex")
	wantSelected := []install.SelectedHarness{
		{ID: "claude", Name: "Claude Code", Mode: install.ModeMCP},
		{ID: "codex", Name: "Codex", Mode: install.ModeMCP},
	}
	if !slices.Equal(r.Selected, wantSelected) {
		t.Errorf("selected = %+v, want %+v", r.Selected, wantSelected)
	}
	if wantDeselected := []string{"Grok", "goose", "pi", "OpenCode"}; !slices.Equal(r.Deselected, wantDeselected) {
		t.Errorf("deselected = %v, want %v", r.Deselected, wantDeselected)
	}
	h := func(rel string) string { return filepath.Join(f.home, rel) }
	gotFiles := statuses(r)
	wantFiles := map[string]string{
		h(".claude.json"):                     "created mcp Claude Code",
		h(".codex/config.toml"):               "created mcp Codex",
		h(".claude/skills/looprail/SKILL.md"): "created skill Claude Code",
		h(".agents/skills/looprail/SKILL.md"): "created skill Codex",
	}
	if len(gotFiles) != len(wantFiles) {
		t.Errorf("files = %v, want %v", gotFiles, wantFiles)
	}
	for path, want := range wantFiles {
		if gotFiles[path] != want {
			t.Errorf("%s = %q, want %q", path, gotFiles[path], want)
		}
	}
	for _, absent := range []string{".claude/settings.json", ".grok/config.toml", ".config/goose/config.yaml", ".pi/agent/mcp.json", ".config/opencode/opencode.jsonc"} {
		if _, err := os.Stat(h(absent)); !os.IsNotExist(err) {
			t.Errorf("%s should not have been created: %v", absent, err)
		}
	}
	cfgText := string(readBytes(t, userconfig.Path(f.home)))
	if !strings.Contains(cfgText, "[install]") || !strings.Contains(cfgText, `harnesses = "claude:mcp,codex"`) {
		t.Errorf("config.toml:\n%s", cfgText)
	}

	// Criterion 2: immediate --check --json exits 0 with outdated: false.
	var out, errOut bytes.Buffer
	code := runInstall([]string{"--global", "--check", "--json"}, nil, &out, &errOut, selfCommand(t), selfCommand(t))
	if code != 0 {
		t.Fatalf("--check exit %d: %s %s", code, out.String(), errOut.String())
	}
	var checkRep install.Report
	if err := json.Unmarshal(out.Bytes(), &checkRep); err != nil {
		t.Fatalf("unmarshal --check: %v\n%s", err, out.String())
	}
	if checkRep.Installed == nil || !*checkRep.Installed || checkRep.Outdated == nil || *checkRep.Outdated {
		t.Errorf("--check: installed=%v outdated=%v files=%+v", checkRep.Installed, checkRep.Outdated, checkRep.Files)
	}
	if !slices.Equal(checkRep.Selected, wantSelected) {
		t.Errorf("--check selected = %+v", checkRep.Selected)
	}
}

// Acceptance criterion 3: switching pi:full to pi:mcp removes managed
// extension files and reports them with status: "removed".
func TestInstallPiFullToMCPRemovesExtension(t *testing.T) {
	f := newInstallFixture(t)
	f.install(t, "--global", "--harnesses", "pi:full")
	extDir := filepath.Join(f.home, ".pi/agent/extensions/looprail")
	indexPath := filepath.Join(extDir, "index.ts")
	pkgPath := filepath.Join(extDir, "package.json")
	for _, p := range []string{indexPath, pkgPath} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("pi:full did not write %s: %v", p, err)
		}
	}
	r := f.install(t, "--global", "--harnesses", "pi:mcp")
	got := statuses(r)
	if got[indexPath] != "removed extension pi" || got[pkgPath] != "removed extension pi" {
		t.Errorf("pi:mcp files = %v", got)
	}
	for _, p := range []string{indexPath, pkgPath} {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Errorf("%s still exists after pi:mcp", p)
		}
	}
}

// Acceptance criterion 4: --auto-update on writes auto_update = true under
// [install] in ~/.looprail/config.toml and subsequent auto-update updates
// only the saved harnesses and modes.
func TestInstallAutoUpdateRespectsSavedHarnesses(t *testing.T) {
	f := newNoticeFixture(t)
	global, project, err := installCommands()
	if err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if code := runInstall([]string{"--global", "--harnesses", "claude:mcp,codex"}, nil, &out, &errOut, global, project); code != 0 {
		t.Fatalf("install --harnesses exit %d: %s %s", code, out.String(), errOut.String())
	}
	out.Reset()
	errOut.Reset()
	if code := runInstall([]string{"--auto-update", "on", "--project", f.project}, nil, &out, &errOut, global, project); code != 0 {
		t.Fatalf("--auto-update on exit %d: %s %s", code, out.String(), errOut.String())
	}
	cfgText := string(readBytes(t, userconfig.Path(f.home)))
	if !strings.Contains(cfgText, "[install]") || !strings.Contains(cfgText, "auto_update = true") || !strings.Contains(cfgText, `harnesses = "claude:mcp,codex"`) {
		t.Errorf("config.toml:\n%s", cfgText)
	}

	// Make the global claude.json outdated and trigger CLI auto-update.
	claudePath := filepath.Join(f.home, ".claude.json")
	writeFile(t, claudePath, `{"mcpServers": {"looprail": {"command": "/old/looprail", "args": ["mcp", "--global"]}}}`)
	f.forgetNotices(t)
	if _, got := f.run(t, "version"); !strings.Contains(got, "Updated the global looprail install") {
		t.Errorf("auto-update notice: %q", got)
	}
	if e := jsonEntry(t, claudePath); e.Command != global[0] {
		t.Errorf("claude.json not updated: %+v", e)
	}
	for _, absent := range []string{".claude/settings.json", ".pi/agent/mcp.json", ".config/goose/config.yaml", ".grok/config.toml"} {
		if _, err := os.Stat(filepath.Join(f.home, absent)); !os.IsNotExist(err) {
			t.Errorf("auto-update wrote unselected file %s", absent)
		}
	}

	// Also verify mcpInstallNotice uses the persisted install.harnesses.
	writeFile(t, claudePath, `{"mcpServers": {"looprail": {"command": "/old/looprail", "args": ["mcp", "--global"]}}}`)
	f.forgetNotices(t)
	env := environ{vars: os.Environ(), wd: f.project}
	if got := mcpInstallNotice(context.Background(), env, f.project); !strings.Contains(got, "Updated the global looprail install") {
		t.Errorf("mcp auto-update: %q", got)
	}
	for _, absent := range []string{".claude/settings.json", ".pi/agent/mcp.json"} {
		if _, err := os.Stat(filepath.Join(f.home, absent)); !os.IsNotExist(err) {
			t.Errorf("mcp auto-update wrote unselected file %s", absent)
		}
	}
}

// Acceptance criterion 5: legacy ~/.looprail/install/config.json is
// automatically migrated to ~/.looprail/config.toml and renamed to
// config.json.migrated.
func TestInstallMigratesLegacyConfigJSON(t *testing.T) {
	f := newBareInstallFixture(t)
	legacy := filepath.Join(install.StateDir(f.home), "config.json")
	writeFile(t, legacy, `{"auto_update": true}`+"\n")
	code, out, errOut := runConfig(t, f.home, nil, "config", "get", "install.auto_update")
	if code != 0 || out != "true\n" {
		t.Fatalf("config get install.auto_update: exit %d, out=%q, err=%q", code, out, errOut)
	}
	if _, err := os.Stat(legacy); !os.IsNotExist(err) {
		t.Error("legacy install/config.json was not renamed")
	}
	if _, err := os.Stat(legacy + userconfig.MovedSuffix); err != nil {
		t.Errorf("legacy install/config.json.migrated missing: %v", err)
	}
	cfgText := string(readBytes(t, userconfig.Path(f.home)))
	if !strings.Contains(cfgText, "[install]") || !strings.Contains(cfgText, "auto_update = true") {
		t.Errorf("config.toml:\n%s", cfgText)
	}
}

// Acceptance criterion 7: invalid --harnesses values or incompatible flags
// exit 2 with an error listing valid harness IDs and modes, and write nothing.
func TestInstallInvalidHarnessesExits2AndWritesNothing(t *testing.T) {
	for _, tc := range []struct {
		name string
		args []string
		want []string
	}{
		{"unknown harness", []string{"--global", "--harnesses", "unknown"}, []string{"unknown", "claude", "codex", "grok", "goose", "pi", "opencode", "full", "mcp"}},
		{"invalid mode", []string{"--global", "--harnesses", "codex:invalid"}, []string{"invalid", "codex", "mcp", "claude", "pi"}},
		{"empty harnesses", []string{"--global", "--harnesses", ""}, []string{"empty", "claude", "codex"}},
		{"with check", []string{"--global", "--harnesses", "codex", "--check"}, []string{"--check"}},
		{"with auto-update", []string{"--harnesses", "codex", "--auto-update", "on"}, []string{"--auto-update"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newInstallFixture(t)
			var out, errOut bytes.Buffer
			code := runInstall(append(tc.args, "--project", f.project), nil, &out, &errOut, selfCommand(t), selfCommand(t))
			if code != 2 {
				t.Fatalf("exit %d, want 2; out=%q err=%q", code, out.String(), errOut.String())
			}
			for _, w := range tc.want {
				if !strings.Contains(errOut.String(), w) {
					t.Errorf("stderr %q does not contain %q", errOut.String(), w)
				}
			}
			if got := tree(t, f.home); len(got) != 0 {
				t.Errorf("wrote files in home: %v", got)
			}
			if got := tree(t, f.project); len(got) != 0 {
				t.Errorf("wrote files in project: %v", got)
			}
		})
	}
}

// Acceptance criterion 8: config list --json and config get install.harnesses
// report the saved value and its source (default or file).
func TestConfigReportsInstallHarnessesAndSource(t *testing.T) {
	t.Parallel()
	home := t.TempDir()
	code, out, errOut := runConfig(t, home, nil, "config", "get", "install.harnesses")
	if code != 0 || out != "all\n" {
		t.Fatalf("default get: exit %d, out=%q, err=%q", code, out, errOut)
	}
	code, out, errOut = runConfig(t, home, nil, "config", "list", "--json")
	if code != 0 {
		t.Fatalf("default list --json: exit %d, err=%q", code, errOut)
	}
	var rep configReport
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatal(err)
	}
	idx := slices.IndexFunc(rep.Settings, func(s configSetting) bool { return s.Key == "install.harnesses" })
	if idx < 0 || rep.Settings[idx].Text != "all" || rep.Settings[idx].Source.Kind != userconfig.SourceDefault {
		t.Fatalf("default install.harnesses setting = %+v", rep.Settings)
	}

	if code, _, errOut := runConfig(t, home, nil, "config", "set", "install.harnesses", "claude:mcp,codex"); code != 0 {
		t.Fatalf("config set: exit %d, err=%q", code, errOut)
	}
	code, out, errOut = runConfig(t, home, nil, "config", "get", "install.harnesses")
	if code != 0 || out != "claude:mcp,codex\n" {
		t.Fatalf("saved get: exit %d, out=%q, err=%q", code, out, errOut)
	}
	code, out, errOut = runConfig(t, home, nil, "config", "list", "--json")
	if code != 0 {
		t.Fatalf("saved list --json: exit %d, err=%q", code, errOut)
	}
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatal(err)
	}
	idx = slices.IndexFunc(rep.Settings, func(s configSetting) bool { return s.Key == "install.harnesses" })
	if idx < 0 || rep.Settings[idx].Value != "claude:mcp,codex" || rep.Settings[idx].Source.Kind != userconfig.SourceFile {
		t.Errorf("saved install.harnesses setting = %+v", rep.Settings[idx])
	}
}

func pressInstallKeys(p installPicker, ks ...string) installPicker {
	for _, k := range ks {
		var msg tea.KeyMsg
		switch k {
		case "up":
			msg = tea.KeyMsg{Type: tea.KeyUp}
		case "down":
			msg = tea.KeyMsg{Type: tea.KeyDown}
		case "left":
			msg = tea.KeyMsg{Type: tea.KeyLeft}
		case "right":
			msg = tea.KeyMsg{Type: tea.KeyRight}
		case "space":
			msg = tea.KeyMsg{Type: tea.KeySpace}
		case "enter":
			msg = tea.KeyMsg{Type: tea.KeyEnter}
		case "esc":
			msg = tea.KeyMsg{Type: tea.KeyEsc}
		default:
			msg = tea.KeyMsg{Type: tea.KeyRunes, Runes: []rune(k)}
		}
		m, _ := p.Update(msg)
		p = m.(installPicker)
	}
	return p
}

func TestInstallPickerModel(t *testing.T) {
	f := newBareInstallFixture(t)
	opts := install.Options{Dir: f.project, Home: f.home, Global: true, Path: os.Getenv("PATH"), Getenv: os.Getenv}
	p := newInstallPicker(opts, install.Selection{}, ui.Decision{})
	view := p.View()
	for _, want := range []string{
		"Select harnesses to install",
		"[x] Claude Code",
		"mode: full (MCP, skill, hook, status line)",
		"<full | mcp>",
		"[x] Codex",
		"mode: mcp (MCP, skill)",
		"-   Grok",
		"-   pi",
		"-   OpenCode",
		"not found",
	} {
		if !strings.Contains(view, want) {
			t.Errorf("initial picker view lacks %q:\n%s", want, view)
		}
	}
	// Cycle Claude Code mode to mcp, uncheck goose, confirm.
	p = pressInstallKeys(p, "right", "down", "down", "space", "enter")
	if !p.confirmed || p.spec() != "claude:mcp,codex" {
		t.Errorf("confirmed=%v spec=%q, want claude:mcp,codex", p.confirmed, p.spec())
	}

	// Pre-populate from saved selection.
	saved, _ := install.ParseSelection("claude:mcp,codex")
	p2 := newInstallPicker(opts, saved, ui.Decision{})
	v2 := p2.View()
	if !strings.Contains(v2, "mode: mcp (MCP, skill)") || !strings.Contains(v2, "[ ] goose") {
		t.Errorf("pre-populated view:\n%s", v2)
	}

	// Unchecking all refuses enter with a note, then Esc cancels.
	p2 = pressInstallKeys(p2, "space", "down", "space", "enter")
	if p2.confirmed || !strings.Contains(p2.note, "Select at least one harness") {
		t.Errorf("empty selection: confirmed=%v note=%q", p2.confirmed, p2.note)
	}
	p2 = pressInstallKeys(p2, "esc")
	if !p2.cancelled || p2.confirmed {
		t.Errorf("esc: cancelled=%v confirmed=%v", p2.cancelled, p2.confirmed)
	}

	// Saved explicit selection including an undetected harness (pi:mcp) is preserved.
	savedWithPi, _ := install.ParseSelection("claude:mcp,pi:mcp")
	p3 := newInstallPicker(opts, savedWithPi, ui.Decision{})
	p3 = pressInstallKeys(p3, "enter")
	if !p3.confirmed || p3.spec() != "claude:mcp,pi:mcp" {
		t.Errorf("undetected saved harness dropped: spec=%q, want claude:mcp,pi:mcp", p3.spec())
	}

	// Saved explicit selection excluding undetected harnesses does not collapse to "all".
	savedExcl, _ := install.ParseSelection("claude:full,codex,goose")
	p4 := newInstallPicker(opts, savedExcl, ui.Decision{})
	p4 = pressInstallKeys(p4, "enter")
	if !p4.confirmed || p4.spec() != "claude:full,codex,goose" {
		t.Errorf("excluded undetected harnesses collapsed: spec=%q, want claude:full,codex,goose", p4.spec())
	}
}

func TestInstallSetAutoUpdateShowsUserconfigFix(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root can write to an open folder")
	}
	f := newBareInstallFixture(t)
	dir := filepath.Join(f.home, ".looprail")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o777); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o700) })
	var out, errOut bytes.Buffer
	code := runInstall([]string{"--auto-update", "on", "--project", f.project}, nil, &out, &errOut, selfCommand(t), selfCommand(t))
	if code != 2 || !strings.Contains(errOut.String(), "fix it with:") {
		t.Errorf("open .looprail dir: exit %d, stderr=%q", code, errOut.String())
	}
}

func TestWantsHarnessPickerOnManagedConfig(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name    string
		opts    installOptions
		managed bool
		want    bool
	}{
		{"interactive unmanaged", installOptions{}, false, true},
		{"interactive managed", installOptions{}, true, false},
		{"with --yes", installOptions{yes: true}, false, false},
		{"with --json", installOptions{asJSON: true}, false, false},
		{"with --harnesses", installOptions{harnessesSet: true, harnesses: "codex"}, false, false},
	} {
		if got := wantsHarnessPicker(&tc.opts, tc.managed); got != tc.want {
			t.Errorf("%s: wantsHarnessPicker = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestInstallOpenCodeFlagCheckAndTextOutput(t *testing.T) {
	t.Setenv("COLUMNS", "1000")
	f := newInstallFixture(t)
	r := f.install(t, "--harnesses", "opencode:mcp")
	if want := []install.SelectedHarness{{ID: "opencode", Name: "OpenCode", Mode: install.ModeMCP}}; !slices.Equal(r.Selected, want) {
		t.Errorf("selected = %+v, want %+v", r.Selected, want)
	}
	cfg := filepath.Join(f.project, "opencode.jsonc")
	skill := filepath.Join(f.project, ".agents/skills/looprail/SKILL.md")
	gotFiles := statuses(r)
	if gotFiles[cfg] != "created mcp OpenCode" || gotFiles[skill] != "created skill OpenCode" || len(gotFiles) != 2 {
		t.Errorf("files = %v", gotFiles)
	}
	if reg := openCodeEntry(t, cfg); reg.Command != selfCommand(t)[0] {
		t.Errorf("opencode.jsonc entry = %+v", reg)
	}

	var out, errOut bytes.Buffer
	code := runInstall([]string{"--project", f.project, "--check", "--json"}, nil, &out, &errOut, selfCommand(t), selfCommand(t))
	if code != 0 {
		t.Fatalf("--check exit %d: %s %s", code, out.String(), errOut.String())
	}
	var checkRep install.Report
	if err := json.Unmarshal(out.Bytes(), &checkRep); err != nil {
		t.Fatal(err)
	}
	if checkRep.Outdated == nil || *checkRep.Outdated {
		t.Errorf("immediate --check outdated = %v, files = %+v", checkRep.Outdated, checkRep.Files)
	}

	edited := strings.Replace(string(readBytes(t, cfg)), `"mcp"]`, `"mcp", "--extra"]`, 1)
	writeFile(t, cfg, edited)
	out.Reset()
	errOut.Reset()
	code = runInstall([]string{"--project", f.project, "--check", "--json"}, nil, &out, &errOut, selfCommand(t), selfCommand(t))
	if code != 1 {
		t.Fatalf("after edit --check exit %d, want 1: %s", code, out.String())
	}
	if err := json.Unmarshal(out.Bytes(), &checkRep); err != nil {
		t.Fatal(err)
	}
	if len(checkRep.Files) != 1 || checkRep.Files[0].Status != install.Outdated || checkRep.Files[0].Reason != install.ReasonEdited {
		t.Errorf("after edit --check files = %+v", checkRep.Files)
	}

	// Non-JSON text output for opencode:mcp emits the live-reload note and no restart note.
	f2 := newInstallFixture(t)
	out.Reset()
	errOut.Reset()
	code = runInstall([]string{"--project", f2.project, "--harnesses", "opencode:mcp"}, nil, &out, &errOut, selfCommand(t), selfCommand(t))
	if code != 0 {
		t.Fatalf("text install exit %d: %s %s", code, out.String(), errOut.String())
	}
	text := out.String()
	for _, want := range []string{
		"opencode.jsonc",
		"created, the MCP registration for OpenCode",
		".agents/skills/looprail/SKILL.md",
		"created, the skill for OpenCode",
		"OpenCode reloads config changes live; no restart is required for OpenCode sessions.",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("text output missing %q:\n%s", want, text)
		}
	}
	if strings.Contains(text, "Restart the harness sessions") {
		t.Errorf("opencode-only text output should not emit restart note:\n%s", text)
	}
}

// opencode:native writes the plugin into the project's or the global
// plugins folder and --check finds it current; opencode:mcp then removes
// the plugin and keeps the MCP registration.
func TestInstallOpenCodeNativeWritesAndRemovesPlugin(t *testing.T) {
	var plugin []string
	err := fs.WalkDir(opencode.Files, ".", func(rel string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			plugin = append(plugin, rel)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, global := range []bool{false, true} {
		f := newInstallFixture(t)
		scope, dir, cfg := []string{"--project", f.project}, filepath.Join(f.project, ".opencode/plugins/looprail"), filepath.Join(f.project, "opencode.jsonc")
		if global {
			scope, dir, cfg = []string{"--global"}, filepath.Join(f.home, ".config/opencode/plugins/looprail"), filepath.Join(f.home, ".config/opencode/opencode.jsonc")
		}
		r := f.install(t, append(slices.Clone(scope), "--harnesses", "opencode:native")...)
		if want := []install.SelectedHarness{{ID: "opencode", Name: "OpenCode", Mode: install.ModeNative}}; !slices.Equal(r.Selected, want) {
			t.Errorf("global=%v: selected = %+v, want %+v", global, r.Selected, want)
		}
		got := statuses(r)
		for _, rel := range plugin {
			p := filepath.Join(dir, filepath.FromSlash(rel))
			if got[p] != "created extension OpenCode" {
				t.Errorf("global=%v: %s = %q, files %v", global, rel, got[p], got)
			}
			want, _ := fs.ReadFile(opencode.Files, rel)
			if have := string(readBytes(t, p)); !strings.Contains(have, string(want)) {
				t.Errorf("global=%v: %s is not the embedded file", global, rel)
			}
		}
		var out, errOut bytes.Buffer
		if code := runInstall(append(slices.Clone(scope), "--check", "--json"), nil, &out, &errOut, selfCommand(t), selfCommand(t)); code != 0 {
			t.Fatalf("global=%v: --check exit %d: %s %s", global, code, out.String(), errOut.String())
		}
		var check install.Report
		if err := json.Unmarshal(out.Bytes(), &check); err != nil {
			t.Fatal(err)
		}
		if check.Outdated == nil || *check.Outdated {
			t.Errorf("global=%v: --check outdated = %v, files %+v", global, check.Outdated, check.Files)
		}
		r = f.install(t, append(slices.Clone(scope), "--harnesses", "opencode:mcp")...)
		got = statuses(r)
		for _, rel := range plugin {
			p := filepath.Join(dir, filepath.FromSlash(rel))
			if got[p] != "removed extension OpenCode" {
				t.Errorf("global=%v: after opencode:mcp %s = %q", global, rel, got[p])
			}
			if _, err := os.Stat(p); !os.IsNotExist(err) {
				t.Errorf("global=%v: %s still exists after opencode:mcp", global, p)
			}
		}
		if reg := openCodeEntry(t, cfg); reg.Command != selfCommand(t)[0] {
			t.Errorf("global=%v: the registration went with the plugin: %+v", global, reg)
		}
	}
}

// opencode:embedded writes the embedded plugin and --check finds it
// current; opencode:native then removes the files only the embedded mode
// has and rewrites package.json, and opencode:mcp removes the rest.
func TestInstallOpenCodeEmbeddedSwitchesModes(t *testing.T) {
	embedded, native := fsFiles(t, opencode.Embedded), fsFiles(t, opencode.Files)
	for _, global := range []bool{false, true} {
		f := newInstallFixture(t)
		scope, dir := []string{"--project", f.project}, filepath.Join(f.project, ".opencode/plugins/looprail")
		if global {
			scope, dir = []string{"--global"}, filepath.Join(f.home, ".config/opencode/plugins/looprail")
		}
		r := f.install(t, append(slices.Clone(scope), "--harnesses", "opencode:embedded")...)
		if want := []install.SelectedHarness{{ID: "opencode", Name: "OpenCode", Mode: install.ModeEmbedded}}; !slices.Equal(r.Selected, want) {
			t.Errorf("global=%v: selected = %+v, want %+v", global, r.Selected, want)
		}
		got := statuses(r)
		for rel, want := range embedded {
			p := filepath.Join(dir, filepath.FromSlash(rel))
			if got[p] != "created extension OpenCode" {
				t.Errorf("global=%v: %s = %q", global, rel, got[p])
			}
			if have := string(readBytes(t, p)); !strings.Contains(have, want) {
				t.Errorf("global=%v: %s is not the embedded file", global, rel)
			}
		}
		checkCurrent(t, scope)
		r = f.install(t, append(slices.Clone(scope), "--harnesses", "opencode:native")...)
		got = statuses(r)
		for rel := range embedded {
			p := filepath.Join(dir, filepath.FromSlash(rel))
			_, kept := native[rel]
			_, err := os.Stat(p)
			switch {
			case !kept && (got[p] != "removed extension OpenCode" || !os.IsNotExist(err)):
				t.Errorf("global=%v: after opencode:native %s = %q, %v", global, rel, got[p], err)
			case kept && err != nil:
				t.Errorf("global=%v: opencode:native removed %s", global, rel)
			}
		}
		if have := string(readBytes(t, filepath.Join(dir, "package.json"))); !strings.Contains(have, native["package.json"]) {
			t.Errorf("global=%v: package.json is not the native one after opencode:native", global)
		}
		checkCurrent(t, scope)
		f.install(t, append(slices.Clone(scope), "--harnesses", "opencode:mcp")...)
		for rel := range native {
			if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel))); !os.IsNotExist(err) {
				t.Errorf("global=%v: %s still exists after opencode:mcp", global, rel)
			}
		}
		checkCurrent(t, scope)
	}
}

// fsFiles is every file of fsys, by its path.
func fsFiles(t *testing.T, fsys fs.FS) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := fs.WalkDir(fsys, ".", func(rel string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := fs.ReadFile(fsys, rel)
		out[rel] = string(b)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// checkCurrent says install --check under scope finds nothing outdated.
func checkCurrent(t *testing.T, scope []string) {
	t.Helper()
	var out, errOut bytes.Buffer
	if code := runInstall(append(slices.Clone(scope), "--check", "--json"), nil, &out, &errOut, selfCommand(t), selfCommand(t)); code != 0 {
		t.Fatalf("--check exit %d: %s %s", code, out.String(), errOut.String())
	}
	var check install.Report
	if err := json.Unmarshal(out.Bytes(), &check); err != nil {
		t.Fatal(err)
	}
	if check.Outdated == nil || *check.Outdated {
		t.Errorf("%v --check outdated = %v, files %+v", scope, check.Outdated, check.Files)
	}
}
