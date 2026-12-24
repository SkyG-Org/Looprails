package spec

import (
	"slices"
	"testing"
)

func TestTOMLString(t *testing.T) {
	for _, tt := range []struct {
		in, text string
		end      int
		ok       bool
	}{
		{`"a\tb" = 1`, "a\tb", 6, true},
		{`'C:\x' x`, `C:\x`, 6, true},
		{`"\u00e9"`, "é", 8, true},
		{"\"\"\"\nab\\\n   c\"\"\"\"", "abc\"", 16, true},
		{"'''\nx\ny'''", "x\ny", 10, true},
		{`"open`, "", 5, false},
		{"\"a\nb\"", "", 2, false},
		{`"\q"`, "", 3, false},
	} {
		text, end, ok := TOMLString(tt.in, 0)
		if text != tt.text || end != tt.end || ok != tt.ok {
			t.Errorf("%q reads %q, %d, %v; want %q, %d, %v", tt.in, text, end, ok, tt.text, tt.end, tt.ok)
		}
	}
}

func TestTOMLKey(t *testing.T) {
	parts, end, ok := TOMLKey(`step . "a.b".'c' = 1`, 0)
	var names []string
	for _, p := range parts {
		names = append(names, p.Name)
	}
	if !slices.Equal(names, []string{"step", "a.b", "c"}) || end != 17 || !ok || parts[1].From != 7 || parts[1].To != 12 {
		t.Errorf("reads %+v, %d, %v", parts, end, ok)
	}
	if parts, _, ok := TOMLKey(" = 1", 0); ok || len(parts) != 1 {
		t.Errorf("an empty key reads %+v, %v", parts, ok)
	}
}
