package linemap

import (
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// The groups of the rows of "Environment and secrets", in the order the
// page shows them.
const (
	// groupSet is a variable a step's env sets for its process.
	groupSet = "set"
	// groupRequest is a header of a request, or a server's client secret.
	groupRequest = "request"
	// groupEnvironment is a variable taken from looprail's own environment.
	groupEnvironment = "environment"
	// groupProvided is a variable looprail sets for the steps.
	groupProvided = "provided"
	// groupCommand is a variable only found in a command's text.
	groupCommand = "command"
)

var groups = []string{groupSet, groupRequest, groupEnvironment, groupProvided, groupCommand}

// EnvDef is one row of "Environment and secrets": a variable, a header or a
// secret the file names, where, and which steps get or send it.
type EnvDef struct {
	Group string `json:"group"`
	Name  string `json:"name"`
	// Value is Hidden, or the template as written when it is only
	// placeholders; set and request rows only.
	Value  string   `json:"value,omitempty"`
	Takes  []string `json:"takes,omitempty"`
	At     []EnvAt  `json:"at"`
	UsedBy []string `json:"used_by"`
}

// EnvAt is where a row's name is set or named: a step and its key, or a
// table and its key, of the file File keys when it is another.
type EnvAt struct {
	Step  string `json:"step,omitempty"`
	Table string `json:"table,omitempty"`
	Key   string `json:"key"`
	File  string `json:"file,omitempty"`
}

// command is one shell command of a step, and the key it is under.
type command struct {
	key  string
	text string
}

// commandsOf lists the shell commands of a step: its run, and a wait's
// until.command.
func commandsOf(s *spec.Step) []command {
	var out []command
	for _, c := range s.Run {
		out = append(out, command{key: "run", text: c})
	}
	if s.Until != nil {
		for _, c := range s.Until.Command {
			out = append(out, command{key: "until.command", text: c})
		}
	}
	return out
}

// keyTemplate is a parsed key of a table.
type keyTemplate struct {
	key string
	t   tmpl.Template
}

type envTable struct {
	f     *spec.File
	chain []ancestor
	rows  []*EnvDef
	order map[*spec.Step]int
}

// envRows lists the rows of "Environment and secrets" of a file: what it
// names itself, and none of the looprails that run it or that it runs.
func envRows(f *spec.File, chain []ancestor) []*EnvDef {
	t := &envTable{f: f, chain: chain, order: map[*spec.Step]int{}}
	for i, s := range f.Steps {
		t.order[s] = i
	}
	t.set()
	t.requests()
	t.environment()
	t.provided()
	slices.SortStableFunc(t.rows, func(a, b *EnvDef) int {
		return slices.Index(groups, a.Group) - slices.Index(groups, b.Group)
	})
	for _, r := range t.rows {
		slices.SortStableFunc(r.UsedBy, func(a, b string) int {
			return t.order[f.Step(a)] - t.order[f.Step(b)]
		})
	}
	return t.rows
}

// row is the row of group and name, made when it is the first; for set
// and request, each place has a row of its own.
func (t *envTable) row(group, name string, at EnvAt) *EnvDef {
	if group != groupSet && group != groupRequest {
		for _, r := range t.rows {
			if r.Group == group && r.Name == name {
				if !slices.Contains(r.At, at) {
					r.At = append(r.At, at)
				}
				return r
			}
		}
	}
	r := &EnvDef{Group: group, Name: name, At: []EnvAt{at}, UsedBy: []string{}}
	t.rows = append(t.rows, r)
	return r
}

func (r *EnvDef) use(steps ...string) {
	for _, s := range steps {
		if !slices.Contains(r.UsedBy, s) {
			r.UsedBy = append(r.UsedBy, s)
		}
	}
}

func (t *envTable) set() {
	for _, s := range t.f.Steps {
		for _, name := range sortedNames(s.Env) {
			r := t.row(groupSet, name, EnvAt{Step: s.Name, Key: "env"})
			r.Value = Hidden
			r.use(s.Name)
		}
	}
}

// requestValue fills a request row's value and what its template takes.
func requestValue(r *EnvDef, written string, t tmpl.Template) {
	r.Value = Hidden
	if onlyRefs(t) {
		r.Value = written
	}
	for _, ref := range t.Refs() {
		if !slices.Contains(r.Takes, ref.String()) {
			r.Takes = append(r.Takes, ref.String())
		}
	}
}

func (t *envTable) requests() {
	headers := func(at EnvAt, values map[string]string, parsed map[string]tmpl.Template, steps ...string) {
		for _, name := range sortedNames(values) {
			r := t.row(groupRequest, name, at)
			requestValue(r, values[name], parsed[name])
			r.use(steps...)
		}
	}
	for _, s := range t.f.Steps {
		headers(EnvAt{Step: s.Name, Key: "headers"}, s.Headers, s.HeadersT, s.Name)
		if s.Until != nil && s.Until.API != nil {
			headers(EnvAt{Step: s.Name, Key: "until.api.headers"}, s.Until.API.Headers, s.Until.API.HeadersT, s.Name)
		}
	}
	for _, name := range sortedNames(t.f.MCPServers) {
		srv := t.f.MCPServers[name]
		table := "mcp-servers." + tmpl.QuoteName(name)
		users := t.serverUsers(name)
		headers(EnvAt{Table: table, Key: "headers"}, srv.Headers, srv.HeadersT, users...)
		if c := srv.Auth; c != nil && c.Client != nil && c.Client.Secret != "" {
			key := "auth.client.secret"
			r := t.row(groupRequest, key, EnvAt{Table: table, Key: key})
			requestValue(r, c.Client.Secret, c.Client.SecretT)
			r.use(users...)
		}
	}
}

func (t *envTable) serverUsers(name string) []string {
	var out []string
	for _, s := range t.f.Steps {
		if s.Server == name {
			out = append(out, s.Name)
		}
	}
	return out
}

func (t *envTable) environment() {
	for _, s := range t.f.Steps {
		for _, fr := range s.FieldRefs() {
			if p := fr.Ref.Parts; p[0] == spec.EnvNamespace && len(p) == 2 {
				t.row(groupEnvironment, p[1], EnvAt{Step: s.Name, Key: keyOf(fr.Field)}).use(s.Name)
			}
		}
	}
	for _, name := range sortedNames(t.f.MCPServers) {
		srv := t.f.MCPServers[name]
		table := "mcp-servers." + tmpl.QuoteName(name)
		parsed := []keyTemplate{{"url", srv.URLT}}
		for _, h := range sortedNames(srv.HeadersT) {
			parsed = append(parsed, keyTemplate{"headers", srv.HeadersT[h]})
		}
		if c := srv.Auth; c != nil && c.Client != nil {
			parsed = append(parsed, keyTemplate{"auth.client.id", c.Client.IDT}, keyTemplate{"auth.client.secret", c.Client.SecretT})
		}
		users := t.serverUsers(name)
		for _, p := range parsed {
			for _, ref := range p.t.Refs() {
				if ref.Parts[0] == spec.EnvNamespace && len(ref.Parts) == 2 {
					t.row(groupEnvironment, ref.Parts[1], EnvAt{Table: table, Key: p.key}).use(users...)
				}
			}
		}
	}
	t.authEnv()
}

// authEnv adds the variable each decision provider's key is in: of the
// file's own providers, and of those of a looprail that runs it whose
// decision models its steps use.
func (t *envTable) authEnv() {
	for _, name := range sortedNames(t.f.DecisionProviders) {
		p := t.f.DecisionProviders[name]
		if p.AuthEnv != "" {
			t.row(groupEnvironment, p.AuthEnv, EnvAt{Table: "decision-providers." + tmpl.QuoteName(name), Key: "auth_env"}).use(t.providerUsers(p)...)
		}
	}
	for _, s := range t.f.Steps {
		if s.DecisionModel == nil || s.DecisionModel.Model == nil {
			continue
		}
		for _, l := range s.DecisionModel.Model.LLM {
			p := l.Custom
			if p == nil || p.AuthEnv == "" || t.f.DecisionProviders[p.Name] == p {
				continue
			}
			at := EnvAt{Table: "decision-providers." + tmpl.QuoteName(p.Name), Key: "auth_env", File: t.definedIn(p)}
			t.row(groupEnvironment, p.AuthEnv, at).use(s.Name)
		}
	}
}

func (t *envTable) definedIn(p *spec.DecisionProvider) string {
	for i := len(t.chain) - 1; i >= 0; i-- {
		if t.chain[i].f.DecisionProviders[p.Name] == p {
			return t.chain[i].key
		}
	}
	return ""
}

func (t *envTable) providerUsers(p *spec.DecisionProvider) []string {
	var out []string
	for _, s := range t.f.Steps {
		if s.DecisionModel == nil || s.DecisionModel.Model == nil {
			continue
		}
		if slices.ContainsFunc(s.DecisionModel.Model.LLM, func(l *spec.DecisionLLM) bool { return l.Custom == p }) {
			out = append(out, s.Name)
		}
	}
	return out
}

// provided adds the file's tmpdirs, then each variable its commands read:
// one looprail provides by its prefix, or any other.
func (t *envTable) provided() {
	for _, name := range sortedNames(t.f.Config.Tmpdirs) {
		t.row(groupProvided, name, EnvAt{Table: "config.tmpdirs", Key: name})
	}
	for _, s := range t.f.Steps {
		for _, c := range commandsOf(s) {
			for _, name := range commandVars(c.text) {
				if _, ok := t.f.Config.Tmpdirs[name]; ok {
					continue
				}
				group := groupCommand
				if strings.HasPrefix(name, spec.ReservedEnvPrefix) {
					group = groupProvided
				}
				t.row(group, name, EnvAt{Step: s.Name, Key: c.key}).use(s.Name)
			}
		}
	}
}

// mergeEnv adds to rows those of another visit of their file: a row of a
// name, or for set and request of a place, that rows has takes its places
// and steps, and any other is added. steps are the file's, whose order
// used_by keeps.
func mergeEnv(rows, more []*EnvDef, steps []*StepDef) []*EnvDef {
	for _, m := range more {
		i := slices.IndexFunc(rows, func(r *EnvDef) bool {
			return r.Group == m.Group && r.Name == m.Name && (r.Group != groupSet && r.Group != groupRequest || r.At[0] == m.At[0])
		})
		if i < 0 {
			rows = append(rows, m)
			continue
		}
		for _, at := range m.At {
			if !slices.Contains(rows[i].At, at) {
				rows[i].At = append(rows[i].At, at)
			}
		}
		rows[i].use(m.UsedBy...)
	}
	number := map[string]int{}
	for _, d := range steps {
		number[d.Name] = d.Number
	}
	slices.SortStableFunc(rows, func(a, b *EnvDef) int {
		return slices.Index(groups, a.Group) - slices.Index(groups, b.Group)
	})
	for _, r := range rows {
		slices.SortStableFunc(r.UsedBy, func(a, b string) int { return number[a] - number[b] })
	}
	return rows
}
