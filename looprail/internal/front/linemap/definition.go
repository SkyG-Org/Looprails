package linemap

import (
	"maps"
	"path/filepath"
	"reflect"
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// Definition is the one value the page is drawn from: every looprail file
// it shows, each once, keyed by its path. Root is the key of the file
// render was asked to draw, and "" for a folder.
type Definition struct {
	Version string              `json:"version"`
	Root    string              `json:"root"`
	Files   map[string]*FileDef `json:"files"`
	Folder  *FolderDef          `json:"folder,omitempty"`
	Hidden  string              `json:"hidden"`
}

// FolderDef lists the files of a folder render was asked to draw.
type FolderDef struct {
	Path    string     `json:"path"`
	Entries []EntryDef `json:"entries"`
}

type EntryDef struct {
	Key    string `json:"key,omitempty"`
	Path   string `json:"path"`
	Errors string `json:"errors,omitempty"`
}

// Span is the 1-based lines, both included, of FileDef.Source.
type Span struct {
	Start int `json:"start"`
	End   int `json:"end"`
}

type FileDef struct {
	Path        string `json:"path"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	SpecVersion string `json:"spec_version"`
	Format      string `json:"format"`
	// Source is the file's text, each masked value replaced by Hidden.
	Source   string       `json:"source"`
	Env      []*EnvDef    `json:"env,omitempty"`
	EnvBelow []EnvBelow   `json:"env_below,omitempty"`
	Config   []ConfigDef  `json:"config,omitempty"`
	Tmpdirs  []string     `json:"tmpdirs,omitempty"`
	Inputs   []InputDef   `json:"inputs,omitempty"`
	State    []StateDef   `json:"state,omitempty"`
	Outputs  []OutputDef  `json:"outputs,omitempty"`
	Limits   []LimitDef   `json:"limits,omitempty"`
	Agents   []AgentDef   `json:"agents,omitempty"`
	Operator *OperatorDef `json:"operator,omitempty"`
	Tables   []TableDef   `json:"tables,omitempty"`
	Steps    []*StepDef   `json:"steps"`
}

// EnvBelow is a looprail step whose looprail has rows of its own in Env:
// how many.
type EnvBelow struct {
	Step  string `json:"step"`
	File  string `json:"file"`
	Names int    `json:"names"`
}

type ConfigDef struct {
	Key   string `json:"key"`
	Value any    `json:"value"`
}

type InputDef struct {
	Name        string `json:"name"`
	Group       string `json:"group"`
	Description string `json:"description,omitempty"`
	Schema      any    `json:"schema,omitempty"`
	SourceSpan  *Span  `json:"source_span,omitempty"`
	Default     any    `json:"default,omitempty"`
	Value       string `json:"value,omitempty"`
	// ReadBy are the steps whose templates reference it.
	ReadBy []string `json:"read_by"`
}

type StateDef struct {
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Schema      any      `json:"schema,omitempty"`
	Default     any      `json:"default,omitempty"`
	SourceSpan  *Span    `json:"source_span,omitempty"`
	SetBy       []string `json:"set_by"`
	AppendedBy  []string `json:"appended_by"`
	ReadBy      []string `json:"read_by"`
	// FileReadBy are the steps whose commands read the state file.
	FileReadBy []string `json:"file_read_by"`
	// Outputs are the entries of [outputs] taken from it.
	Outputs []string `json:"outputs"`
}

type OutputDef struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	From        string `json:"from"`
	SourceSpan  *Span  `json:"source_span,omitempty"`
}

// LimitDef is a limit of the file, resolved against the looprails it runs:
// a key the file sets, or else the largest any of those sets, or 0 for a
// key its steps count against that nothing caps. Steps count against it.
type LimitDef struct {
	Key         string   `json:"key"`
	MaxParallel int      `json:"max_parallel"`
	Steps       []string `json:"steps"`
}

type AgentDef struct {
	Name     string   `json:"name"`
	Lifetime string   `json:"lifetime"`
	LLM      []LLMDef `json:"llm"`
	Steps    []string `json:"steps"`
	Operator bool     `json:"operator"`
	// DefinedIn is the key of the file that defines it, when that is a
	// looprail that runs this one.
	DefinedIn string `json:"defined_in,omitempty"`
}

type LLMDef struct {
	Provider string         `json:"provider,omitempty"`
	Model    string         `json:"model,omitempty"`
	Command  []string       `json:"command,omitempty"`
	Config   map[string]any `json:"config,omitempty"`
}

// OperatorDef is the file's [operator]: the agent it names, its brief, and
// its own lines of the source, which hold every key the file sets.
type OperatorDef struct {
	Agent      string    `json:"agent"`
	Brief      *BriefDef `json:"brief,omitempty"`
	SourceSpan *Span     `json:"source_span,omitempty"`
}

// TableDef is a table the page shows as its source.
type TableDef struct {
	Name       string `json:"name"`
	SourceSpan Span   `json:"source_span"`
}

type StepDef struct {
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	Description string `json:"description,omitempty"`
	// Number is the step's 1-based place in the file.
	Number int      `json:"number"`
	Needs  []string `json:"needs"`
	Gate   bool     `json:"gate"`
	When   string   `json:"when,omitempty"`
	// OneOf are the other steps whose when compares the same reference as
	// this one's with another constant, so at most one of them runs.
	OneOf     []string    `json:"one_of,omitempty"`
	ForEach   *ForEachDef `json:"for_each,omitempty"`
	OnFail    *OnFailDef  `json:"on_fail,omitempty"`
	LimitKeys []string    `json:"limit_keys"`
	Agent     string      `json:"agent,omitempty"`
	Brief     *BriefDef   `json:"brief,omitempty"`
	Runs      *RunsDef    `json:"runs,omitempty"`
	Until     *UntilDef   `json:"until,omitempty"`
	Timeout   string      `json:"timeout,omitempty"`
	Keys      []KeyDef    `json:"keys"`
	Reads     []*ReadDef  `json:"reads"`
	// ReadsStateFile says a command of the step reads the state file.
	ReadsStateFile bool         `json:"reads_state_file"`
	Outputs        []StepOutput `json:"outputs"`
	StateUpdate    []UpdateDef  `json:"state_update"`
	SourceSpan     *Span        `json:"source_span,omitempty"`
}

type ForEachDef struct {
	Text     string `json:"text"`
	MaxItems *int   `json:"max_items,omitempty"`
}

type OnFailDef struct {
	Step     string `json:"step"`
	MaxLoops *int   `json:"max_loops,omitempty"`
	Ahead    bool   `json:"ahead"`
}

type BriefDef struct {
	Path string `json:"path"`
	Text string `json:"text"`
}

// RunsDef is the looprail a looprail step runs: its key in
// Definition.Files, and its path as the step writes it.
type RunsDef struct {
	File string `json:"file"`
	Path string `json:"path"`
}

type UntilDef struct {
	Condition string `json:"condition"`
	Text      string `json:"text"`
}

// The roles of a key, which say how the page reads its text.
const (
	roleShell    = "shell"
	roleTemplate = "template"
	rolePath     = "path"
	roleTOML     = "toml"
)

// KeyDef is a key of a step that has no field of its own, as written.
// Content is the text of the file the key names: a script file's.
type KeyDef struct {
	Key     string `json:"key"`
	Role    string `json:"role"`
	Text    string `json:"text"`
	Content string `json:"content,omitempty"`
}

// ReadDef is one thing the step's templates reference, and the keys that
// do.
type ReadDef struct {
	Scope string   `json:"scope"`
	Name  string   `json:"name"`
	Step  string   `json:"step,omitempty"`
	Field string   `json:"field,omitempty"`
	In    []string `json:"in"`
}

type StepOutput struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Schema      any    `json:"schema,omitempty"`
	// Own says the step declares it, rather than its kind or its looprail.
	Own    bool     `json:"own"`
	ReadBy []string `json:"read_by"`
}

type UpdateDef struct {
	Name string `json:"name"`
	How  string `json:"how"`
}

// stepKeys are the keys of a step that fields of StepDef show, which Keys
// leaves out.
var stepKeys = []string{"kind", "description", "needs", "when", "for_each", "on_fail", "max_loops", "agent", "brief", "brief_text", "looprail", "until", "timeout", "outputs", "state_update"}

// pathKeys are the keys of a step that hold a path.
var pathKeys = []string{"cwd", "file"}

// namedTables are the top-level tables that hold one table per name, which
// Tables lists one by one.
var namedTables = []string{"agents", "harnesses", "decision-models", "decision-providers", "mcp-servers", "runtimes"}

// fieldTables are the top-level tables that fields of FileDef show, which
// Tables leaves out.
var fieldTables = []string{"inputs", "outputs", "state", "step", "limits", "agents", "operator"}

// ancestor is a file that runs the one being built, nearest last.
type ancestor struct {
	key string
	f   *spec.File
}

type builder struct {
	base  string
	files map[string]*FileDef
	// sources and limits are, by key, each file's text and its limits
	// resolved against the looprails it runs, which no visit changes.
	sources map[string]*source
	limits  map[string]map[string]int
}

func newBuilder(base string, files map[string]*FileDef) *builder {
	return &builder{base: base, files: files, sources: map[string]*source{}, limits: map[string]map[string]int{}}
}

func newDefinition() *Definition {
	return &Definition{Version: render.Version, Files: map[string]*FileDef{}, Hidden: Hidden}
}

// key is how Definition.Files names the file at path: the path relative to
// base, the folder looprail was started in.
func (b *builder) key(path string) string {
	if filepath.IsAbs(path) {
		if abs, err := filepath.Abs(b.base); err == nil {
			if rel, err := filepath.Rel(abs, path); err == nil {
				path = rel
			}
		}
	}
	return filepath.ToSlash(filepath.Clean(path))
}

// file adds f and every looprail it runs to the document, and gives its
// key. A file is in Files once, however many looprail steps run it. spec
// loads it once for each, with the agents and the decision models of the
// looprail that runs it, so what those decide is merged from every visit:
// the agents it takes from a looprail that runs it, the limits its steps
// count against and its rows of env. finish completes what depends on
// every visit.
func (b *builder) file(f *spec.File, chain []ancestor) string {
	key := b.key(f.Path)
	src, seen := b.sources[key]
	if !seen {
		src = newSource(f)
		b.sources[key] = src
		b.limits[key] = spec.ResolveLimits(f.Limits, f.ChildLimits(), nil)
	}
	fd := &FileDef{Path: filepath.ToSlash(f.Path), Name: f.Name, Description: f.Description, SpecVersion: f.SpecVersion, Format: src.format, Source: src.text}
	chain = append(slices.Clone(chain), ancestor{key: key, f: f})
	children := map[*spec.Step]string{}
	for _, s := range f.Steps {
		if s.Child != nil {
			children[s] = b.file(s.Child, chain)
		}
	}
	fb := &fileBuilder{f: f, src: src, fd: fd, chain: chain, children: children}
	fb.build()
	if prev := b.files[key]; prev != nil {
		prev.merge(fd)
	} else {
		b.files[key] = fd
	}
	return key
}

// finish fills, once every file is in, what a file's FileDef takes from
// every visit of it and of the looprails it runs: its limits, and how many
// rows of env each looprail it runs has.
func (b *builder) finish() {
	for key, fd := range b.files {
		fd.Limits = limitRows(b.limits[key], fd.Steps)
		fd.EnvBelow = nil
		for _, s := range fd.Steps {
			if s.Runs == nil {
				continue
			}
			if n := len(b.files[s.Runs.File].Env); n > 0 {
				fd.EnvBelow = append(fd.EnvBelow, EnvBelow{Step: s.Name, File: s.Runs.File, Names: n})
			}
		}
	}
}

// merge adds to fd what another visit of its file gives it.
func (fd *FileDef) merge(o *FileDef) {
	for i, d := range fd.Steps {
		for _, k := range o.Steps[i].LimitKeys {
			if !slices.Contains(d.LimitKeys, k) {
				d.LimitKeys = append(d.LimitKeys, k)
			}
		}
	}
	for _, a := range o.Agents {
		if !slices.ContainsFunc(fd.Agents, func(x AgentDef) bool { return x.Name == a.Name && x.DefinedIn == a.DefinedIn }) {
			fd.Agents = append(fd.Agents, a)
		}
	}
	slices.SortStableFunc(fd.Agents, func(x, y AgentDef) int { return strings.Compare(x.Name, y.Name) })
	fd.Env = mergeEnv(fd.Env, o.Env, fd.Steps)
}

// source is a file's masked text, the nodes of its walk and the tables
// the masking hid whole.
type source struct {
	format string
	text   string
	nodes  []node
	lines  []string
	hidden [][]string
}

func newSource(f *spec.File) *source {
	src := &source{format: "toml"}
	text := string(f.Data)
	nodes, err := scanTOML(text)
	if strings.EqualFold(filepath.Ext(f.Path), ".json") {
		src.format = "json"
		nodes, err = scanJSON(text)
	}
	ps, known := maskedPlaces()
	scanned := err == nil && known
	if !scanned {
		nodes = nil
	}
	src.text, src.hidden = masked(text, nodes, scanned, ps, secrets(f, ps))
	src.nodes, src.lines = nodes, strings.Split(src.text, "\n")
	return src
}

func (s *source) span(path ...string) *Span {
	if sp, ok := spanOf(s.nodes, path); ok {
		return &sp
	}
	return nil
}

// cut is the masked lines of every node at or under path, in order.
func (s *source) cut(path ...string) string {
	var lines []int
	for _, n := range s.nodes {
		if !hasPrefix(n.path, path) {
			continue
		}
		for l := n.start; l <= n.end; l++ {
			if !slices.Contains(lines, l) {
				lines = append(lines, l)
			}
		}
	}
	slices.Sort(lines)
	out := make([]string, 0, len(lines))
	for _, l := range lines {
		if l <= len(s.lines) {
			out = append(out, s.lines[l-1])
		}
	}
	return strings.Join(out, "\n")
}

// hides tells whether the masking hid the table at path whole.
func (s *source) hides(path ...string) bool {
	return slices.ContainsFunc(s.hidden, func(h []string) bool { return slices.Equal(h, path) })
}

type fileBuilder struct {
	f        *spec.File
	src      *source
	fd       *FileDef
	chain    []ancestor
	children map[*spec.Step]string
	steps    map[string]*StepDef
}

func (b *fileBuilder) build() {
	b.steps = map[string]*StepDef{}
	for i, s := range b.f.Steps {
		d := b.step(s)
		d.Number = i + 1
		b.fd.Steps = append(b.fd.Steps, d)
		b.steps[s.Name] = d
	}
	if b.fd.Steps == nil {
		b.fd.Steps = []*StepDef{}
	}
	b.outputsReadBy()
	b.oneOf()
	b.config()
	b.inputs()
	b.state()
	b.fileOutputs()
	b.agents()
	b.tables()
	b.fd.Env = envRows(b.f, b.chain)
}

func (b *fileBuilder) step(s *spec.Step) *StepDef {
	d := &StepDef{
		Name: s.Name, Kind: s.Kind, Description: s.Description,
		Needs: orEmpty(s.Needs), Gate: spec.IsGate(s.Kind), When: s.When,
		Timeout: s.Timeout, LimitKeys: b.limitKeys(s), Reads: reads(s),
		Outputs: []StepOutput{}, StateUpdate: []UpdateDef{},
		SourceSpan: b.src.span("step", s.Name),
	}
	if s.ForEach != "" {
		d.ForEach = &ForEachDef{Text: s.ForEach, MaxItems: b.maxItems(s.ForEachRef)}
	}
	if s.OnFail != "" {
		d.OnFail = &OnFailDef{Step: s.OnFail, Ahead: s.Ahead}
		if s.MaxLoops != nil {
			n := int(*s.MaxLoops)
			d.OnFail.MaxLoops = &n
		}
	}
	if s.Agent != nil {
		d.Agent = s.Agent.Name
	}
	if s.Brief != "" || s.BriefText != "" {
		d.Brief = &BriefDef{Path: s.Brief, Text: s.BriefText}
	}
	if k, ok := b.children[s]; ok {
		d.Runs = &RunsDef{File: k, Path: s.Looprail}
	}
	if s.Until != nil {
		d.Until = &UntilDef{Condition: untilCondition(s.Until), Text: b.src.cut("step", s.Name, "until")}
	}
	d.Keys = b.keys(s)
	for _, c := range commandsOf(s) {
		if slices.Contains(commandVars(c.text), stateFileEnv) {
			d.ReadsStateFile = true
		}
	}
	for _, name := range sortedNames(s.Out) {
		o := s.Out[name]
		d.Outputs = append(d.Outputs, StepOutput{Name: name, Description: o.Description, Schema: schemaOf(o), Own: s.Outputs[name] != nil, ReadBy: []string{}})
	}
	for _, u := range s.Updates {
		d.StateUpdate = append(d.StateUpdate, UpdateDef{Name: u.State, How: u.Op})
	}
	return d
}

// stateFileEnv names the file a shell step's commands read the run's state
// from, kinds.StateEnv.
const stateFileEnv = spec.ReservedEnvPrefix + "STATE"

func untilCondition(u *spec.WaitUntil) string {
	switch {
	case u.File != nil:
		return spec.UntilFile
	case u.Command != nil:
		return spec.UntilCommand
	case u.Signal != nil:
		return spec.UntilSignal
	}
	return spec.UntilAPI
}

func (b *fileBuilder) limitKeys(s *spec.Step) []string {
	out := []string{}
	add := func(k string) {
		if k != "" && !slices.Contains(out, k) {
			out = append(out, k)
		}
	}
	add(s.LimitKey())
	if s.Agent != nil {
		if a := b.f.NamedAgent(s.Agent.Name); a != nil {
			add(b.f.AgentLimitKey(a))
		}
	}
	for _, k := range s.DecisionLimitKeys() {
		add(k)
	}
	return out
}

// maxItems is the maxItems of the schema of what a for_each references.
func (b *fileBuilder) maxItems(r *tmpl.Ref) *int {
	if r == nil {
		return nil
	}
	var d *spec.Declaration
	p := r.Parts
	switch {
	case p[0] == "steps" && len(p) == 4:
		if s := b.f.Step(p[1]); s != nil {
			d = s.Out[p[3]]
		}
	case p[0] == "inputs" && len(p) == 2:
		for i := range b.f.Static {
			if b.f.Static[i].Name == p[1] {
				d = &b.f.Static[i].Declaration
			}
		}
	case p[0] == spec.StateNamespace && len(p) == 2:
		d = b.f.StateDecl(p[1])
	}
	if d == nil || d.Schema == nil {
		return nil
	}
	n, ok := whole(d.Schema.Table()["maxItems"])
	if !ok {
		return nil
	}
	return &n
}

func whole(v any) (int, bool) {
	switch v := v.(type) {
	case int64:
		return int(v), true
	case int:
		return v, true
	case float64:
		return int(v), v == float64(int(v))
	}
	return 0, false
}

// schemaOf is a declaration's schema as written.
func schemaOf(d *spec.Declaration) any {
	if d == nil || d.Schema == nil {
		return nil
	}
	if b, ok := d.Schema.IsBool(); ok {
		return b
	}
	return d.Schema.Table()
}

// keys lists the step's keys that no field of StepDef shows, in file order.
// A string is given as written; any other value as the lines of the masked
// source that write it.
func (b *fileBuilder) keys(s *spec.Step) []KeyDef {
	out := []KeyDef{}
	var names []string
	for _, n := range b.src.nodes {
		if len(n.path) > 2 && n.path[0] == "step" && n.path[1] == s.Name && !slices.Contains(names, n.path[2]) && !slices.Contains(stepKeys, n.path[2]) {
			names = append(names, n.path[2])
		}
	}
	hidden := b.src.hides("step", s.Name)
	for _, key := range names {
		if key == "run" && !hidden {
			for _, c := range s.Run {
				out = append(out, KeyDef{Key: key, Role: roleShell, Text: c})
			}
			continue
		}
		d := KeyDef{Key: key, Role: roleTOML, Text: b.src.cut("step", s.Name, key)}
		if text, ok := b.str(s, key); ok && !hidden {
			d.Role, d.Text = roleTemplate, text
			if slices.Contains(pathKeys, key) {
				d.Role = rolePath
			}
		}
		if key == "file" {
			d.Content = s.ScriptText
		}
		out = append(out, d)
	}
	return out
}

// str is the text of a step's key when the key holds one string.
func (b *fileBuilder) str(s *spec.Step, key string) (string, bool) {
	var found []node
	for _, n := range b.src.nodes {
		if len(n.path) >= 3 && n.path[0] == "step" && n.path[1] == s.Name && n.path[2] == key {
			found = append(found, n)
		}
	}
	if len(found) != 1 || !found[0].str || len(found[0].path) != 3 {
		return "", false
	}
	return found[0].text, true
}

// reads groups the step's references by what they name, in the order the
// step first references each, with the keys that hold them.
func reads(s *spec.Step) []*ReadDef {
	out := []*ReadDef{}
	for _, fr := range s.FieldRefs() {
		r, ok := readOf(fr.Ref)
		if !ok {
			continue
		}
		in := keyOf(fr.Field)
		i := slices.IndexFunc(out, func(o *ReadDef) bool {
			return o.Scope == r.Scope && o.Name == r.Name && o.Step == r.Step && o.Field == r.Field
		})
		if i < 0 {
			r.In = []string{in}
			out = append(out, r)
			continue
		}
		if !slices.Contains(out[i].In, in) {
			out[i].In = append(out[i].In, in)
		}
	}
	return out
}

func readOf(r tmpl.Ref) (*ReadDef, bool) {
	p := r.Parts
	at := func(i int) string {
		if i < len(p) {
			return p[i]
		}
		return ""
	}
	switch p[0] {
	case "inputs", spec.StateNamespace, "each", spec.EnvNamespace, spec.OutputsNamespace:
		return &ReadDef{Scope: p[0], Name: at(1)}, true
	case "steps":
		d := &ReadDef{Scope: "steps", Step: at(1), Field: at(2)}
		if d.Field == "outputs" {
			d.Name = at(3)
		}
		return d, true
	}
	return nil, false
}

// keyOf names the key of a step a field of FieldRefs is under: its first
// part, or for until the condition, and for until.api its field.
func keyOf(field string) string {
	parts := fieldParts(field)
	n := 1
	if parts[0] == "until" {
		n = 2
		if len(parts) > 1 && parts[1] == "api" {
			n = 3
		}
	}
	return strings.Join(parts[:min(n, len(parts))], ".")
}

// fieldParts splits a field as errors write it, such as
// until.api.headers."X-Key" or run[0], into its names, its indexes left
// out.
func fieldParts(field string) []string {
	var parts []string
	var b strings.Builder
	quoted := false
	for i := 0; i < len(field); i++ {
		c := field[i]
		switch {
		case c == '"':
			quoted = !quoted
		case quoted && c == '\\' && i+1 < len(field):
			i++
			b.WriteByte(field[i])
		case quoted:
			b.WriteByte(c)
		case c == '.':
			parts = append(parts, b.String())
			b.Reset()
		case c == '[':
			for i < len(field) && field[i] != ']' {
				i++
			}
		default:
			b.WriteByte(c)
		}
	}
	return append(parts, b.String())
}

// outputsReadBy fills each step output's ReadBy from the steps that
// reference it, or all of the step's outputs.
func (b *fileBuilder) outputsReadBy() {
	for _, reader := range b.fd.Steps {
		for _, r := range reader.Reads {
			src := b.steps[r.Step]
			if r.Scope != "steps" || r.Field != "outputs" || src == nil {
				continue
			}
			for i := range src.Outputs {
				o := &src.Outputs[i]
				if (r.Name == "" || r.Name == o.Name) && !slices.Contains(o.ReadBy, reader.Name) {
					o.ReadBy = append(o.ReadBy, reader.Name)
				}
			}
		}
	}
}

// oneOf finds the steps whose when is one reference == one constant, and
// names, for each, the others that compare the same reference with
// another constant.
func (b *fileBuilder) oneOf() {
	type test struct {
		ref string
		lit any
	}
	tests := map[string]test{}
	for _, s := range b.f.Steps {
		e, ok := s.WhenExpr.(tmpl.Binary)
		if !ok || e.Op != "==" {
			continue
		}
		ref, isRef := e.L.(tmpl.RefExpr)
		lit, isLit := e.R.(tmpl.Lit)
		if !isRef || !isLit {
			ref, isRef = e.R.(tmpl.RefExpr)
			lit, isLit = e.L.(tmpl.Lit)
		}
		if isRef && isLit {
			tests[s.Name] = test{ref: ref.Ref.String(), lit: lit.Value}
		}
	}
	for _, s := range b.f.Steps {
		t, ok := tests[s.Name]
		if !ok {
			continue
		}
		for _, o := range b.f.Steps {
			if ot, ok := tests[o.Name]; ok && o != s && ot.ref == t.ref && !tmpl.Equal(ot.lit, t.lit) {
				b.steps[s.Name].OneOf = append(b.steps[s.Name].OneOf, o.Name)
			}
		}
	}
}

// readers names, in file order, the steps that read what match says.
func (b *fileBuilder) readers(match func(*ReadDef) bool) []string {
	out := []string{}
	for _, d := range b.fd.Steps {
		if slices.ContainsFunc(d.Reads, match) {
			out = append(out, d.Name)
		}
	}
	return out
}

func (b *fileBuilder) config() {
	v := reflect.ValueOf(b.f.Config)
	for i := range v.NumField() {
		key, _, _ := strings.Cut(v.Type().Field(i).Tag.Get("toml"), ",")
		if key == "" || key == "-" || key == "tmpdirs" || v.Field(i).IsZero() {
			continue
		}
		b.fd.Config = append(b.fd.Config, ConfigDef{Key: key, Value: v.Field(i).Interface()})
	}
	b.fd.Tmpdirs = sortedNames(b.f.Config.Tmpdirs)
}

func (b *fileBuilder) inputs() {
	readBy := func(name string) []string {
		return b.readers(func(r *ReadDef) bool { return r.Scope == "inputs" && r.Name == name })
	}
	for _, in := range b.f.Static {
		b.fd.Inputs = append(b.fd.Inputs, InputDef{
			Name: in.Name, Group: "static", Description: in.Description, Schema: schemaOf(&in.Declaration),
			SourceSpan: b.src.span("inputs", "static", in.Name), Default: in.Default, ReadBy: readBy(in.Name),
		})
	}
	for _, d := range b.f.Derived {
		b.fd.Inputs = append(b.fd.Inputs, InputDef{
			Name: d.Name, Group: "derived", Value: d.Value,
			SourceSpan: b.src.span("inputs", "derived", d.Name), ReadBy: readBy(d.Name),
		})
	}
}

func (b *fileBuilder) state() {
	fileReaders := []string{}
	for _, d := range b.fd.Steps {
		if d.ReadsStateFile {
			fileReaders = append(fileReaders, d.Name)
		}
	}
	for _, st := range b.f.State {
		d := StateDef{
			Name: st.Name, Description: st.Description, Schema: schemaOf(&st.Declaration), Default: st.Default,
			SourceSpan: b.src.span(spec.StateNamespace, st.Name),
			SetBy:      b.updaters(st.Name, spec.StateSet), AppendedBy: b.updaters(st.Name, spec.StateAppend),
			ReadBy:     b.readers(func(r *ReadDef) bool { return r.Scope == spec.StateNamespace && r.Name == st.Name }),
			FileReadBy: fileReaders, Outputs: []string{},
		}
		for _, o := range b.f.Outputs {
			if len(o.Ref.Parts) == 2 && o.Ref.Parts[0] == spec.StateNamespace && o.Ref.Parts[1] == st.Name {
				d.Outputs = append(d.Outputs, o.Name)
			}
		}
		b.fd.State = append(b.fd.State, d)
	}
}

func (b *fileBuilder) updaters(name, op string) []string {
	out := []string{}
	for _, s := range b.f.Steps {
		if slices.ContainsFunc(s.Updates, func(u spec.StateUpdate) bool { return u.State == name && u.Op == op }) {
			out = append(out, s.Name)
		}
	}
	return out
}

func (b *fileBuilder) fileOutputs() {
	for _, o := range b.f.Outputs {
		b.fd.Outputs = append(b.fd.Outputs, OutputDef{Name: o.Name, Description: o.Description, From: o.From, SourceSpan: b.src.span("outputs", o.Name)})
	}
}

// limitRows lists the limits of a file: each key its limits, resolved
// against the looprails it runs, cap, and each its steps count against that
// nothing caps, with a MaxParallel of 0.
func limitRows(resolved map[string]int, steps []*StepDef) []LimitDef {
	keys := slices.Collect(maps.Keys(resolved))
	for _, d := range steps {
		for _, k := range d.LimitKeys {
			if !slices.Contains(keys, k) {
				keys = append(keys, k)
			}
		}
	}
	slices.Sort(keys)
	var out []LimitDef
	for _, key := range keys {
		l := LimitDef{Key: key, MaxParallel: resolved[key], Steps: []string{}}
		for _, d := range steps {
			if slices.Contains(d.LimitKeys, key) {
				l.Steps = append(l.Steps, d.Name)
			}
		}
		out = append(out, l)
	}
	return out
}

// agents lists the file's named agents, and those of the looprails that
// run it that its steps name.
func (b *fileBuilder) agents() {
	found := maps.Clone(b.f.NamedAgents)
	definedIn := map[string]string{}
	for _, s := range b.f.Steps {
		if s.Agent == nil || found[s.Agent.Name] != nil {
			continue
		}
		for i := len(b.chain) - 2; i >= 0; i-- {
			if a := b.chain[i].f.NamedAgents[s.Agent.Name]; a != nil {
				found[s.Agent.Name], definedIn[s.Agent.Name] = a, b.chain[i].key
				break
			}
		}
	}
	operator := ""
	if op := b.f.Operator; op != nil {
		if op.Agent != nil {
			operator = op.Agent.Name
		}
		b.fd.Operator = &OperatorDef{Agent: operator, SourceSpan: b.src.span("operator")}
		if op.Brief != "" || op.BriefText != "" {
			b.fd.Operator.Brief = &BriefDef{Path: op.Brief, Text: op.BriefText}
		}
	}
	for _, name := range sortedNames(found) {
		a := found[name]
		d := AgentDef{Name: name, Lifetime: a.Lifetime, LLM: []LLMDef{}, Steps: []string{}, Operator: name == operator, DefinedIn: definedIn[name]}
		for _, l := range a.LLM {
			d.LLM = append(d.LLM, LLMDef{Provider: l.Provider, Model: l.Model, Command: l.Command, Config: l.Config})
		}
		for _, s := range b.f.Steps {
			if s.Agent != nil && s.Agent.Name == name {
				d.Steps = append(d.Steps, s.Name)
			}
		}
		b.fd.Agents = append(b.fd.Agents, d)
	}
}

// tables lists, in file order, each table that no field of FileDef shows,
// with its lines.
func (b *fileBuilder) tables() {
	var names [][]string
	for _, n := range b.src.nodes {
		if len(n.path) == 0 || slices.Contains(fieldTables, n.path[0]) {
			continue
		}
		path := n.path[:1]
		if slices.Contains(namedTables, n.path[0]) {
			if len(n.path) < 2 {
				continue
			}
			path = n.path[:2]
		}
		if !slices.ContainsFunc(names, func(p []string) bool { return slices.Equal(p, path) }) {
			names = append(names, path)
		}
	}
	for _, path := range names {
		parts := []string{path[0]}
		if len(path) > 1 {
			parts = append(parts, tmpl.QuoteName(path[1]))
		}
		b.fd.Tables = append(b.fd.Tables, TableDef{Name: strings.Join(parts, "."), SourceSpan: *b.src.span(path...)})
	}
	slices.SortStableFunc(b.fd.Tables, func(x, y TableDef) int { return x.SourceSpan.Start - y.SourceSpan.Start })
}

func orEmpty(list []string) []string {
	if list == nil {
		return []string{}
	}
	return list
}

func sortedNames[V any](m map[string]V) []string {
	return slices.Sorted(maps.Keys(m))
}
