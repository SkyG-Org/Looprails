// Package install writes the looprail skill and MCP registration for each
// harness it knows, the pi extension and the OpenCode plugin, into a project folder or the home
// directory, and, when a project opts in, the looprail schema's entry into
// its tombi.toml.
package install

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/fsx"
	"github.com/SkyG-Org/Looprail/looprail/internal/install/opencode"
	"github.com/SkyG-Org/Looprail/looprail/internal/install/pi"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// ServerName is the name the MCP server and the skill are registered under.
const ServerName = "looprail"

// The integration mode IDs harnesses offer.
const (
	ModeFull     = "full"
	ModeMCP      = "mcp"
	ModeNative   = "native"
	ModeEmbedded = "embedded"
)

// Mode is one integration tier a harness offers.
type Mode struct {
	ID          string
	Label       string
	Description string
	Default     bool
}

// Harness is where one harness reads MCP servers, skills and extensions.
// Project paths and Skills are relative to the project folder or the home
// directory; GlobalConfig and GlobalExtensions are relative to the
// harness's own folder. An empty ProjectConfig means the harness has no
// project config file.
type Harness struct {
	ID            string
	Name          string
	Modes         []Mode
	ProjectConfig string
	// GlobalDir is the harness's folder, relative to the home directory.
	// HomeEnv, when it is set, is the variable that names it instead;
	// HomeEnvSubdir, when set, is joined under that variable's folder.
	GlobalDir     string
	HomeEnv       string
	HomeEnvSubdir string
	GlobalConfig  string
	// AltConfigs lists fallback config filenames tried in order when the
	// primary ProjectConfig or GlobalConfig does not exist yet.
	AltConfigs []string
	Format     ConfigFormat
	Skills     string
	// GlobalSkills, when set, is the skills folder of a global install,
	// relative to the harness's own folder, in place of Skills in the
	// home directory: it moves with HomeEnv.
	GlobalSkills string
	// Extensions is, by mode, the extension install writes into a folder
	// named looprail under ProjectExtensions or GlobalExtensions; a mode
	// it does not name writes none.
	Extensions        map[string]fs.FS
	ProjectExtensions string
	GlobalExtensions  string
	// Settings is a settings file, relative to the project folder or the
	// harness's folder, that SettingsFormat merges a progress hook and a
	// status line into; empty for none.
	Settings       string
	SettingsFormat SettingsFormat
	// Found says whether the harness is on this machine. Install writes
	// nothing for a harness it does not find; nil means always.
	Found func(o Options, h Harness) bool
	// ReloadsLive says the harness picks up config changes without a restart.
	ReloadsLive bool
}

// DefaultModeIndex is the index of the harness's default integration mode.
func (h Harness) DefaultModeIndex() int {
	for i, m := range h.Modes {
		if m.Default {
			return i
		}
	}
	return 0
}

// DefaultMode is the harness's default integration mode.
func (h Harness) DefaultMode() Mode {
	if len(h.Modes) > 0 {
		return h.Modes[h.DefaultModeIndex()]
	}
	return Mode{ID: ModeMCP, Label: ModeMCP}
}

// ModeIndex returns the index of the mode with id, or -1 if not found.
func (h Harness) ModeIndex(id string) int {
	for i, m := range h.Modes {
		if m.ID == id {
			return i
		}
	}
	return -1
}

// IsFound says whether the harness is detected under o.
func (h Harness) IsFound(o Options) bool {
	return h.Found == nil || h.Found(o, h)
}

// HarnessID returns the canonical ID for the harness display name.
func HarnessID(name string) (string, bool) {
	for _, h := range Harnesses {
		if h.Name == name {
			return h.ID, true
		}
	}
	return "", false
}

// Harnesses is every harness install writes for. A new harness is one entry.
var Harnesses = []Harness{
	{
		ID: "claude", Name: "Claude Code",
		Modes: []Mode{
			{ID: ModeFull, Label: "full", Description: "MCP, skill, hook, status line", Default: true},
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill"},
		},
		ProjectConfig: ".mcp.json", GlobalConfig: ".claude.json", Format: mcpServersFormat, Skills: ".claude/skills",
		Settings: ".claude/settings.json", SettingsFormat: ClaudeSettings,
	},
	{
		ID: "codex", Name: "Codex",
		Modes: []Mode{
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill", Default: true},
		},
		ProjectConfig: ".codex/config.toml", GlobalDir: ".codex", HomeEnv: "CODEX_HOME", GlobalConfig: "config.toml", Format: codexFormat, Skills: ".agents/skills",
	},
	{
		ID: "grok", Name: "Grok",
		Modes: []Mode{
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill", Default: true},
		},
		ProjectConfig: ".grok/config.toml", GlobalDir: ".grok", HomeEnv: "GROK_HOME", GlobalConfig: "config.toml", Format: codexFormat,
		Skills: ".grok/skills", GlobalSkills: "skills", Found: foundAs("grok"),
	},
	{
		ID: "goose", Name: "goose",
		Modes: []Mode{
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill", Default: true},
		},
		GlobalDir: ".config/goose", GlobalConfig: "config.yaml", Format: gooseFormat, Skills: ".agents/skills",
	},
	{
		ID: "pi", Name: "pi",
		Modes: []Mode{
			{ID: ModeFull, Label: "full", Description: "MCP, skill, extension", Default: true},
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill"},
		},
		ProjectConfig: ".pi/mcp.json", GlobalDir: ".pi/agent", HomeEnv: "PI_CODING_AGENT_DIR", GlobalConfig: "mcp.json", Format: piMCPFormat, Skills: ".agents/skills",
		Extensions: map[string]fs.FS{ModeFull: pi.Files}, ProjectExtensions: ".pi/extensions", GlobalExtensions: "extensions", Found: foundAs("pi"),
	},
	{
		ID: "opencode", Name: "OpenCode",
		Modes: []Mode{
			{ID: ModeMCP, Label: "mcp", Description: "MCP, skill", Default: true},
			{ID: ModeNative, Label: "native", Description: "MCP, skill, plugin"},
			{ID: ModeEmbedded, Label: "embedded", Description: "MCP, skill, plugin with looprail's web page and terminal UI"},
		},
		ProjectConfig: "opencode.jsonc", GlobalDir: ".config/opencode", HomeEnv: "XDG_CONFIG_HOME", HomeEnvSubdir: "opencode", GlobalConfig: "opencode.jsonc", AltConfigs: []string{"opencode.json"},
		Format: openCodeFormat, Skills: ".agents/skills", Found: foundAs("opencode"), ReloadsLive: true,
		Extensions: map[string]fs.FS{ModeNative: opencode.Files, ModeEmbedded: opencode.Embedded}, ProjectExtensions: ".opencode/plugins", GlobalExtensions: "plugins",
	},
}

// Selection says which harnesses install configures and in which mode.
// The zero value selects every detected harness in its default mode ("all").
type Selection struct {
	Explicit bool
	Modes    map[string]string
}

// ParseSelection parses spec ("all" or comma-separated <id> / <id>:<mode>
// entries) into a Selection.
func ParseSelection(spec string) (Selection, error) {
	all, modes, err := userconfig.ParseInstallHarnesses(spec)
	if err != nil {
		return Selection{}, err
	}
	if all {
		return Selection{}, nil
	}
	return Selection{Explicit: true, Modes: modes}, nil
}

// ModeFor returns the selected mode ID for h, or false when h is excluded.
func (s Selection) ModeFor(h Harness) (string, bool) {
	if !s.Explicit {
		return h.DefaultMode().ID, true
	}
	m, ok := s.Modes[h.ID]
	if !ok {
		return "", false
	}
	if m == "" {
		return h.DefaultMode().ID, true
	}
	return m, true
}

// ExcludesName says whether s explicitly excludes the known harness display
// name.
func (s Selection) ExcludesName(name string) bool {
	if !s.Explicit {
		return false
	}
	id, ok := HarnessID(name)
	if !ok {
		return false
	}
	_, selected := s.Modes[id]
	return !selected
}

// String formats s in the canonical install.harnesses syntax.
func (s Selection) String() string {
	if !s.Explicit {
		return userconfig.DefaultInstallHarnesses
	}
	var parts []string
	for _, h := range Harnesses {
		m, ok := s.Modes[h.ID]
		if !ok {
			continue
		}
		if len(h.Modes) > 1 {
			parts = append(parts, h.ID+":"+m)
		} else {
			parts = append(parts, h.ID)
		}
	}
	return strings.Join(parts, ",")
}

// foundAs finds a harness by its command on PATH, or by its folder.
func foundAs(command string) func(o Options, h Harness) bool {
	return func(o Options, h Harness) bool {
		if onPath(o.Path, command) {
			return true
		}
		info, err := os.Stat(o.globalDir(h))
		return err == nil && info.IsDir()
	}
}

// globalDir is the harness's folder: the one its HomeEnv names, with a
// leading ~ for the home directory, or GlobalDir in the home directory.
func (o Options) globalDir(h Harness) string {
	dir := ""
	if h.HomeEnv != "" && o.Getenv != nil {
		dir = o.Getenv(h.HomeEnv)
	}
	switch {
	case dir == "":
		return filepath.Join(o.Home, h.GlobalDir)
	case dir == "~" || strings.HasPrefix(dir, "~/"):
		dir = filepath.Join(o.Home, dir[1:])
	default:
		if abs, err := filepath.Abs(dir); err == nil {
			dir = abs
		}
	}
	if h.HomeEnvSubdir != "" {
		return filepath.Join(dir, h.HomeEnvSubdir)
	}
	return dir
}

func pickConfig(dir, primary string, alts []string) string {
	p := filepath.Join(dir, primary)
	if len(alts) == 0 {
		return p
	}
	if _, err := os.Lstat(p); err == nil {
		return p
	}
	for _, alt := range alts {
		cand := filepath.Join(dir, alt)
		if _, err := os.Lstat(cand); err == nil {
			return cand
		}
	}
	return p
}

// SamePath says whether a and b are the same place once the symlinks in
// the longest existing prefix of each are followed, so a path that does not
// exist yet compares as it will once it is made. It is how install, and its
// callers, tell that a project is the home directory.
func SamePath(a, b string) bool { return resolve(a) == resolve(b) }

// resolve is p with the symlinks in its longest existing prefix followed.
func resolve(p string) string {
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}
	parent := filepath.Dir(p)
	if parent == p {
		return p
	}
	return filepath.Join(resolve(parent), filepath.Base(p))
}

func onPath(path, name string) bool {
	for _, dir := range filepath.SplitList(path) {
		if dir == "" {
			continue
		}
		info, err := os.Stat(filepath.Join(dir, name))
		if err == nil && !info.IsDir() && info.Mode().Perm()&0o111 != 0 {
			return true
		}
	}
	return false
}

// Entry is the MCP registration: the stdio command and its arguments.
type Entry struct {
	Command string
	Args    []string
}

// Format merges the registration into a config file's bytes. It returns
// old itself when the file already holds it.
type Format func(old []byte, e Entry) ([]byte, error)

const description = "Run, watch, answer, stop and resume looprails."

// Skill is the SKILL.md install writes.
const Skill = `---
name: looprail
description: When anything to do with looprails comes up, use the looprail MCP tools; if they are not available, run looprail install and restart the session.
---

When anything to do with looprails comes up, use the looprail MCP tools; if they are not available, run ` + "`looprail install`" + ` and restart the session.

Call ` + "`get_looprail_guide`" + ` before you find, start, follow, answer, stop or resume a run, and before you write or change a looprail. It says how, and each tool's argument table gives the values its arguments take.

Before you call a ` + "`looprail`" + ` command you have not used, read its schema first. Call ` + "`get_looprail_cli`" + ` with that command, or run ` + "`looprail help --json <command>`" + ` when the MCP tools are not available. It gives the command's arguments, flags, exit codes and the shape of its ` + "`--json`" + ` output.

## While a run goes

` + "`start_looprail`" + ` returns long before the run ends, so the run is yours to follow and report. Do not go quiet until it ends.

- Tell the user the run started: the looprail, its ` + "`run_id`" + ` and its inputs.
- A status answer is data: the run's state, its steps, what it waits for under ` + "`pending`" + ` and ` + "`next`" + `, the one call to make next. Show the user that data in the way that suits them.
- Follow the run with ` + "`get_looprail_status`" + ` often, with a short ` + "`wait_seconds`" + ` and ` + "`since`" + ` the last cursor, so each change reaches the user soon.
- After each wait, say in a line or two what changed. Show the steps once more when the run ends; on a failure name the failed step and its last output, and after a limited step say when to resume.
- When the run asks for something, say what it asks. Answer with ` + "`provide_looprail_input`" + ` only if the user has already given you the answer; otherwise ask them.
- That tool answers a run another process runs too. The user can also answer it in that process, or with the ` + "`looprail runs answer`" + ` command the request's ` + "`terminal`" + ` shows.
- Report only what the status says; never guess at a step's result.
`

const (
	KindMCP       = "mcp"
	KindSkill     = "skill"
	KindExtension = "extension"
	KindSettings  = "settings"
	// KindManifest is ~/.looprail/install/manifest.json, reported only
	// when install cannot write it.
	KindManifest = "manifest"

	Created   = "created"
	Updated   = "updated"
	Unchanged = "unchanged"
	Failed    = "failed"
	// Removed is a file an older build wrote that this one no longer
	// writes, which install deleted.
	Removed = "removed"

	// The statuses install --check gives a file that is not as this build
	// writes it.
	Outdated = "outdated"
	Missing  = "missing"
	ToRemove = "to remove"
)

// The reasons install --check gives for an outdated file.
const (
	ReasonOlder    = "written by another looprail build"
	ReasonEdited   = "changed by hand"
	ReasonNoMarker = "has no install marker"
)

// Options says where to install and what the registration runs.
type Options struct {
	// Dir is the project folder, an absolute path.
	Dir    string
	Home   string
	Global bool
	// Path is the PATH a harness's command is looked for in.
	Path string
	// Getenv reads the variables that move a harness's folder, such as
	// CODEX_HOME; nil reads none.
	Getenv func(string) string
	// Command starts looprail: the binary and any arguments before "mcp".
	// In project scope it is run with no --dir, so from the folder the
	// harness starts it in: the project.
	Command []string
	// Tombi is whether a project install writes the [[schemas]] entry for
	// the looprail schema into tombi.toml. A global install never does.
	Tombi Tombi
	// Selection filters which detected harnesses and integration modes
	// install plans. The zero value selects every detected harness in its
	// default mode.
	Selection Selection
}

// SelectedHarness is one detected harness selected for install and its mode.
type SelectedHarness struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Mode string `json:"mode"`
}

// File is one file install wrote or left as it was, or with --check one
// that is not as this build writes it.
type File struct {
	Path      string   `json:"path"`
	Kind      string   `json:"kind"`
	Harnesses []string `json:"harnesses"`
	Status    string   `json:"status" jsonschema:"created, updated, unchanged, removed or failed; with --check outdated, missing or to remove"`
	Error     string   `json:"error,omitempty"`
	Reason    string   `json:"reason,omitempty" jsonschema:"with --check, why an outdated file is: written by another looprail build, changed by hand, or has no install marker"`
}

// Report is what install did, or with --check what it would change.
type Report struct {
	Scope string `json:"scope"`
	// Dir is the folder of the install: the project, or the home directory.
	Dir     string   `json:"dir"`
	Command string   `json:"command"`
	Args    []string `json:"args"`
	// Selected is the detected harnesses included by the selection and the
	// mode used for each.
	Selected []SelectedHarness `json:"selected"`
	// Deselected is the detected harnesses excluded by the user's selection.
	Deselected []string `json:"deselected"`
	// Skipped is the harnesses install did not find, and wrote nothing for.
	Skipped []string `json:"skipped"`
	Files   []File   `json:"files"`
	Notes   []string `json:"notes"`
	// Installed, with --check, says a harness config registers looprail
	// here or the manifest lists files install wrote here.
	Installed *bool `json:"installed,omitempty" jsonschema:"with --check, whether looprail is installed here"`
	// Outdated, with --check, says the install is not what this build
	// writes: Files lists what differs.
	Outdated *bool `json:"outdated,omitempty" jsonschema:"with --check, whether the install differs from what this build writes"`
	// Update, with --check, is the command that updates it.
	Update string `json:"update,omitempty" jsonschema:"with --check, the command that updates the install"`
}

func (r Report) Failed() bool {
	for _, f := range r.Files {
		if f.Status == Failed {
			return true
		}
	}
	return false
}

func (r Report) JSON() []byte {
	b, _ := json.MarshalIndent(r, "", "  ")
	return append(b, '\n')
}

func (r Report) WriteText(w io.Writer) {
	for _, f := range r.Files {
		what := f.What()
		if f.Status == Failed {
			fmt.Fprintf(w, "failed %s, %s: %s\n", f.Path, what, f.Error)
			continue
		}
		fmt.Fprintf(w, "%s %s: %s\n", f.Status, f.Path, what)
	}
	for _, n := range r.Notes {
		fmt.Fprintln(w, n)
	}
}

// What names what the file holds for whom, as the skill for Claude Code.
func (f File) What() string {
	what := "the MCP registration"
	switch f.Kind {
	case KindSkill:
		what = "the skill"
	case KindExtension:
		what = "the extension"
	case KindSettings:
		what = "the progress hook and status line"
	case KindManifest:
		what = "the install manifest"
	case KindTombi:
		what = "the looprail schema for editors"
	}
	if len(f.Harnesses) > 0 {
		what += " for " + joinNames(f.Harnesses)
	}
	return what
}

func joinNames(names []string) string {
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}

// item is one file install writes, and how its part of the file is read
// back and compared with what this build writes.
type item struct {
	file  File
	merge func(old []byte) ([]byte, error)
	// sum is the checksum of install's part of data, and false when data
	// has none.
	sum func(data []byte) (string, bool, error)
	// want is the checksum of the part this build writes into data.
	want func(data []byte) string
	// marker is the checksum the file's own marker names, and false when
	// the entry's form holds no marker; nil when the file holds no
	// comments. The manifest holds the checksum of a file without one.
	marker func(data []byte) (string, bool)
	// config says the file is a harness's config, which registers
	// looprail when it holds the entry.
	config bool
}

// textItem is a file install writes whole, with content.
func textItem(path, kind string, content []byte) *item {
	it := &item{
		file:  File{Path: path, Kind: kind},
		merge: func([]byte) ([]byte, error) { return content, nil },
		sum: func(data []byte) (string, bool, error) {
			return checksum(stripMarker(data)), true, nil
		},
		want: func([]byte) string { return checksum(content) },
	}
	if _, _, ok := commentStyle(path); ok {
		stamped := Stamped(path, content)
		it.merge = func([]byte) ([]byte, error) { return stamped, nil }
		it.marker = func(data []byte) (string, bool) { return readMarker(data), true }
	}
	return it
}

// configItem is the registration e in a harness's config file.
func configItem(path string, format ConfigFormat, e Entry) *item {
	return &item{
		file:  File{Path: path, Kind: KindMCP},
		merge: func(old []byte) ([]byte, error) { return format.Merge(old, e) },
		sum: func(data []byte) (string, bool, error) {
			part, ok, err := format.Part(data)
			if err != nil || !ok {
				return "", false, err
			}
			return checksumOf(part), true, nil
		},
		want:   func([]byte) string { return checksumOf(format.Want(e)) },
		marker: format.Marker,
		config: true,
	}
}

// plan is every file install writes in one scope, with what install says
// of the harnesses it skips and the configs it leaves alone.
type plan struct {
	o      Options
	report Report
	// scope is the manifest's name for it: global, or the project folder.
	scope string
	items []*item
	// failed is the files install cannot plan, such as an extension it
	// cannot read.
	failed []File
	// dirs is the folders install alone writes into: each skill's and
	// extension's looprail folder.
	dirs              []string
	keptLine          []string
	noProject, shared []string
	// liveReload is the chosen harnesses that load config changes live;
	// restart says a chosen harness needs its sessions restarted.
	liveReload []string
	restart    bool
}

func newPlan(o Options) *plan {
	base, scope := o.Dir, "project"
	if o.Global {
		base, scope = o.Home, "global"
	}
	e := Entry{Command: o.Command[0], Args: append(append([]string{}, o.Command[1:]...), "mcp")}
	if o.Global {
		e.Args = append(e.Args, "--global")
	}
	p := &plan{o: o, scope: o.Dir, report: Report{
		Scope: scope, Dir: base, Command: e.Command, Args: e.Args,
		Selected: []SelectedHarness{}, Deselected: []string{}, Skipped: []string{}, Files: []File{}, Notes: []string{},
	}}
	if o.Global {
		p.scope = "global"
	}
	byPath := map[string]*item{}
	add := func(harness string, it *item) {
		if have := byPath[it.file.Path]; have != nil {
			have.file.Harnesses = append(have.file.Harnesses, harness)
			return
		}
		it.file.Harnesses = []string{harness}
		byPath[it.file.Path] = it
		p.items = append(p.items, it)
	}
	addDir := func(dir string) {
		if !slices.Contains(p.dirs, dir) {
			p.dirs = append(p.dirs, dir)
		}
	}
	type chosenHarness struct {
		harness Harness
		mode    string
	}
	var chosen []chosenHarness
	for _, h := range Harnesses {
		if !h.IsFound(o) {
			p.report.Skipped = append(p.report.Skipped, h.Name)
			continue
		}
		mode, ok := o.Selection.ModeFor(h)
		if !ok {
			p.report.Deselected = append(p.report.Deselected, h.Name)
			continue
		}
		p.report.Selected = append(p.report.Selected, SelectedHarness{ID: h.ID, Name: h.Name, Mode: mode})
		chosen = append(chosen, chosenHarness{harness: h, mode: mode})
	}
	for _, c := range chosen {
		h := c.harness
		if h.ReloadsLive {
			p.liveReload = append(p.liveReload, h.Name)
		} else {
			p.restart = true
		}
		global := pickConfig(o.globalDir(h), h.GlobalConfig, h.AltConfigs)
		path := global
		if !o.Global {
			if h.ProjectConfig == "" {
				p.noProject = append(p.noProject, h.Name)
				continue
			}
			path = pickConfig(o.Dir, h.ProjectConfig, h.AltConfigs)
			if SamePath(path, global) {
				p.shared = append(p.shared, h.Name+"'s "+global)
				continue
			}
		}
		add(h.Name, configItem(path, h.Format, e))
	}
	for _, c := range chosen {
		h := c.harness
		dir := filepath.Join(base, h.Skills)
		if o.Global && h.GlobalSkills != "" {
			dir = filepath.Join(o.globalDir(h), h.GlobalSkills)
		}
		addDir(filepath.Join(dir, ServerName))
		add(h.Name, textItem(filepath.Join(dir, ServerName, "SKILL.md"), KindSkill, []byte(Skill)))
	}
	for _, c := range chosen {
		h := c.harness
		ext := h.Extensions[c.mode]
		if ext == nil {
			continue
		}
		dir := filepath.Join(o.globalDir(h), h.GlobalExtensions)
		if !o.Global {
			dir = filepath.Join(o.Dir, h.ProjectExtensions)
		}
		addDir(filepath.Join(dir, ServerName))
		err := fs.WalkDir(ext, ".", func(rel string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			b, err := fs.ReadFile(ext, rel)
			if err != nil {
				return err
			}
			add(h.Name, textItem(filepath.Join(dir, ServerName, filepath.FromSlash(rel)), KindExtension, b))
			return nil
		})
		if err != nil {
			p.failed = append(p.failed, File{Path: filepath.Join(dir, ServerName), Kind: KindExtension, Harnesses: []string{h.Name}, Status: Failed, Error: err.Error()})
		}
	}
	if !o.Global && (o.Tombi == TombiYes || o.Tombi == TombiKeep && TombiOptedIn(o)) {
		p.items = append(p.items, tombiItem(o))
	}
	for _, c := range chosen {
		h := c.harness
		if h.Settings == "" || c.mode != ModeFull {
			continue
		}
		global := filepath.Join(o.globalDir(h), h.Settings)
		path := global
		if !o.Global {
			path = filepath.Join(o.Dir, h.Settings)
			if SamePath(path, global) {
				p.shared = append(p.shared, h.Name+"'s "+global)
				continue
			}
		}
		format, command := h.SettingsFormat, ShellCommand(o.Command)
		addLine := true
		if !o.Global {
			// Project settings win over the global file, so a status line
			// set only there would be hidden by the one install adds.
			if data, err := os.ReadFile(global); err == nil {
				if _, kept, err := format(data, command, false); err == nil && kept {
					addLine = false
				}
			}
		}
		add(h.Name, &item{
			file: File{Path: path, Kind: KindSettings},
			merge: func(old []byte) ([]byte, error) {
				out, kept, err := format(old, command, addLine)
				switch {
				case err != nil:
				case kept:
					p.keptLine = append(p.keptLine, path)
				case !addLine:
					p.keptLine = append(p.keptLine, global)
				}
				return out, err
			},
			sum: func(data []byte) (string, bool, error) {
				part, ok, err := settingsPart(data, command)
				if err != nil || !ok {
					return "", false, err
				}
				return checksumOf(part), true, nil
			},
			want: func(data []byte) string { return checksumOf(settingsWant(data, command, addLine)) },
		})
	}
	return p
}

// notes is what install says after the files: the status lines it left,
// the harnesses it skipped and the configs it left to another scope.
func (p *plan) notes() []string {
	o := p.o
	var notes []string
	if len(p.keptLine) > 0 {
		notes = append(notes, fmt.Sprintf("%s already sets a status line, so it was left as it is. To show the active looprail runs in it, have your status line script pass the JSON it reads on stdin to `%s statusline` too and print that line after its own, for example: input=$(cat); echo \"$(printf '%%s' \"$input\" | your-script) $(printf '%%s' \"$input\" | %s statusline)\"", p.keptLine[len(p.keptLine)-1], ShellCommand(o.Command), ShellCommand(o.Command)))
	}
	for _, name := range p.report.Skipped {
		if o.Selection.ExcludesName(name) {
			continue
		}
		notes = append(notes, name+" not found, skipped. Install it, then run looprail install again.")
	}
	if len(p.noProject) > 0 {
		notes = append(notes, fmt.Sprintf("%s has no project config file, so it is not registered here: looprail install --global registers it in the home directory.", joinNames(p.noProject)))
	}
	switch len(p.shared) {
	case 0:
	case 1:
		notes = append(notes, fmt.Sprintf("This project is the home directory, so %s is the global config: it is left to looprail install --global, and not registered for the project.", p.shared[0]))
	default:
		notes = append(notes, fmt.Sprintf("This project is the home directory, so %s are the global configs: they are left to looprail install --global, and not registered for the project.", joinNames(p.shared)))
	}
	if !o.Global {
		notes = append(notes, "The project registration runs looprail from PATH, so it needs to be on PATH wherever the harness starts it.")
		notes = append(notes, "A harness may ask you to trust the project before it starts a server from a project config file.")
	}
	if len(p.liveReload) > 0 {
		names := joinNames(p.liveReload)
		notes = append(notes, fmt.Sprintf("%s reloads config changes live; no restart is required for %s sessions.", names, names))
	}
	// The restart note goes unless every chosen harness reloads live, so
	// a run that chose none keeps it, as before.
	if p.restart || len(p.liveReload) == 0 {
		notes = append(notes, "Restart the harness sessions to load the tools and the skill.")
	}
	return notes
}

// Install writes the registration, the skill and the extension for every
// harness it finds, each with its marker or its manifest entry, removes the
// files an older build wrote that this one no longer writes, and reports
// each file. A file that cannot be merged is left as it was and reported
// failed; the others are still written.
func Install(o Options) Report {
	p := newPlan(o)
	r := p.report
	r.Files = append(r.Files, p.failed...)
	stamps := map[string]ManifestEntry{}
	for _, it := range p.items {
		var out []byte
		merge := func(old []byte) ([]byte, error) {
			b, err := it.merge(old)
			out = b
			return b, err
		}
		it.file.Status, it.file.Error = write(it.file.Path, merge)
		if it.file.Status != Failed {
			if sum, ok, err := it.sum(out); err == nil && ok {
				stamps[it.file.Path] = ManifestEntry{Sum: sum, Kind: it.file.Kind, Scope: p.scope, Harnesses: slices.Clone(it.file.Harnesses)}
			}
		}
		r.Files = append(r.Files, it.file)
	}
	m := readManifest(o.Home)
	// forget is the manifest entries this build no longer writes that
	// install drops: a file gone, a file it removes, a config it leaves.
	var forget []string
	left := p.leftConfigs(m)
	for _, c := range left {
		forget = append(forget, c.path)
	}
	if !o.Global && o.Tombi == TombiNo {
		forget = append(forget, TombiPath(o))
	}
	retired := p.retired(m)
	for path, e := range retired {
		if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) {
			forget = append(forget, path)
			continue
		}
		if e.Kind == KindSettings {
			forget = append(forget, path)
		}
	}
	for _, f := range p.retiredSettings(m) {
		f.Status, f.Error = cleanSettings(f.Path, ShellCommand(o.Command))
		if f.Status == Failed {
			forget = slices.DeleteFunc(forget, func(p string) bool { return p == f.Path })
		}
		r.Files = append(r.Files, f)
	}
	for _, f := range p.stale(m) {
		if err := os.Remove(f.Path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			f.Status, f.Error = Failed, err.Error()
		} else {
			f.Status = Removed
			forget = append(forget, f.Path)
			os.Remove(filepath.Dir(f.Path))
		}
		r.Files = append(r.Files, f)
	}
	err := saveManifest(o.Home, func(m Manifest) {
		maps.Copy(m.Files, stamps)
		for _, path := range forget {
			delete(m.Files, path)
		}
	})
	if err != nil {
		// Without the manifest the JSON files still count as outdated, so
		// install has failed: an auto-update says so once a day, rather
		// than updating again on every command.
		r.Files = append(r.Files, File{Path: manifestPath(o.Home), Kind: KindManifest, Harnesses: []string{}, Status: Failed,
			Error: fmt.Sprintf("%v, so the JSON files will count as outdated", err)})
	}
	r.Notes = append(r.Notes, leftNotes(left)...)
	r.Notes = append(r.Notes, p.notes()...)
	return r
}

// writeTries is how many times write merges again into a file that changed
// while it was writing, as ~/.claude.json does under a running session.
const writeTries = 3

// write merges into the file at path and writes the result only when it
// differs, and says what it did. The file is replaced only while it still
// has the size and mtime it had when it was read.
func write(path string, merge func(old []byte) ([]byte, error)) (string, string) {
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
	}
	for try := 1; ; try++ {
		status, err := writeOnce(path, merge)
		switch {
		case err == nil:
			return status, ""
		case !errors.Is(err, fsx.ErrChanged):
			return Failed, err.Error()
		case try == writeTries:
			return Failed, fmt.Sprintf("%v, %d times: close the sessions that use it and run looprail install again", err, writeTries)
		}
	}
}

func writeOnce(path string, merge func(old []byte) ([]byte, error)) (string, error) {
	before, err := os.Stat(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	old, err := os.ReadFile(path)
	exists := err == nil
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	data, err := merge(old)
	if err != nil {
		return "", err
	}
	if exists && bytes.Equal(data, old) {
		return Unchanged, nil
	}
	mode := fs.FileMode(0o644)
	if before != nil {
		mode = before.Mode().Perm()
	}
	if err := fsx.Replace(path, data, fsx.Options{Mode: mode, DirMode: 0o755, Before: func() bool { return sameStat(path, before) }}); err != nil {
		return "", err
	}
	if exists {
		return Updated, nil
	}
	return Created, nil
}

// sameStat says whether the file at path still has the size and mtime of
// before, or is still missing when before is nil.
func sameStat(path string, before fs.FileInfo) bool {
	now, err := os.Stat(path)
	if before == nil {
		return errors.Is(err, fs.ErrNotExist)
	}
	return err == nil && now.Size() == before.Size() && now.ModTime().Equal(before.ModTime())
}

// cleanSettings removes looprail's hook and status line from a retired
// settings file, deleting a regular file if no other keys remain while
// preserving symlinks by writing an empty object to their target.
func cleanSettings(path, command string) (string, string) {
	linfo, lerr := os.Lstat(path)
	if errors.Is(lerr, fs.ErrNotExist) {
		return Removed, ""
	}
	if lerr != nil {
		return Failed, lerr.Error()
	}
	isSymlink := linfo.Mode()&fs.ModeSymlink != 0
	target := path
	if real, err := filepath.EvalSymlinks(path); err == nil {
		target = real
	}
	data, err := os.ReadFile(target)
	if errors.Is(err, fs.ErrNotExist) {
		return Removed, ""
	}
	if err != nil {
		return Failed, err.Error()
	}
	out, changed, err := RemoveClaudeSettings(data, command)
	if err != nil {
		return Failed, err.Error()
	}
	if !changed {
		return Unchanged, ""
	}
	if out == nil && !isSymlink {
		if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return Failed, err.Error()
		}
		return Removed, ""
	}
	return write(path, func(old []byte) ([]byte, error) {
		cleaned, changed, err := RemoveClaudeSettings(old, command)
		if err != nil {
			return nil, err
		}
		if !changed {
			return old, nil
		}
		if cleaned == nil {
			return []byte("{}\n"), nil
		}
		return cleaned, nil
	})
}
