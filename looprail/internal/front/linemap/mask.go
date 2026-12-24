package linemap

import (
	"reflect"
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// Hidden stands for every value the page does not show: an environment
// value or a secret.
const Hidden = "‹hidden›"

// hiddenLine stands for each line of a table whose secret the walk of the
// text could not find.
const hiddenLine = "# " + Hidden

// places says, for each key of the format that is named like an
// environment value or a secret, whether the page masks its values. A key
// is written as its table and its name: step for a step, step.until.api
// for a wait's until.api, mcp-servers for a server, mcp-servers.auth.client
// for its client and decision-providers for a provider. The masking reads
// nothing else: a key marked true is masked in every table placeTables
// finds of its kind, read from the field of the same toml tag.
var places = map[string]bool{
	"step.env":                       true,
	"step.headers":                   true,
	"step.until.api.headers":         true,
	"mcp-servers.headers":            true,
	"mcp-servers.auth.client.secret": true,
	// auth_env is the name of a variable, never its value.
	"decision-providers.auth_env": false,
}

// placeTable is a table of the format that holds keys of places: its name
// as places writes it, the Go type spec decodes it into, and each one of a
// file, with its path in the file's text.
type placeTable struct {
	name string
	typ  reflect.Type
	each func(f *spec.File, yield func(path []string, v any))
}

var placeTables = []placeTable{
	{"step", reflect.TypeFor[spec.Step](), func(f *spec.File, yield func([]string, any)) {
		for _, s := range f.Steps {
			yield([]string{"step", s.Name}, s)
		}
	}},
	{"step.until.api", reflect.TypeFor[spec.WaitAPI](), func(f *spec.File, yield func([]string, any)) {
		for _, s := range f.Steps {
			if s.Until != nil && s.Until.API != nil {
				yield([]string{"step", s.Name, "until", "api"}, s.Until.API)
			}
		}
	}},
	{"mcp-servers", reflect.TypeFor[spec.MCPServer](), func(f *spec.File, yield func([]string, any)) {
		for _, name := range sortedNames(f.MCPServers) {
			yield([]string{"mcp-servers", name}, f.MCPServers[name])
		}
	}},
	{"mcp-servers.auth.client", reflect.TypeFor[spec.MCPClient](), func(f *spec.File, yield func([]string, any)) {
		for _, name := range sortedNames(f.MCPServers) {
			if a := f.MCPServers[name].Auth; a != nil && a.Client != nil {
				yield([]string{"mcp-servers", name, "auth", "client"}, a.Client)
			}
		}
	}},
	{"decision-providers", reflect.TypeFor[spec.DecisionProvider](), func(f *spec.File, yield func([]string, any)) {
		for _, name := range sortedNames(f.DecisionProviders) {
			yield([]string{"decision-providers", name}, f.DecisionProviders[name])
		}
	}},
}

// place is a key of places the page masks: its table, the field spec
// decodes it into, which holds one string or a map of them, and the field
// that holds it parsed, named as it with a T after, if there is one.
type place struct {
	table  *placeTable
	field  reflect.StructField
	parsed *reflect.StructField
	isMap  bool
}

// pattern is the path of the place in a file's text, with "" for the name
// of the table's own table: step, "", until, api, headers.
func (p place) pattern() []string {
	parts := strings.Split(p.table.name, ".")
	out := append([]string{parts[0], ""}, parts[1:]...)
	return append(out, tomlKey(p.field))
}

func tomlKey(f reflect.StructField) string {
	key, _, _ := strings.Cut(f.Tag.Get("toml"), ",")
	return key
}

// maskedPlaces reads places into the places the page masks. It gives false
// when a key of it names no table or field the builder can read, which
// hides the whole text of every file.
func maskedPlaces() ([]place, bool) {
	var out []place
	for _, key := range sortedNames(places) {
		if !places[key] {
			continue
		}
		p, ok := placeOf(key)
		if !ok {
			return nil, false
		}
		out = append(out, p)
	}
	return out, true
}

// placeOf is the place key names: the table its key is right under, and
// the field of that table's type the key names.
func placeOf(key string) (place, bool) {
	var p place
	for i := range placeTables {
		t := &placeTables[i]
		rest, ok := strings.CutPrefix(key, t.name+".")
		if !ok || strings.Contains(rest, ".") {
			continue
		}
		f, ok := fieldByKey(t.typ, rest)
		if !ok {
			continue
		}
		p = place{table: t, field: f}
		if parsed, ok := t.typ.FieldByName(f.Name + "T"); ok {
			p.parsed = &parsed
		}
	}
	if p.table == nil {
		return p, false
	}
	switch {
	case p.field.Type == reflect.TypeFor[string]():
	case p.field.Type == reflect.TypeFor[map[string]string]():
		p.isMap = true
	default:
		return p, false
	}
	return p, true
}

func fieldByKey(t reflect.Type, key string) (reflect.StructField, bool) {
	for i := range t.NumField() {
		if f := t.Field(i); tomlKey(f) == key {
			return f, true
		}
	}
	return reflect.StructField{}, false
}

// maskedTable is the table whose lines are hidden when a value at path
// cannot be masked, and false when path holds no masked value. rel is how
// much deeper path is than its place: 0 for the place itself, 1 for an
// entry of a map. path is a key of the file with the names of its step,
// server and variable.
func maskedTable(ps []place, path []string) (table []string, rel int, p place, ok bool) {
	for _, p := range ps {
		pat := p.pattern()
		if len(path) < len(pat) || path[0] != pat[0] || !slices.Equal(path[2:len(pat)], pat[2:]) {
			continue
		}
		return path[:2], len(path) - len(pat), p, true
	}
	return nil, 0, place{}, false
}

// secret is one value of a masked place, as spec decoded it. shown says it
// is only placeholders, and so is shown as written.
type secret struct {
	path  []string
	value string
	shown bool
	found int
}

// onlyRefs tells whether a template is only placeholders: it has a
// reference, and nothing but white space beside them.
func onlyRefs(t tmpl.Template) bool {
	refs := false
	for _, seg := range t {
		if seg.Ref != nil {
			refs = true
		} else if strings.TrimSpace(seg.Text) != "" {
			return false
		}
	}
	return refs
}

// secrets lists the values of the file's masked places.
func secrets(f *spec.File, ps []place) []*secret {
	var out []*secret
	for _, p := range ps {
		p.table.each(f, func(path []string, v any) {
			rv := reflect.ValueOf(v).Elem()
			value := rv.FieldByIndex(p.field.Index)
			var parsed reflect.Value
			if p.parsed != nil {
				parsed = rv.FieldByIndex(p.parsed.Index)
			}
			at := append(slices.Clone(path), tomlKey(p.field))
			if !p.isMap {
				if s := value.String(); s != "" {
					out = append(out, &secret{path: at, value: s, shown: onlyRefs(template(parsed, ""))})
				}
				return
			}
			values := value.Interface().(map[string]string)
			for _, name := range sortedNames(values) {
				out = append(out, &secret{path: append(slices.Clone(at), name), value: values[name], shown: onlyRefs(template(parsed, name))})
			}
		})
	}
	return out
}

// template is the parsed value of a place: the template parsed holds, or
// for a map the one of name. It is nil when the place keeps none.
func template(parsed reflect.Value, name string) tmpl.Template {
	if !parsed.IsValid() {
		return nil
	}
	switch v := parsed.Interface().(type) {
	case tmpl.Template:
		return v
	case map[string]tmpl.Template:
		return v[name]
	}
	return nil
}

// masked is a file's text with each masked value's string token replaced
// by the placeholder. A value whose token the walk finds nowhere, or finds
// with another text than spec decoded, hides every line of its table. A
// text the walk cannot read is hidden whole.
func masked(text string, nodes []node, scanned bool, ps []place, values []*secret) (string, [][]string) {
	lines := strings.Split(text, "\n")
	if !scanned {
		for i := range lines {
			lines[i] = hiddenLine
		}
		return strings.Join(lines, "\n"), nil
	}
	var hidden [][]string
	hide := func(table []string) {
		if !slices.ContainsFunc(hidden, func(h []string) bool { return slices.Equal(h, table) }) {
			hidden = append(hidden, table)
		}
	}
	type edit struct{ from, to int }
	var edits []edit
	for _, n := range nodes {
		table, rel, p, ok := maskedTable(ps, n.path)
		if !ok || n.header || p.isMap && rel == 0 && !n.str {
			// A header, or the inline table of a map's entries.
			continue
		}
		i := slices.IndexFunc(values, func(s *secret) bool { return slices.Equal(s.path, n.path) })
		if i < 0 {
			if !n.str || n.text != "" {
				hide(table)
			}
			continue
		}
		s := values[i]
		s.found++
		switch {
		case !n.str || n.text != s.value:
			hide(table)
		case !s.shown:
			edits = append(edits, edit{n.from, n.to})
		}
	}
	for _, s := range values {
		if s.found != 1 {
			hide(s.path[:2])
		}
	}
	slices.SortFunc(edits, func(a, b edit) int { return b.from - a.from })
	for _, e := range edits {
		token := `"` + Hidden + `"` + strings.Repeat("\n", strings.Count(text[e.from:e.to], "\n"))
		text = text[:e.from] + token + text[e.to:]
	}
	lines = strings.Split(text, "\n")
	for _, table := range hidden {
		if span, ok := spanOf(nodes, table); ok {
			for l := span.Start; l <= span.End && l <= len(lines); l++ {
				lines[l-1] = hiddenLine
			}
		}
	}
	return strings.Join(lines, "\n"), hidden
}
