package cli

import (
	"bytes"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

// oldPage is what the old render draws of a file or a folder, as
// render.HTML and render.Folder draw it.
func oldPage(t *testing.T, target string, folder bool) []byte {
	t.Helper()
	var page []byte
	var err error
	if folder {
		files, ferr := catalog.Files(target)
		if ferr != nil {
			t.Fatal(ferr)
		}
		entries := make([]render.Entry, len(files))
		read := spec.NewFiles()
		for i, path := range files {
			entries[i].Path = path
			entries[i].File, _ = catalog.LoadIn(read, path, ".")
		}
		page, err = render.Folder(target, ".", entries)
	} else {
		f, v := catalog.Load(target, ".")
		if !v.Valid {
			t.Fatalf("%s does not load: %s", target, v.ErrorText())
		}
		page, err = render.HTML(f)
	}
	if err != nil {
		t.Fatal(err)
	}
	return page
}

// TestRenderSwitchesOnTheNewRenderFlag renders a file and a folder with
// features.enable_new_render off, on, and turned each way by its variable
// over the file. On, the page is the line map's, with its one definition
// block.
func TestRenderSwitchesOnTheNewRenderFlag(t *testing.T) {
	t.Parallel()
	home := t.TempDir()
	if code, out, errOut := runConfig(t, home, nil, "config", "get", "features.enable_new_render"); code != 0 || out != "false\n" {
		t.Errorf("the flag's default: exit %d, %q, %q", code, out, errOut)
	}
	const marker = `<body data-render="linemap">`
	const block = `<script type="application/json" id="looprail-definition">`
	for _, target := range []struct {
		path   string
		folder bool
	}{{writeRenderLooprail(t), false}, {writeRenderFolder(t), true}} {
		old := oldPage(t, target.path, target.folder)
		for _, c := range []struct {
			file string
			vars []string
			on   bool
		}{
			{"", nil, false},
			{"[features]\nenable_new_render = false\n", nil, false},
			{"[features]\nenable_new_render = true\n", nil, true},
			{"[features]\nenable_new_render = true\n", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=off"}, false},
			{"[features]\nenable_new_render = false\n", []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=on"}, true},
		} {
			home := t.TempDir()
			if c.file != "" {
				writeUserConfig(t, home, c.file)
			}
			code, page, errOut := runConfig(t, home, c.vars, "render", "--raw", target.path)
			if code != 0 {
				t.Fatalf("%s, file %q, %v: exit %d, %q", target.path, c.file, c.vars, code, errOut)
			}
			switch {
			case c.on && !strings.Contains(page, marker):
				t.Errorf("%s, file %q, %v: the flag is on, and the page lacks %s:\n%s", target.path, c.file, c.vars, marker, page)
			case c.on && strings.Count(page, block) != 1:
				t.Errorf("%s, file %q, %v: the flag is on, and the page has %d definition blocks", target.path, c.file, c.vars, strings.Count(page, block))
			case !c.on && !bytes.Equal([]byte(page), old):
				t.Errorf("%s, file %q, %v: the flag is off, and the page is not the old render's", target.path, c.file, c.vars)
			case !c.on && strings.Contains(page, "data-render"):
				t.Errorf("%s, file %q, %v: the flag is off, and the page has a data-render attribute", target.path, c.file, c.vars)
			}
		}
		code, _, errOut := runConfig(t, home, []string{"LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=maybe"}, "render", "--raw", target.path)
		if code != 2 || !strings.Contains(errOut, "LOOPRAIL_FEATURE_ENABLE_NEW_RENDER=maybe") {
			t.Errorf("%s: a variable that is no boolean: exit %d, %q", target.path, code, errOut)
		}
	}
}
