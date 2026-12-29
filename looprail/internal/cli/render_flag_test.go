package cli

import (
	"slices"
	"strings"
	"testing"
)

// TestRenderWritesTheLineMapWhateverTheRetiredFlagSays renders a file and a
// folder with no config file, with the retired flag features.enable_new_render
// set either way in the file, and with its variable set either way: each
// time the page is the line map's, with its one definition block. A file
// that sets the flag loads, with the one warning that says how to take it
// out, and config no longer takes it as a setting.
func TestRenderWritesTheLineMapWhateverTheRetiredFlagSays(t *testing.T) {
	t.Parallel()
	const (
		marker  = `<body data-render="linemap">`
		block   = `<script type="application/json" id="looprail-definition">`
		retired = "features.enable_new_render is no longer a flag (the line map is the only page looprail render writes); remove it with: looprail config unset features.enable_new_render"
	)
	for _, target := range []string{writeRenderLooprail(t), writeRenderFolder(t)} {
		for _, c := range []struct {
			file string
			vars []string
		}{
			{"", nil},
			{"[features]\nenable_new_render = false\n", nil},
			{"[features]\nenable_new_render = true\n", nil},
			{"", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=off"}},
			{"", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=on"}},
			{"[features]\nenable_new_render = true\n", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=off"}},
			{"[features]\nenable_new_render = false\n", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=on"}},
			{"", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=maybe"}},
		} {
			home := t.TempDir()
			if c.file != "" {
				writeUserConfig(t, home, c.file)
			}
			code, page, errOut := runConfig(t, home, c.vars, "render", "--raw", target)
			if code != 0 {
				t.Fatalf("%s, file %q, %v: exit %d, %q", target, c.file, c.vars, code, errOut)
			}
			if !strings.Contains(page, marker) {
				t.Errorf("%s, file %q, %v: the page lacks %s", target, c.file, c.vars, marker)
			}
			if n := strings.Count(page, block); n != 1 {
				t.Errorf("%s, file %q, %v: the page has %d definition blocks", target, c.file, c.vars, n)
			}
			warned := 0
			if c.file != "" {
				warned = 1
			}
			if n := strings.Count(errOut, retired); n != warned {
				t.Errorf("%s, file %q, %v: stderr says the retirement %d times, not %d: %q", target, c.file, c.vars, n, warned, errOut)
			}
		}
	}

	home := t.TempDir()
	writeUserConfig(t, home, "[features]\nenable_new_render = true\n")
	if code, out, errOut := runConfig(t, home, nil, "config", "get", "features.enable_new_render"); code == 0 || out != "" {
		t.Errorf("config get answers the retired flag: exit %d, %q, %q", code, out, errOut)
	}
	if code, _, errOut := runConfig(t, home, nil, "config", "set", "features.enable_new_render", "true"); code != 2 || !strings.Contains(errOut, retired) {
		t.Errorf("config set takes the retired flag: exit %d, %q", code, errOut)
	}
	code, out, errOut := runConfig(t, home, nil, "config", "list")
	if code != 0 || strings.Count(errOut, retired) != 1 || slices.ContainsFunc(squeezedLines(out), func(l string) bool { return strings.Contains(l, "enable_new_render") }) {
		t.Errorf("config list shows the retired flag: exit %d\n%s%s", code, out, errOut)
	}
}
