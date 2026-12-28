package install

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strings"

	"github.com/BurntSushi/toml"
	"go.yaml.in/yaml/v3"
)

// matches reports whether every key of want has the same value in have,
// once both are decoded the same way.
func matches(have map[string]any, want map[string]any) bool {
	for k, v := range want {
		if !reflect.DeepEqual(have[k], v) {
			return false
		}
	}
	return true
}

// ConfigFormat is how install reads and writes its entry in one kind of
// harness config file.
type ConfigFormat struct {
	// Merge writes the entry, with its marker when the file holds comments.
	Merge Format
	// Part is the entry in data, as the fields install owns, and false when
	// data has none.
	Part func(data []byte) (map[string]any, bool, error)
	// Want is the fields Merge writes for e.
	Want func(e Entry) map[string]any
	// Marker is the checksum the marker beside the entry names, "" for
	// none, and false when the entry is written in a form that cannot hold
	// the marker, so the manifest holds it. Nil when the file holds no
	// comments, so the manifest always holds it.
	Marker func(data []byte) (string, bool)
}

var (
	mcpServersFormat = ConfigFormat{Merge: MCPServersJSON, Part: jsonPart, Want: mcpWant}
	piMCPFormat      = ConfigFormat{Merge: PiMCPJSON, Part: jsonPart, Want: mcpWant}
	codexFormat      = ConfigFormat{Merge: CodexTOML, Part: codexPart, Want: mcpWant, Marker: codexMarker}
	gooseFormat      = ConfigFormat{Merge: GooseYAML, Part: goosePart, Want: gooseWant, Marker: gooseMarker}
	openCodeFormat   = ConfigFormat{Merge: OpenCodeJSONC, Part: openCodePart, Want: openCodeWant}
)

// mcpWant is the fields of an MCP entry install owns: the command and its
// arguments. Every other key, such as env or pi's exposure, is the user's.
func mcpWant(e Entry) map[string]any {
	return map[string]any{"command": e.Command, "args": stringsAny(e.Args)}
}

// pick is the keys of want's from have.
func pick(have map[string]any, want map[string]any) map[string]any {
	out := map[string]any{}
	for k := range want {
		out[k] = have[k]
	}
	return out
}

func jsonPart(data []byte) (map[string]any, bool, error) {
	top, err := parseObject(data)
	if err != nil {
		return nil, false, err
	}
	servers, err := top.child("mcpServers")
	if err != nil {
		return nil, false, err
	}
	raw, ok := servers.get(ServerName)
	if !ok || string(raw) == "null" {
		return nil, false, nil
	}
	entry, err := parseObject(raw)
	if err != nil {
		return nil, false, fmt.Errorf("mcpServers.%s is not a JSON object", ServerName)
	}
	return pick(entry.decode(), mcpWant(Entry{})), true, nil
}

func codexPart(data []byte) (map[string]any, bool, error) {
	have, found, err := codexEntry(bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n")))
	if err != nil || !found {
		return nil, false, err
	}
	return pick(have, mcpWant(Entry{})), true, nil
}

// codexMarker is the marker among the lines of the [mcp_servers.looprail]
// table, and false when the entry is not written as that table, such as an
// inline table or dotted keys, which hold no marker.
func codexMarker(data []byte) (string, bool) {
	lines := strings.Split(string(data), "\n")
	for i, l := range lines {
		if !codexHeader.MatchString(strings.TrimSuffix(l, "\r")) {
			continue
		}
		for _, l := range lines[i+1:] {
			if tomlHeader.MatchString(l) {
				break
			}
			if m := markerLine().FindStringSubmatch(l); m != nil {
				return m[1], true
			}
		}
		return "", true
	}
	return "", false
}

func stringsAny(ss []string) []any {
	out := make([]any, len(ss))
	for i, s := range ss {
		out[i] = s
	}
	return out
}

// MCPServersJSON is the "mcpServers" object that Claude Code (.mcp.json,
// ~/.claude.json) reads. Every other key keeps its place and value; the
// file is written with two-space indents.
func MCPServersJSON(old []byte, e Entry) ([]byte, error) {
	return mcpServersJSON(old, e, nil)
}

// PiMCPJSON is pi's mcp.json (.pi/mcp.json, ~/.pi/agent/mcp.json): the
// same "mcpServers" object, with the tools declared to the model
// ("exposure": "direct") unless the entry already sets an exposure.
func PiMCPJSON(old []byte, e Entry) ([]byte, error) {
	return mcpServersJSON(old, e, map[string]any{"exposure": "direct"})
}

// mcpServersJSON merges the entry, and each key of defaults the entry does
// not have yet.
func mcpServersJSON(old []byte, e Entry, defaults map[string]any) ([]byte, error) {
	top, err := parseObject(old)
	if err != nil {
		return nil, err
	}
	servers, err := top.child("mcpServers")
	if err != nil {
		return nil, err
	}
	entry, err := servers.child(ServerName)
	if err != nil {
		entry = object{}
	}
	have := entry.decode()
	want := map[string]any{"command": e.Command, "args": stringsAny(e.Args)}
	for _, k := range slices.Sorted(maps.Keys(defaults)) {
		if _, ok := have[k]; !ok {
			want[k] = defaults[k]
		}
	}
	if matches(have, want) {
		return old, nil
	}
	entry = entry.set("command", e.Command).set("args", e.Args)
	for _, k := range slices.Sorted(maps.Keys(defaults)) {
		if _, ok := have[k]; !ok {
			entry = entry.set(k, defaults[k])
		}
	}
	servers = servers.set(ServerName, json.RawMessage(entry.marshal()))
	top = top.set("mcpServers", json.RawMessage(servers.marshal()))
	var out bytes.Buffer
	if err := json.Indent(&out, top.marshal(), "", "  "); err != nil {
		return nil, err
	}
	out.WriteByte('\n')
	return out.Bytes(), nil
}

type member struct {
	key string
	val json.RawMessage
}

// object is a JSON object that keeps its keys in order.
type object []member

func parseObject(b []byte) (object, error) {
	if len(bytes.TrimSpace(b)) == 0 {
		return object{}, nil
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	if tok, err := dec.Token(); err != nil || tok != json.Delim('{') {
		return nil, errors.New("it is not a JSON object")
	}
	var o object
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return nil, fmt.Errorf("it is not valid JSON: %w", err)
		}
		var val json.RawMessage
		if err := dec.Decode(&val); err != nil {
			return nil, fmt.Errorf("it is not valid JSON: %w", err)
		}
		o = append(o, member{key: tok.(string), val: val})
	}
	if _, err := dec.Token(); err != nil {
		return nil, fmt.Errorf("it is not valid JSON: %w", err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errors.New("it is not valid JSON: it goes on after the object")
	}
	return o, nil
}

// child is the object under key, empty when the key is missing or null.
func (o object) child(key string) (object, error) {
	for _, m := range o {
		if m.key != key {
			continue
		}
		if string(m.val) == "null" {
			return object{}, nil
		}
		c, err := parseObject(m.val)
		if err != nil {
			return nil, fmt.Errorf("%q is not a JSON object", key)
		}
		return c, nil
	}
	return object{}, nil
}

func (o object) decode() map[string]any {
	out := map[string]any{}
	for _, m := range o {
		var v any
		if json.Unmarshal(m.val, &v) == nil {
			out[m.key] = v
		}
	}
	return out
}

func (o object) set(key string, v any) object {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
	val := json.RawMessage(bytes.TrimSpace(buf.Bytes()))
	for i, m := range o {
		if m.key == key {
			o[i].val = val
			return o
		}
	}
	return append(o, member{key: key, val: val})
}

func (o object) del(key string) object {
	out := make(object, 0, len(o))
	for _, m := range o {
		if m.key != key {
			out = append(out, m)
		}
	}
	return out
}

func (o object) marshal() []byte {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, m := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, _ := json.Marshal(m.key)
		b.Write(k)
		b.WriteByte(':')
		b.Write(m.val)
	}
	b.WriteByte('}')
	return b.Bytes()
}

var codexHeader = regexp.MustCompile(`^\s*\[\s*mcp_servers\s*\.\s*(looprail|"looprail"|'looprail')\s*\]\s*(#.*)?$`)
var tomlHeader = regexp.MustCompile(`^\s*\[`)
var codexOwnKey = regexp.MustCompile(`^\s*(command|args)\s*=`)

// keepLineEnding runs format on old with its CRLF line ends made LF, and
// gives the result old's line end: CRLF when its first line ends so.
func keepLineEnding(old []byte, e Entry, format Format) ([]byte, error) {
	lf := bytes.ReplaceAll(old, []byte("\r\n"), []byte("\n"))
	out, err := format(lf, e)
	if err != nil {
		return nil, err
	}
	if bytes.Equal(out, lf) {
		return old, nil
	}
	if i := bytes.IndexByte(old, '\n'); i > 0 && old[i-1] == '\r' {
		out = bytes.ReplaceAll(out, []byte("\n"), []byte("\r\n"))
	}
	return out, nil
}

// CodexTOML is Codex's [mcp_servers.<name>] table in config.toml. The file
// is edited as text, so its comments, layout and line ends stay: a missing
// table is added at the end, and an existing one has its command and args
// lines replaced.
func CodexTOML(old []byte, e Entry) ([]byte, error) {
	return keepLineEnding(old, e, codexTOML)
}

func codexTOML(old []byte, e Entry) ([]byte, error) {
	want := map[string]any{"command": e.Command, "args": stringsAny(e.Args)}
	sum := checksumOf(mcpWant(e))
	have, found, err := codexEntry(old)
	if err != nil {
		return nil, err
	}
	if marker, table := codexMarker(old); found && matches(have, want) && (marker == sum || !table) {
		return old, nil
	}
	own := []string{markerText("config.toml", sum), "command = " + tomlString(e.Command), "args = " + tomlArray(e.Args)}
	var out string
	if !found {
		out = string(old)
		if out != "" && !strings.HasSuffix(out, "\n") {
			out += "\n"
		}
		if out != "" {
			out += "\n"
		}
		out += "[mcp_servers." + ServerName + "]\n" + strings.Join(own, "\n") + "\n"
	} else {
		lines := strings.Split(string(old), "\n")
		at := -1
		for i, l := range lines {
			if codexHeader.MatchString(l) {
				at = i
				break
			}
		}
		if at < 0 {
			return nil, fmt.Errorf("mcp_servers.%s is not written as a [mcp_servers.%s] table, so it cannot be updated here: change its command to %s and its args to %s by hand", ServerName, ServerName, tomlString(e.Command), tomlArray(e.Args))
		}
		kept := append([]string{}, lines[:at+1]...)
		kept = append(kept, own...)
		i := at + 1
		for ; i < len(lines) && !tomlHeader.MatchString(lines[i]); i++ {
			if !codexOwnKey.MatchString(lines[i]) && !markerLine().MatchString(lines[i]) {
				kept = append(kept, lines[i])
			}
		}
		out = strings.Join(append(kept, lines[i:]...), "\n")
	}
	have, found, err = codexEntry([]byte(out))
	if err != nil || !found || !matches(have, want) {
		return nil, fmt.Errorf("its [mcp_servers.%s] table could not be updated as text: set its command to %s and its args to %s by hand", ServerName, tomlString(e.Command), tomlArray(e.Args))
	}
	return []byte(out), nil
}

func codexEntry(b []byte) (map[string]any, bool, error) {
	var doc map[string]any
	if _, err := toml.Decode(string(b), &doc); err != nil {
		return nil, false, fmt.Errorf("it is not valid TOML: %w", err)
	}
	servers, ok := doc["mcp_servers"].(map[string]any)
	if !ok {
		return nil, false, nil
	}
	entry, ok := servers[ServerName].(map[string]any)
	return entry, ok, nil
}

func tomlString(s string) string {
	var b strings.Builder
	b.WriteByte('"')
	for _, r := range s {
		switch {
		case r == '"' || r == '\\':
			b.WriteByte('\\')
			b.WriteRune(r)
		case r < 0x20 || r == 0x7f:
			fmt.Fprintf(&b, `\u%04X`, r)
		default:
			b.WriteRune(r)
		}
	}
	b.WriteByte('"')
	return b.String()
}

func tomlArray(ss []string) string {
	parts := make([]string, len(ss))
	for i, s := range ss {
		parts[i] = tomlString(s)
	}
	return "[" + strings.Join(parts, ", ") + "]"
}

// gooseDefaults are the keys of goose's entry that the user may change:
// install sets them only when the entry does not have them.
var gooseDefaults = map[string]any{"enabled": true, "timeout": 300}

// GooseYAML is goose's extensions map in config.yaml. Comments, line ends,
// every other key and the entry's enabled and timeout stay; the file is
// written with two-space indents.
func GooseYAML(old []byte, e Entry) ([]byte, error) {
	return keepLineEnding(old, e, gooseYAML)
}

// gooseWant is the fields of goose's entry install owns; enabled and timeout
// are the user's once set.
func gooseWant(e Entry) map[string]any {
	return map[string]any{
		"type":        "stdio",
		"name":        ServerName,
		"description": description,
		"cmd":         e.Command,
		"args":        stringsAny(e.Args),
	}
}

// gooseKey is the key node of the extensions.looprail entry in data, nil
// when it has none.
func gooseKey(data []byte) (*yaml.Node, *yaml.Node, error) {
	var doc yaml.Node
	if err := yaml.Unmarshal(data, &doc); err != nil {
		return nil, nil, fmt.Errorf("it is not valid YAML: %w", err)
	}
	if len(doc.Content) == 0 || doc.Content[0].Kind != yaml.MappingNode {
		return nil, nil, nil
	}
	_, ext := findKey(doc.Content[0], "extensions")
	if ext == nil || ext.Kind != yaml.MappingNode {
		return nil, nil, nil
	}
	k, v := findKey(ext, ServerName)
	return k, v, nil
}

func findKey(m *yaml.Node, key string) (*yaml.Node, *yaml.Node) {
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			return m.Content[i], m.Content[i+1]
		}
	}
	return nil, nil
}

func goosePart(data []byte) (map[string]any, bool, error) {
	k, v, err := gooseKey(data)
	if err != nil || k == nil || v.Kind != yaml.MappingNode {
		return nil, false, err
	}
	var have map[string]any
	if err := v.Decode(&have); err != nil {
		return nil, false, err
	}
	return pick(have, gooseWant(Entry{})), true, nil
}

func gooseMarker(data []byte) (string, bool) {
	k, _, err := gooseKey(data)
	if err != nil || k == nil {
		return "", true
	}
	return readMarker([]byte(k.HeadComment)), true
}

// setMarker puts the marker line in the comment above n, in place of any
// marker it had.
func setMarker(n *yaml.Node, line string) {
	var keep []string
	for _, l := range strings.Split(n.HeadComment, "\n") {
		if l != "" && !markerLine().MatchString(l) {
			keep = append(keep, l)
		}
	}
	n.HeadComment = strings.Join(append(keep, line), "\n")
}

func gooseYAML(old []byte, e Entry) ([]byte, error) {
	head, bare, err := onlyComments(old)
	if err != nil {
		return nil, err
	}
	var doc yaml.Node
	if !bare {
		if err := yaml.Unmarshal(old, &doc); err != nil {
			return nil, fmt.Errorf("it is not valid YAML: %w", err)
		}
	}
	if doc.Kind == 0 {
		doc = yaml.Node{Kind: yaml.DocumentNode, Content: []*yaml.Node{{Kind: yaml.MappingNode, Tag: "!!map"}}}
	}
	out, err := gooseDoc(old, &doc, e)
	if err != nil || !bare || head == "" {
		return out, err
	}
	// yaml.v3 would move a comment-only file's comments and drop its ---,
	// so they are kept as text above the new mapping.
	return append([]byte(head+"\n"), out...), nil
}

func gooseDoc(old []byte, doc *yaml.Node, e Entry) ([]byte, error) {
	root := doc.Content[0]
	if isNull(root) {
		*root = yaml.Node{Kind: yaml.MappingNode, Tag: "!!map", HeadComment: root.HeadComment, FootComment: root.FootComment}
	}
	if root.Kind != yaml.MappingNode {
		return nil, errors.New("it is not a YAML mapping")
	}
	ext := mapValue(root, "extensions")
	if ext.Kind != yaml.MappingNode {
		return nil, errors.New("its extensions is not a mapping")
	}
	entry := mapValue(ext, ServerName)
	if entry.Kind != yaml.MappingNode {
		*entry = yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
	}
	key, _ := findKey(ext, ServerName)
	sum := checksumOf(gooseWant(e))
	var have map[string]any
	entry.Decode(&have)
	want := gooseWant(e)
	for k, v := range gooseDefaults {
		if have[k] == nil {
			want[k] = v
		}
	}
	if matches(have, want) && readMarker([]byte(key.HeadComment)) == sum {
		return old, nil
	}
	setMarker(key, markerText("config.yaml", sum))
	for _, k := range []string{"enabled", "type", "name", "description", "cmd", "args", "timeout"} {
		v, ok := want[k]
		if !ok {
			continue
		}
		if k == "args" {
			v = e.Args
		}
		var n yaml.Node
		if err := n.Encode(v); err != nil {
			return nil, err
		}
		*mapValue(entry, k) = n
	}
	var out bytes.Buffer
	enc := yaml.NewEncoder(&out)
	enc.SetIndent(2)
	if err := enc.Encode(doc); err != nil {
		return nil, err
	}
	if err := enc.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// onlyComments says whether a YAML file holds nothing but comments, blank
// lines and one --- marker, and is then its text without the blank lines at
// its ends.
func onlyComments(b []byte) (string, bool, error) {
	text := strings.TrimLeft(strings.TrimRight(string(b), " \t\n"), "\n")
	markers := 0
	for _, l := range strings.Split(text, "\n") {
		switch t := strings.TrimSpace(l); {
		case t == "" || strings.HasPrefix(t, "#"):
		case strings.TrimRight(l, " \t") == "---" || strings.HasPrefix(l, "--- #"):
			markers++
		default:
			return "", false, nil
		}
	}
	if markers > 1 {
		return "", false, errors.New("it holds more than one YAML document, so goose would not read an extension added after them")
	}
	return text, true, nil
}

func isNull(n *yaml.Node) bool {
	return n.Kind == yaml.ScalarNode && n.Tag == "!!null"
}

// mapValue is the value node under key in the mapping m, added as an empty
// mapping when the key is missing and made one when it is null.
func mapValue(m *yaml.Node, key string) *yaml.Node {
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			v := m.Content[i+1]
			if isNull(v) {
				*v = yaml.Node{Kind: yaml.MappingNode, Tag: "!!map", LineComment: v.LineComment}
			}
			return v
		}
	}
	v := &yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
	m.Content = append(m.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, v)
	return v
}

// OpenCodeJSONC is OpenCode V2's "mcp.servers.looprail" object in
// opencode.json(c). Comments, trailing commas, line ends, $schema, every
// other key and user-owned keys on looprail's entry stay.
func OpenCodeJSONC(old []byte, e Entry) ([]byte, error) {
	return keepLineEnding(old, e, openCodeJSONC)
}

// openCodeCommand is the command OpenCode runs: the program, then its
// arguments, in one array.
func openCodeCommand(e Entry) []string {
	return append([]string{e.Command}, e.Args...)
}

func openCodeWant(e Entry) map[string]any {
	return map[string]any{
		"type":    "local",
		"command": stringsAny(openCodeCommand(e)),
	}
}

func openCodePart(data []byte) (map[string]any, bool, error) {
	root, commentOnly, err := parseJSONCObject(data)
	if err != nil || commentOnly {
		return nil, false, err
	}
	mcpM, ok := root.find("mcp")
	if !ok || isJSONCNull(data, mcpM.val) {
		return nil, false, nil
	}
	if mcpM.val.kind != '{' {
		return nil, false, errors.New(`"mcp" is not a JSON object`)
	}
	srvM, ok := mcpM.val.find("servers")
	if !ok || isJSONCNull(data, srvM.val) {
		return nil, false, nil
	}
	if srvM.val.kind != '{' {
		return nil, false, errors.New("mcp.servers is not a JSON object")
	}
	lrM, ok := srvM.val.find(ServerName)
	if !ok || isJSONCNull(data, lrM.val) {
		return nil, false, nil
	}
	if lrM.val.kind != '{' {
		return nil, false, fmt.Errorf("mcp.servers.%s is not a JSON object", ServerName)
	}
	have, err := decodeJSONCObject(data[lrM.val.start:lrM.val.end])
	if err != nil {
		return nil, false, err
	}
	return pick(have, openCodeWant(Entry{})), true, nil
}

func openCodeJSONC(old []byte, e Entry) ([]byte, error) {
	cmd := openCodeCommand(e)
	want := openCodeWant(e)

	root, commentOnly, err := parseJSONCObject(old)
	if err != nil {
		return nil, err
	}
	if commentOnly {
		fresh := formatNewOpenCode(cmd)
		if len(bytes.TrimSpace(old)) == 0 {
			return fresh, nil
		}
		out := string(old)
		if !strings.HasSuffix(out, "\n") {
			out += "\n"
		}
		return append([]byte(out), fresh...), nil
	}

	indent := detectJSONCIndent(old)
	var edits []textEdit
	mcpM, hasMCP := root.find("mcp")
	switch {
	case !hasMCP:
		val := formatOpenCodeTree("mcp", cmd, memberIndent(old, root, indent), indent, isSingleLineObj(old, root))
		edits = insertIntoJSONC(old, root, []jsoncKV{{key: "mcp", val: val}}, indent)
	case isJSONCNull(old, mcpM.val):
		val := formatOpenCodeTree("mcp", cmd, lineIndent(old, mcpM.keyStart), indent, isSingleLineObj(old, root))
		edits = []textEdit{{start: mcpM.valStart, end: mcpM.valEnd, text: val}}
	case mcpM.val.kind != '{':
		return nil, errors.New(`"mcp" is not a JSON object`)
	default:
		srvM, hasSrv := mcpM.val.find("servers")
		switch {
		case !hasSrv:
			val := formatOpenCodeTree("servers", cmd, memberIndent(old, mcpM.val, indent), indent, isSingleLineObj(old, mcpM.val))
			edits = insertIntoJSONC(old, mcpM.val, []jsoncKV{{key: "servers", val: val}}, indent)
		case isJSONCNull(old, srvM.val):
			val := formatOpenCodeTree("servers", cmd, lineIndent(old, srvM.keyStart), indent, isSingleLineObj(old, mcpM.val))
			edits = []textEdit{{start: srvM.valStart, end: srvM.valEnd, text: val}}
		case srvM.val.kind != '{':
			return nil, errors.New("mcp.servers is not a JSON object")
		default:
			lrM, hasLR := srvM.val.find(ServerName)
			switch {
			case !hasLR:
				val := formatOpenCodeTree(ServerName, cmd, memberIndent(old, srvM.val, indent), indent, isSingleLineObj(old, srvM.val))
				edits = insertIntoJSONC(old, srvM.val, []jsoncKV{{key: ServerName, val: val}}, indent)
			case isJSONCNull(old, lrM.val):
				val := formatOpenCodeTree(ServerName, cmd, lineIndent(old, lrM.keyStart), indent, isSingleLineObj(old, srvM.val))
				edits = []textEdit{{start: lrM.valStart, end: lrM.valEnd, text: val}}
			case lrM.val.kind != '{':
				return nil, fmt.Errorf("mcp.servers.%s is not a JSON object", ServerName)
			default:
				have, err := decodeJSONCObject(old[lrM.val.start:lrM.val.end])
				if err != nil {
					return nil, err
				}
				if matches(have, want) {
					return old, nil
				}
				var missing []jsoncKV
				if tm, ok := lrM.val.find("type"); ok {
					if have["type"] != "local" {
						edits = append(edits, textEdit{start: tm.valStart, end: tm.valEnd, text: []byte(`"local"`)})
					}
				} else {
					missing = append(missing, jsoncKV{key: "type", val: []byte(`"local"`)})
				}
				if cm, ok := lrM.val.find("command"); ok {
					if !reflect.DeepEqual(have["command"], want["command"]) {
						edits = append(edits, textEdit{start: cm.valStart, end: cm.valEnd, text: jsonStrings(cmd)})
					}
				} else {
					missing = append(missing, jsoncKV{key: "command", val: jsonStrings(cmd)})
				}
				if len(missing) > 0 {
					edits = append(edits, insertIntoJSONC(old, lrM.val, missing, indent)...)
				}
			}
		}
	}

	out := applyTextEdits(old, edits)
	have, found, err := openCodePart(out)
	if err != nil || !found || !matches(have, want) {
		return nil, fmt.Errorf("mcp.servers.%s could not be updated: set type to \"local\" and command to %s by hand", ServerName, jsonStrings(cmd))
	}
	return out, nil
}

type textEdit struct {
	start, end int
	text       []byte
}

func applyTextEdits(src []byte, edits []textEdit) []byte {
	sorted := slices.Clone(edits)
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].start != sorted[j].start {
			return sorted[i].start > sorted[j].start
		}
		return sorted[i].end > sorted[j].end
	})
	out := slices.Clone(src)
	for _, ed := range sorted {
		next := make([]byte, 0, len(out)-(ed.end-ed.start)+len(ed.text))
		next = append(next, out[:ed.start]...)
		next = append(next, ed.text...)
		next = append(next, out[ed.end:]...)
		out = next
	}
	return out
}

type jsoncKV struct {
	key string
	val []byte
}

func jsonStrings(ss []string) []byte {
	var b bytes.Buffer
	b.WriteByte('[')
	for i, s := range ss {
		if i > 0 {
			b.WriteString(", ")
		}
		b.Write(jsonCompact(s))
	}
	b.WriteByte(']')
	return b.Bytes()
}

func jsonCompact(v any) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
	return bytes.TrimSpace(buf.Bytes())
}

func formatNewOpenCode(cmd []string) []byte {
	var b bytes.Buffer
	b.WriteString("{\n")
	b.WriteString("  \"$schema\": \"https://opencode.ai/config.json\",\n")
	b.WriteString("  \"mcp\": ")
	b.Write(formatOpenCodeTree("mcp", cmd, "  ", "  ", false))
	b.WriteString("\n}\n")
	return b.Bytes()
}

func formatOpenCodeTree(level string, cmd []string, baseIndent, indentUnit string, singleLine bool) []byte {
	if singleLine {
		entry := fmt.Sprintf(`{"type": "local", "command": %s}`, jsonStrings(cmd))
		switch level {
		case ServerName:
			return []byte(entry)
		case "servers":
			return []byte(fmt.Sprintf(`{%s: %s}`, jsonCompact(ServerName), entry))
		default:
			return []byte(fmt.Sprintf(`{"servers": {%s: %s}}`, jsonCompact(ServerName), entry))
		}
	}
	var b bytes.Buffer
	switch level {
	case "mcp":
		i1 := baseIndent + indentUnit
		i2 := i1 + indentUnit
		i3 := i2 + indentUnit
		fmt.Fprintf(&b, "{\n%s\"servers\": {\n%s%s: {\n%s\"type\": \"local\",\n%s\"command\": %s\n%s}\n%s}\n%s}",
			i1, i2, jsonCompact(ServerName), i3, i3, jsonStrings(cmd), i2, i1, baseIndent)
	case "servers":
		i1 := baseIndent + indentUnit
		i2 := i1 + indentUnit
		fmt.Fprintf(&b, "{\n%s%s: {\n%s\"type\": \"local\",\n%s\"command\": %s\n%s}\n%s}",
			i1, jsonCompact(ServerName), i2, i2, jsonStrings(cmd), i1, baseIndent)
	default:
		i1 := baseIndent + indentUnit
		fmt.Fprintf(&b, "{\n%s\"type\": \"local\",\n%s\"command\": %s\n%s}",
			i1, i1, jsonStrings(cmd), baseIndent)
	}
	return b.Bytes()
}

func isSingleLineObj(src []byte, obj *jsoncNode) bool {
	if len(obj.members) == 0 {
		return false
	}
	return bytes.IndexByte(src[obj.open:obj.close], '\n') < 0
}

func lineStartOf(src []byte, pos int) int {
	i := bytes.LastIndexByte(src[:pos], '\n')
	if i < 0 {
		return 0
	}
	return i + 1
}

func lineIndent(src []byte, pos int) string {
	start := lineStartOf(src, pos)
	end := start
	for end < len(src) && (src[end] == ' ' || src[end] == '\t') {
		end++
	}
	return string(src[start:end])
}

func memberIndent(src []byte, obj *jsoncNode, indentUnit string) string {
	if len(obj.members) > 0 {
		m := obj.members[len(obj.members)-1]
		ls := lineStartOf(src, m.keyStart)
		if len(bytes.TrimSpace(src[ls:m.keyStart])) == 0 {
			return string(src[ls:m.keyStart])
		}
	}
	if bytes.IndexByte(src[obj.open:obj.close], '\n') < 0 {
		return lineIndent(src, obj.open) + indentUnit
	}
	return lineIndent(src, obj.close) + indentUnit
}

func detectJSONCIndent(src []byte) string {
	for line := range strings.SplitSeq(string(src), "\n") {
		if len(line) == 0 {
			continue
		}
		if line[0] == '\t' {
			return "\t"
		}
		spaces := 0
		for spaces < len(line) && line[spaces] == ' ' {
			spaces++
		}
		if spaces > 0 && spaces < len(line) {
			return strings.Repeat(" ", spaces)
		}
	}
	return "  "
}

func insertIntoJSONC(src []byte, obj *jsoncNode, pairs []jsoncKV, indentUnit string) []textEdit {
	mIndent := memberIndent(src, obj, indentUnit)
	if len(obj.members) == 0 && bytes.IndexByte(src[obj.open:obj.close], '\n') < 0 {
		// Empty single-line object {}: expand into multi-line.
		base := lineIndent(src, obj.open)
		mIndent = base + indentUnit
		var b bytes.Buffer
		b.WriteByte('\n')
		for i, kv := range pairs {
			if i > 0 {
				b.WriteString(",\n")
			}
			b.WriteString(mIndent)
			b.Write(jsonCompact(kv.key))
			b.WriteString(": ")
			b.Write(kv.val)
		}
		b.WriteByte('\n')
		b.WriteString(base)
		return []textEdit{{start: obj.open + 1, end: obj.close, text: b.Bytes()}}
	}

	if len(obj.members) > 0 && bytes.IndexByte(src[obj.open:obj.close], '\n') < 0 {
		// Non-empty single-line object: keep single-line.
		last := obj.members[len(obj.members)-1]
		var b bytes.Buffer
		at := last.valEnd
		if obj.trailingComma {
			at = obj.commaEnd
		} else {
			b.WriteByte(',')
		}
		for _, kv := range pairs {
			b.WriteByte(' ')
			b.Write(jsonCompact(kv.key))
			b.WriteString(": ")
			b.Write(kv.val)
			b.WriteByte(',')
		}
		text := b.Bytes()
		if !obj.trailingComma {
			text = text[:len(text)-1]
		}
		return []textEdit{{start: at, end: at, text: text}}
	}

	// Multi-line object.
	var edits []textEdit
	if len(obj.members) > 0 && !obj.trailingComma {
		last := obj.members[len(obj.members)-1]
		edits = append(edits, textEdit{start: last.valEnd, end: last.valEnd, text: []byte(",")})
	}
	var block bytes.Buffer
	for i, kv := range pairs {
		block.WriteString(mIndent)
		block.Write(jsonCompact(kv.key))
		block.WriteString(": ")
		block.Write(kv.val)
		if i < len(pairs)-1 || obj.trailingComma {
			block.WriteByte(',')
		}
		block.WriteByte('\n')
	}
	ls := lineStartOf(src, obj.close)
	if len(bytes.TrimSpace(src[ls:obj.close])) == 0 {
		edits = append(edits, textEdit{start: ls, end: ls, text: block.Bytes()})
		return edits
	}
	closeIndent := lineIndent(src, obj.open)
	var inline bytes.Buffer
	inline.WriteByte('\n')
	inline.Write(block.Bytes())
	inline.WriteString(closeIndent)
	edits = append(edits, textEdit{start: obj.close, end: obj.close, text: inline.Bytes()})
	return edits
}

type jsoncNode struct {
	kind          byte // '{', '[', '"', 'v'
	start, end    int
	open, close   int
	trailingComma bool
	commaEnd      int
	members       []jsoncMember
}

type jsoncMember struct {
	key      string
	keyStart int
	keyEnd   int
	valStart int
	valEnd   int
	val      *jsoncNode
}

func (n *jsoncNode) find(key string) (jsoncMember, bool) {
	for i := len(n.members) - 1; i >= 0; i-- {
		if n.members[i].key == key {
			return n.members[i], true
		}
	}
	return jsoncMember{}, false
}

func isJSONCNull(src []byte, n *jsoncNode) bool {
	return n.kind == 'v' && string(src[n.start:n.end]) == "null"
}

func decodeJSONCObject(src []byte) (map[string]any, error) {
	var out map[string]any
	if err := json.Unmarshal(stripJSONC(src), &out); err != nil {
		return nil, fmt.Errorf("it is not valid JSON: %w", err)
	}
	return out, nil
}

func parseJSONCObject(src []byte) (*jsoncNode, bool, error) {
	p := jsoncParser{src: src}
	if err := p.skip(); err != nil {
		return nil, false, err
	}
	if p.pos >= len(src) {
		return nil, true, nil
	}
	if src[p.pos] != '{' {
		return nil, false, errors.New("it is not a JSON object")
	}
	root, err := p.parseValue()
	if err != nil {
		return nil, false, err
	}
	if err := p.skip(); err != nil {
		return nil, false, err
	}
	if p.pos < len(src) {
		return nil, false, errors.New("it is not valid JSON: it goes on after the object")
	}
	return root, false, nil
}

type jsoncParser struct {
	src []byte
	pos int
}

func (p *jsoncParser) skip() error {
	for p.pos < len(p.src) {
		switch p.src[p.pos] {
		case ' ', '\t', '\n', '\r':
			p.pos++
		case '/':
			if p.pos+1 >= len(p.src) {
				return nil
			}
			switch p.src[p.pos+1] {
			case '/':
				p.pos += 2
				for p.pos < len(p.src) && p.src[p.pos] != '\n' {
					p.pos++
				}
			case '*':
				p.pos += 2
				end := bytes.Index(p.src[p.pos:], []byte("*/"))
				if end < 0 {
					return errors.New("it is not valid JSON: unclosed comment")
				}
				p.pos += end + 2
			default:
				return nil
			}
		default:
			return nil
		}
	}
	return nil
}

func (p *jsoncParser) parseValue() (*jsoncNode, error) {
	if err := p.skip(); err != nil {
		return nil, err
	}
	if p.pos >= len(p.src) {
		return nil, errors.New("it is not valid JSON: unexpected end of input")
	}
	switch p.src[p.pos] {
	case '{':
		return p.parseObject()
	case '[':
		return p.parseArray()
	case '"':
		start, end, _, err := p.parseString()
		if err != nil {
			return nil, err
		}
		return &jsoncNode{kind: '"', start: start, end: end}, nil
	default:
		start := p.pos
		for p.pos < len(p.src) {
			switch p.src[p.pos] {
			case ' ', '\t', '\n', '\r', ',', '}', ']', ':', '/', '"', '{', '[':
				goto done
			default:
				p.pos++
			}
		}
	done:
		if p.pos == start || !json.Valid(p.src[start:p.pos]) {
			return nil, fmt.Errorf("it is not valid JSON near %q", string(p.src[start:min(len(p.src), start+16)]))
		}
		return &jsoncNode{kind: 'v', start: start, end: p.pos}, nil
	}
}

func (p *jsoncParser) parseString() (int, int, string, error) {
	start := p.pos
	p.pos++ // skip opening '"'
	for p.pos < len(p.src) {
		b := p.src[p.pos]
		p.pos++
		if b == '\\' {
			if p.pos >= len(p.src) {
				return 0, 0, "", errors.New("it is not valid JSON: unclosed string")
			}
			p.pos++
			continue
		}
		if b == '"' {
			var s string
			if err := json.Unmarshal(p.src[start:p.pos], &s); err != nil {
				return 0, 0, "", fmt.Errorf("it is not valid JSON: %w", err)
			}
			return start, p.pos, s, nil
		}
	}
	return 0, 0, "", errors.New("it is not valid JSON: unclosed string")
}

func (p *jsoncParser) parseObject() (*jsoncNode, error) {
	open := p.pos
	p.pos++ // skip '{'
	if err := p.skip(); err != nil {
		return nil, err
	}
	if p.pos < len(p.src) && p.src[p.pos] == '}' {
		close := p.pos
		p.pos++
		return &jsoncNode{kind: '{', start: open, end: p.pos, open: open, close: close}, nil
	}
	var members []jsoncMember
	for {
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos >= len(p.src) || p.src[p.pos] != '"' {
			return nil, errors.New("it is not valid JSON: expected string key")
		}
		ks, ke, key, err := p.parseString()
		if err != nil {
			return nil, err
		}
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos >= len(p.src) || p.src[p.pos] != ':' {
			return nil, errors.New("it is not valid JSON: expected ':'")
		}
		p.pos++
		val, err := p.parseValue()
		if err != nil {
			return nil, err
		}
		members = append(members, jsoncMember{
			key: key, keyStart: ks, keyEnd: ke,
			valStart: val.start, valEnd: val.end, val: val,
		})
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos >= len(p.src) {
			return nil, errors.New("it is not valid JSON: unexpected end of object")
		}
		if p.src[p.pos] == '}' {
			close := p.pos
			p.pos++
			return &jsoncNode{kind: '{', start: open, end: p.pos, open: open, close: close, members: members}, nil
		}
		if p.src[p.pos] != ',' {
			return nil, errors.New("it is not valid JSON: expected ',' or '}'")
		}
		p.pos++
		commaEnd := p.pos
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos < len(p.src) && p.src[p.pos] == '}' {
			close := p.pos
			p.pos++
			return &jsoncNode{
				kind: '{', start: open, end: p.pos, open: open, close: close,
				trailingComma: true, commaEnd: commaEnd, members: members,
			}, nil
		}
	}
}

func (p *jsoncParser) parseArray() (*jsoncNode, error) {
	start := p.pos
	p.pos++ // skip '['
	if err := p.skip(); err != nil {
		return nil, err
	}
	if p.pos < len(p.src) && p.src[p.pos] == ']' {
		p.pos++
		return &jsoncNode{kind: '[', start: start, end: p.pos}, nil
	}
	for {
		if _, err := p.parseValue(); err != nil {
			return nil, err
		}
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos >= len(p.src) {
			return nil, errors.New("it is not valid JSON: unexpected end of array")
		}
		if p.src[p.pos] == ']' {
			p.pos++
			return &jsoncNode{kind: '[', start: start, end: p.pos}, nil
		}
		if p.src[p.pos] != ',' {
			return nil, errors.New("it is not valid JSON: expected ',' or ']'")
		}
		p.pos++
		if err := p.skip(); err != nil {
			return nil, err
		}
		if p.pos < len(p.src) && p.src[p.pos] == ']' {
			p.pos++
			return &jsoncNode{kind: '[', start: start, end: p.pos}, nil
		}
	}
}

// stripJSONC strips comments and trailing commas from validated JSONC bytes.
func stripJSONC(src []byte) []byte {
	out := make([]byte, 0, len(src))
	for i := 0; i < len(src); {
		switch src[i] {
		case '"':
			j := i + 1
			for j < len(src) {
				if src[j] == '\\' {
					j += 2
					continue
				}
				if src[j] == '"' {
					j++
					break
				}
				j++
			}
			out = append(out, src[i:j]...)
			i = j
		case '/':
			if i+1 < len(src) && src[i+1] == '/' {
				i += 2
				for i < len(src) && src[i] != '\n' {
					i++
				}
				continue
			}
			if i+1 < len(src) && src[i+1] == '*' {
				if end := bytes.Index(src[i+2:], []byte("*/")); end >= 0 {
					i = i + 2 + end + 2
					continue
				}
			}
			out = append(out, src[i])
			i++
		case ',':
			j := skipJSONCWSAndComments(src, i+1)
			if j < len(src) && (src[j] == '}' || src[j] == ']') {
				i++
				continue
			}
			out = append(out, ',')
			i++
		default:
			out = append(out, src[i])
			i++
		}
	}
	return out
}

func skipJSONCWSAndComments(src []byte, i int) int {
	for i < len(src) {
		switch src[i] {
		case ' ', '\t', '\n', '\r':
			i++
		case '/':
			if i+1 < len(src) && src[i+1] == '/' {
				i += 2
				for i < len(src) && src[i] != '\n' {
					i++
				}
				continue
			}
			if i+1 < len(src) && src[i+1] == '*' {
				if end := bytes.Index(src[i+2:], []byte("*/")); end >= 0 {
					i = i + 2 + end + 2
					continue
				}
			}
			return i
		default:
			return i
		}
	}
	return i
}
