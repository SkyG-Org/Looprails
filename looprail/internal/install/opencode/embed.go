// Package opencode holds looprail's OpenCode plugin, which looprail install
// writes into OpenCode's plugins folder in the native mode. Its server part,
// src/index.ts, follows the project's runs through looprail --std and serves
// them over the Plugin RPC contract of src/rpc.ts, which the TUI part,
// src/tui.tsx, and the Desktop part, gui/, call. src/state.ts reduces the
// --std events, and imports nothing, so the tests run it under node.
package opencode

import "embed"

// Files is the plugin: package.json, src/ and gui/, as they are in this
// folder.
//
//go:embed package.json src gui
var Files embed.FS
