package install

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

var entry = Entry{Command: "looprail", Args: []string{"mcp"}}

type gooseExt struct {
	Enabled *bool    `yaml:"enabled"`
	Cmd     string   `yaml:"cmd"`
	Args    []string `yaml:"args"`
	Timeout int      `yaml:"timeout"`
}

func gooseExtOf(t *testing.T, b []byte) gooseExt {
	t.Helper()
	var doc struct {
		Extensions map[string]gooseExt `yaml:"extensions"`
	}
	if err := yaml.Unmarshal(b, &doc); err != nil {
		t.Fatalf("%v:\n%s", err, b)
	}
	return doc.Extensions[ServerName]
}

// mustBeStable runs format again on its own output and fails unless the
// output comes back as it is.
func mustBeStable(t *testing.T, format Format, out []byte) {
	t.Helper()
	again, err := format(out, entry)
	if err != nil {
		t.Fatalf("second run: %v", err)
	}
	if string(again) != string(out) {
		t.Errorf("second run changed the file:\n%q\nwas\n%q", again, out)
	}
}

var bareLF = regexp.MustCompile(`[^\r]\n|^\n`)

func TestGooseKeepsEnabledAndTimeout(t *testing.T) {
	old := "extensions:\n  looprail:\n    enabled: false\n    type: stdio\n    name: looprail\n    cmd: /old/looprail\n    args: [mcp]\n    timeout: 60\n"
	out, err := GooseYAML([]byte(old), entry)
	if err != nil {
		t.Fatal(err)
	}
	got := gooseExtOf(t, out)
	if got.Enabled == nil || *got.Enabled || got.Timeout != 60 || got.Cmd != "looprail" {
		t.Errorf("entry %+v, want enabled false, timeout 60 and cmd looprail:\n%s", got, out)
	}
	mustBeStable(t, GooseYAML, out)

	out, err = GooseYAML([]byte("extensions:\n  looprail:\n    cmd: /old/looprail\n"), entry)
	if err != nil {
		t.Fatal(err)
	}
	if got := gooseExtOf(t, out); got.Enabled == nil || !*got.Enabled || got.Timeout != 300 {
		t.Errorf("an entry without enabled and timeout got %+v, want true and 300", got)
	}
}

func TestGooseCommentOnlyFiles(t *testing.T) {
	for name, c := range map[string]struct{ in, head string }{
		"plain":    {"# a\n\n# b\n", "# a\n\n# b\nextensions:\n"},
		"crlf":     {"# a\r\n# b\r\n", "# a\r\n# b\r\nextensions:\r\n"},
		"indented": {"   # x\n# y\n", "   # x\n# y\nextensions:\n"},
		"marker":   {"# a\n---\n# b\n", "# a\n---\n# b\nextensions:\n"},
		"bare ---": {"---\n", "---\nextensions:\n"},
		"empty":    {"", "extensions:\n"},
	} {
		out, err := GooseYAML([]byte(c.in), entry)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !strings.HasPrefix(string(out), c.head) {
			t.Errorf("%s: %q, want it to start %q", name, out, c.head)
		}
		if strings.Contains(c.in, "\r\n") && bareLF.Match(out) {
			t.Errorf("%s: a line ends in LF alone: %q", name, out)
		}
		if got := gooseExtOf(t, out); got.Cmd != "looprail" {
			t.Errorf("%s: entry %+v", name, got)
		}
		mustBeStable(t, GooseYAML, out)
	}
	if _, err := GooseYAML([]byte("# a\n---\n# b\n---\n"), entry); err == nil || !strings.Contains(err.Error(), "more than one YAML document") {
		t.Errorf("two documents: %v", err)
	}
}

func TestCodexKeepsCRLF(t *testing.T) {
	for name, in := range map[string]string{
		"added":   "model = \"o3\"\r\n",
		"updated": "model = \"o3\"\r\n\r\n[mcp_servers.looprail]\r\ncommand = \"/old\"\r\nargs = []\r\nstartup_timeout_sec = 20\r\n",
	} {
		out, err := CodexTOML([]byte(in), entry)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if bareLF.Match(out) {
			t.Errorf("%s: a line ends in LF alone: %q", name, out)
		}
		if !strings.Contains(string(out), "command = \"looprail\"\r\nargs = [\"mcp\"]\r\n") {
			t.Errorf("%s: %q", name, out)
		}
		mustBeStable(t, CodexTOML, out)
	}
	out, err := CodexTOML([]byte("model = \"o3\"\n"), entry)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(out), "\r") {
		t.Errorf("an LF file got CR: %q", out)
	}
}

// TestWriteMergesAgainWhenFileChanges stands in for a harness that writes
// its config, as Claude Code does ~/.claude.json, between install's read
// and its replace: install merges into the new content instead of losing it.
func TestWriteMergesAgainWhenFileChanges(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config")
	if err := os.WriteFile(path, []byte("a\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	calls := 0
	status, msg := write(path, func(old []byte) ([]byte, error) {
		calls++
		if calls == 1 {
			if err := os.WriteFile(path, []byte("a\nb\n"), 0o600); err != nil {
				return nil, err
			}
		}
		return append(old, "added\n"...), nil
	})
	if status != Updated || msg != "" {
		t.Errorf("%s %s", status, msg)
	}
	if calls != 2 {
		t.Errorf("merged %d times, want 2", calls)
	}
	if got, _ := os.ReadFile(path); string(got) != "a\nb\nadded\n" {
		t.Errorf("file %q", got)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode())
	}
}

func TestWriteGivesUpOnAFileThatKeepsChanging(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config")
	theirs := ""
	status, msg := write(path, func(old []byte) ([]byte, error) {
		theirs += "x"
		if err := os.WriteFile(path, []byte(theirs), 0o644); err != nil {
			return nil, err
		}
		return append(old, "added"...), nil
	})
	if status != Failed || !strings.Contains(msg, "changed while looprail was writing it, 3 times") {
		t.Errorf("%s %s", status, msg)
	}
	if got, _ := os.ReadFile(path); string(got) != theirs {
		t.Errorf("file %q, want the other writer's %q", got, theirs)
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Errorf("left temporary files: %v", entries)
	}
}

func TestOpenCodeJSONCCreatesNew(t *testing.T) {
	projOut, err := OpenCodeJSONC(nil, entry)
	if err != nil {
		t.Fatal(err)
	}
	wantProj := "{\n  \"$schema\": \"https://opencode.ai/config.json\",\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"type\": \"local\",\n        \"command\": [\"looprail\", \"mcp\"]\n      }\n    }\n  }\n}\n"
	if string(projOut) != wantProj {
		t.Errorf("project new:\n%s\nwant:\n%s", projOut, wantProj)
	}
	mustBeStable(t, OpenCodeJSONC, projOut)

	globalEntry := Entry{Command: "/usr/local/bin/looprail", Args: []string{"mcp", "--global"}}
	globOut, err := OpenCodeJSONC([]byte("  \n"), globalEntry)
	if err != nil {
		t.Fatal(err)
	}
	wantGlob := "{\n  \"$schema\": \"https://opencode.ai/config.json\",\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"type\": \"local\",\n        \"command\": [\"/usr/local/bin/looprail\", \"mcp\", \"--global\"]\n      }\n    }\n  }\n}\n"
	if string(globOut) != wantGlob {
		t.Errorf("global new:\n%s\nwant:\n%s", globOut, wantGlob)
	}
}

func TestOpenCodeJSONCPreservesContentAndComments(t *testing.T) {
	old := `{
  // top-level comment
  "$schema": "https://opencode.ai/config.json",
  "model": "anthropic/claude-sonnet-4",
  "plugins": ["custom-plugin",], /* trailing comma in array */
  "mcp": {
    "servers": {
      "other": {
        "type": "remote",
        "url": "https://example.com/mcp",
      }, // keep other server comment
      "looprail": {
        // user comment
        "type": "remote",
        "command": ["/old/looprail", "mcp"],
        "disabled": false,
        "codemode": false,
        "environment": {"KEEP": "a<b&c"},
        "timeout": 30000,
        "protocol": "stdio",
        "pool": {"size": 2},
      },
    },
  },
}
`
	out, err := OpenCodeJSONC([]byte(old), entry)
	if err != nil {
		t.Fatal(err)
	}
	got := string(out)
	for _, want := range []string{
		"// top-level comment",
		`"model": "anthropic/claude-sonnet-4"`,
		`"plugins": ["custom-plugin",], /* trailing comma in array */`,
		"// keep other server comment",
		"// user comment",
		`"type": "local",`,
		`"command": ["looprail", "mcp"],`,
		`"disabled": false,`,
		`"codemode": false,`,
		`"environment": {"KEEP": "a<b&c"},`,
		`"timeout": 30000,`,
		`"protocol": "stdio",`,
		`"pool": {"size": 2},`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("output missing %q:\n%s", want, got)
		}
	}
	if strings.Contains(got, "/old/looprail") {
		t.Errorf("the old command remained:\n%s", got)
	}
	if n := strings.Count(got, `"type": "remote"`); n != 1 {
		t.Errorf(`"type": "remote" appears %d times, want once, on the other server:\n%s`, n, got)
	}
	mustBeStable(t, OpenCodeJSONC, out)

	part, ok, err := openCodePart(out)
	if err != nil || !ok || !reflect.DeepEqual(part, openCodeWant(entry)) {
		t.Errorf("openCodePart = %+v, ok=%v, err=%v", part, ok, err)
	}
}

func TestOpenCodeJSONCMissingAndEdgeCases(t *testing.T) {
	cases := map[string]string{
		"empty object":          `{}`,
		"comment in empty":      "{\n  // empty\n}\n",
		"unrelated only":        "{\n  \"model\": \"o3\"\n}\n",
		"null mcp":              `{"mcp": null}`,
		"null servers":          `{"mcp": {"servers": null}}`,
		"null looprail":         `{"mcp": {"servers": {"looprail": null}}}`,
		"missing type and cmd":  "{\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"codemode\": false\n      }\n    }\n  }\n}\n",
		"missing type only":     "{\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"command\": [\"/old\", \"mcp\"],\n        \"codemode\": false\n      }\n    }\n  }\n}\n",
		"missing cmd only":      "{\n  \"mcp\": {\n    \"servers\": {\n      \"looprail\": {\n        \"type\": \"local\",\n        \"codemode\": false\n      }\n    }\n  }\n}\n",
		"single line entry":     `{"mcp": {"servers": {"looprail": {"codemode": false}}}}`,
		"single line trailing":  `{"mcp": {"servers": {"looprail": {"codemode": false, }}}}`,
		"four space indent":     "{\n    \"model\": \"x\"\n}\n",
		"tab indent":            "{\n\t\"model\": \"x\"\n}\n",
		"crlf":                  "{\r\n  \"model\": \"x\"\r\n}\r\n",
		"comment only":          "// comment\n",
		"existing other server": "{\n  \"mcp\": {\n    \"servers\": {\n      \"other\": {\"type\": \"local\"}\n    }\n  }\n}\n",
	}
	for name, in := range cases {
		out, err := OpenCodeJSONC([]byte(in), entry)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		part, ok, err := openCodePart(out)
		if err != nil || !ok || !reflect.DeepEqual(part, openCodeWant(entry)) {
			t.Errorf("%s: part=%+v ok=%v err=%v\nout:\n%s", name, part, ok, err, out)
		}
		if strings.Contains(in, "\r\n") && bareLF.Match(out) {
			t.Errorf("%s: CRLF lost:\n%q", name, out)
		}
		mustBeStable(t, OpenCodeJSONC, out)
	}

	// Verify 4-space indent was preserved when inserting "mcp".
	fourOut, err := OpenCodeJSONC([]byte(cases["four space indent"]), entry)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(fourOut), "\n    \"mcp\": {\n        \"servers\": {") {
		t.Errorf("4-space indent not used:\n%s", fourOut)
	}

	// Verify HTML characters in command are not escaped.
	special := Entry{Command: "/bin/a<b&c>d", Args: []string{"mcp"}}
	spOut, err := OpenCodeJSONC(nil, special)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(spOut), `"/bin/a<b&c>d"`) {
		t.Errorf("HTML characters escaped:\n%s", spOut)
	}
	var decoded map[string]any
	if err := json.Unmarshal(spOut, &decoded); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, spOut)
	}
}

func TestOpenCodeJSONCErrors(t *testing.T) {
	for name, bad := range map[string]string{
		"invalid json":        "{not json",
		"unclosed comment":    "{ /* unclosed }",
		"trailing garbage":    "{} extra",
		"array root":          "[]",
		"mcp not object":      `{"mcp": "bad"}`,
		"servers not object":  `{"mcp": {"servers": []}}`,
		"looprail not object": `{"mcp": {"servers": {"looprail": "bad"}}}`,
		"double comma":        `{"a": 1,,}`,
	} {
		if _, err := OpenCodeJSONC([]byte(bad), entry); err == nil {
			t.Errorf("%s: expected error for %q", name, bad)
		}
	}
}
