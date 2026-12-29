// Package render draws the Expert page of a live run, the page run --web
// and runs status --web serve, with its Line, Detail, Setup and State, and
// holds the theming, the shared scripts and the value drawing the other
// pages build on: the Simple page, the line map of looprail render, the
// MCP app and the site.
//
// The page's CSP allows no external host, so a library the page uses is
// vendored, unmodified, in assets/vendor/, with its licence; its README
// records each file's version, source and sha256, and a test fails when a
// file differs. ts/common/markdown.ts wraps markdown-it, and every view that
// shows agent text renders it through that wrapper.
//
// Every page draws a value through the one value component, json.ts's
// value; Value, in value.go, draws the same markup on the server, for the
// Simple page. ts/README.md says who draws with which.
package render

import (
	"bytes"
	"fmt"
)

// Version is set once at startup by the executable.
var Version = "dev"

// Live renders the page of a live run: the run bar and the requests, and
// no looprail. With updateURL, the version links "update available" to it. Its scripts draw the looprail from the run's design event,
// follow the run's events from the address events beside the page, and
// hand what a person does to reply and read what the events point to from
// content.
func Live(updateURL string) ([]byte, error) {
	d := newLiveDoc()
	d.UpdateURL = updateURL
	return execute(d)
}

// LiveServed renders the page Live does as run --web serves it, beside the
// Simple page: its header switches to the Simple page, at simple, and
// draws the run's Ask Operator control, its inputs and its status bar
// from the Simple page's changes, at view.
func LiveServed(updateURL string) ([]byte, error) {
	d := newLiveDoc()
	d.UpdateURL, d.SimpleURL = updateURL, "simple"
	return execute(d)
}

func execute(d *doc) ([]byte, error) {
	d.Version = Version
	var b bytes.Buffer
	b.Grow(len(d.CSS) + len(d.JS) + len(d.ThemeJS) + len(d.LiveCSS) + len(d.LiveJS) + 64<<10)
	if err := renderPage(&b, d); err != nil {
		return nil, fmt.Errorf("render: page.html.tmpl: %w", err)
	}
	return b.Bytes(), nil
}
