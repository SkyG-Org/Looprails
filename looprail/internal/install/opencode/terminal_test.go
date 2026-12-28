package opencode

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"
)

// drive runs the driver src under node with args, and gives the JSON it
// prints.
func drive(t *testing.T, src string, args ...string) map[string]any {
	t.Helper()
	dir := t.TempDir()
	driver := filepath.Join(dir, "driver.ts")
	if err := os.WriteFile(driver, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(node(t), append([]string{"--no-warnings", driver}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, out)
	}
	var got map[string]any
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	return got
}

// module is the import specifier of the plugin's file at rel.
func module(t *testing.T, rel string) string {
	t.Helper()
	abs, err := filepath.Abs(filepath.FromSlash(rel))
	if err != nil {
		t.Fatal(err)
	}
	return strconvQuote("file://" + abs)
}

// TestScreenDrawsWhatATUIPrints feeds src/terminal.ts what a full-screen
// TUI prints: the alternate screen, cursor moves, erases, SGR colors of
// each depth, a wrap, a scroll region, a resize, wide characters, and the
// queries it asks, which the screen answers. It checks keyBytes too.
func TestScreenDrawsWhatATUIPrints(t *testing.T) {
	got := drive(t, `import { Screen, keyBytes } from `+module(t, "src/terminal.ts")+`;
const replies: string[] = [];
const s = new Screen(20, 5, (d) => replies.push(d));
const out: Record<string, unknown> = {};
s.write("before");
s.write("\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H");
s.write("\x1b[1;38;2;122;162;247mlooprail\x1b[0m · \x1b[32mok\x1b[39m");
s.write("\x1b[2;1H\x1b[48;5;196mred\x1b[49m \x1b[4mu\x1b[24m \x1b[2md\x1b[22m \x1b[7mi\x1b[27m");
// A split sequence: a chunk may end inside one.
s.write("\x1b[3;");
s.write("5Hmid\x1b[3;7H\x1b[K");
s.write("\x1b[4;1H12345678901234567890wrap");
s.write("\x1b]11;?\x07\x1b[6n\x1b[c\x1b]0;title\x1b\\");
out.alt = s.text();
out.spans = s.snapshot().slice(0, 2);
out.cursor = s.cursor();
out.replies = replies;
s.write("\x1b[?1049l\x1b[?25h");
out.main = s.text()[0];
const r = new Screen(10, 4);
r.write("a\r\nb\r\nc\r\nd\x1b[2;4r\x1b[4;1H\nz\x1b[r");
out.region = r.text();
r.resize(4, 2);
out.resized = r.text();
// An emoji takes two columns, as the TUI lays it out.
const w = new Screen(10, 1);
w.write("⏳a🐚b");
out.wide = [w.text()[0], w.cursor().col];
out.keys = [
	keyBytes({ name: "up" }),
	keyBytes({ name: "c", ctrl: true }),
	keyBytes({ name: "k" }),
	keyBytes({ name: "K", shift: true }),
	keyBytes({ name: "tab", shift: true }),
	keyBytes({ name: "x", meta: true }),
	keyBytes({ name: "j", sequence: "j" }),
	keyBytes({ name: "unknown-key" }),
];
console.log(JSON.stringify(out));
`)
	want := map[string]any{
		"alt": []any{
			"looprail · ok",
			"red u d i",
			"    mi",
			"12345678901234567890",
			"wrap",
		},
		"spans": []any{
			map[string]any{"spans": []any{
				map[string]any{"text": "looprail", "fg": "#7aa2f7", "bold": true},
				map[string]any{"text": " · "},
				map[string]any{"text": "ok", "fg": "#00cd00"},
			}},
			map[string]any{"spans": []any{
				map[string]any{"text": "red", "bg": "#ff0000"},
				map[string]any{"text": " "},
				map[string]any{"text": "u", "underline": true},
				map[string]any{"text": " "},
				map[string]any{"text": "d", "dim": true},
				map[string]any{"text": " "},
				map[string]any{"text": "i", "fg": "#1a1b26", "bg": "#c0caf5"},
			}},
		},
		"cursor":  map[string]any{"row": 4.0, "col": 4.0, "visible": false},
		"replies": []any{"\x1b]11;rgb:1a1a/1b1b/2626\x1b\\", "\x1b[5;5R", "\x1b[?62;22c"},
		"main":    "before",
		"region":  []any{"a", "c", "d", "z"},
		"resized": []any{"d", "z"},
		"wide":    []any{"⏳a🐚b", 6.0},
		"keys":    []any{"\x1b[A", "\x03", "k", "K", "\x1b[Z", "\x1bx", "j", ""},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}
