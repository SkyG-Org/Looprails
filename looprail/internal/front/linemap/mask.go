package linemap

import (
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
// for its client and decision-providers for a provider.
var places = map[string]bool{
	"step.env":                       true,
	"step.headers":                   true,
	"step.until.api.headers":         true,
	"mcp-servers.headers":            true,
	"mcp-servers.auth.client.secret": true,
	// auth_env is the name of a variable, never its value.
	"decision-providers.auth_env": false,
}

// maskedTable is the table whose lines are hidden when a value at path
// cannot be masked, and false when path holds no masked value. path is a
// key of the file with the names of its step, server and variable.
func maskedTable(path []string) ([]string, bool) {
	switch {
	case len(path) == 4 && path[0] == "step" && places["step."+path[2]]:
		return path[:2], true
	case len(path) == 6 && path[0] == "step" && places["step."+strings.Join(path[2:5], ".")]:
		return path[:2], true
	case len(path) == 4 && path[0] == "mcp-servers" && places["mcp-servers."+path[2]]:
		return path[:2], true
	case len(path) == 5 && path[0] == "mcp-servers" && places["mcp-servers."+strings.Join(path[2:], ".")]:
		return path[:2], true
	}
	return nil, false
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
func secrets(f *spec.File) []*secret {
	var out []*secret
	add := func(path []string, values map[string]string, parsed map[string]tmpl.Template) {
		for _, name := range sortedNames(values) {
			out = append(out, &secret{path: append(slices.Clone(path), name), value: values[name], shown: onlyRefs(parsed[name])})
		}
	}
	for _, s := range f.Steps {
		add([]string{"step", s.Name, "env"}, s.Env, nil)
		add([]string{"step", s.Name, "headers"}, s.Headers, s.HeadersT)
		if s.Until != nil && s.Until.API != nil {
			add([]string{"step", s.Name, "until", "api", "headers"}, s.Until.API.Headers, s.Until.API.HeadersT)
		}
	}
	for _, name := range sortedNames(f.MCPServers) {
		srv := f.MCPServers[name]
		add([]string{"mcp-servers", name, "headers"}, srv.Headers, srv.HeadersT)
		if srv.Auth != nil && srv.Auth.Client != nil && srv.Auth.Client.Secret != "" {
			c := srv.Auth.Client
			out = append(out, &secret{path: []string{"mcp-servers", name, "auth", "client", "secret"}, value: c.Secret, shown: onlyRefs(c.SecretT)})
		}
	}
	return out
}

// masked is a file's text with each masked value's string token replaced
// by the placeholder. A value whose token the walk finds nowhere, or finds
// with another text than spec decoded, hides every line of its table. A
// text the walk cannot read is hidden whole.
func masked(text string, nodes []node, scanned bool, values []*secret) (string, [][]string) {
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
		table, ok := maskedTable(n.path)
		if !ok || n.header {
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
			table, _ := maskedTable(s.path)
			hide(table)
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
