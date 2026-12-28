// Package opencode holds looprail's OpenCode plugin, which looprail install
// writes into OpenCode's plugins folder in the native and the embedded
// modes. Its server part, src/index.ts, follows the project's runs through
// looprail --std and serves them over the Plugin RPC contract of
// src/rpc.ts, which the TUI part and the Desktop part call. The native mode
// draws the runs itself: src/tui.tsx and gui/. The embedded mode shows
// looprail's own front ends in the same ambient surfaces: src/tui-embedded.tsx
// draws looprail runs status in a PTY the server part holds
// (src/embedded.ts), and gui-embedded/ embeds the run's web page or
// terminal UI. src/state.ts and src/terminal.ts import nothing, so the
// tests run them under node.
package opencode

import (
	"embed"
	"io/fs"
	"strings"
	"testing/fstest"
)

//go:embed package.json package-embedded.json src gui gui-embedded
var folder embed.FS

// Files is the native plugin: package.json, src/ but the embedded TUI, and
// gui/.
var Files = plugin(func(p string) (string, bool) {
	return p, p != "package-embedded.json" && p != "src/tui-embedded.tsx" && !inDir(p, "gui-embedded")
})

// Embedded is the embedded plugin: package-embedded.json as package.json,
// src/ and gui-embedded/.
var Embedded = plugin(func(p string) (string, bool) {
	switch {
	case p == "package-embedded.json":
		return "package.json", true
	case p == "package.json", inDir(p, "gui"):
		return "", false
	}
	return p, true
})

func inDir(p, dir string) bool { return strings.HasPrefix(p, dir+"/") }

// plugin is the files of this folder that to keeps, each under the path
// it gives.
func plugin(to func(p string) (string, bool)) fs.FS {
	out := fstest.MapFS{}
	err := fs.WalkDir(folder, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		dest, ok := to(p)
		if !ok {
			return nil
		}
		b, err := fs.ReadFile(folder, p)
		out[dest] = &fstest.MapFile{Data: b, Mode: 0o644}
		return err
	})
	if err != nil {
		panic(err)
	}
	return out
}
