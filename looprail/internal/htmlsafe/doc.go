// Package htmlsafe is what the renderers tmplgen writes need of
// html/template as they run, so the binary links neither template package:
// the content types HTML, CSS, JS, JSStr, URL, HTMLAttr and Srcset, which
// mark a value trusted in its context, and the escapers html/template adds
// to an action for the context the action is in, which a renderer calls in
// its place (Escapers). Every renderer, the text ones too, calls the
// template's methods and functions through Call, and takes the truth of a
// value of no static type with Truth, as text/template does.
//
// The escapers and what they read are not kept here: escgen copies them,
// as go generate runs, from the html/template and text/template sources of
// the Go toolchain that builds the binary, into escape_gen.go, which Git
// ignores. So the binary escapes as the html/template of the Go it is built
// with, and a Go release that fixes html/template's escaping fixes the
// binary's with no change here. escgen fails when a release moves what it
// leaves out or takes, and its test fails when escape_gen.go is not what
// the toolchain's sources give. Error is htmlsafe's own, as the escapers'
// errors are the generator's. The parity tests of the renderers, which run
// each template beside its renderer, hold the escaping the generator
// chooses to html/template's.
//
// With the build tag tmplparity the content types are html/template's
// (types_parity.go), so a test can run a template and its renderer on the
// same data. No build of the binary sets it.
//
// It imports nothing of looprail.
package htmlsafe

// escgen runs before tmplgen, which type-checks this package.
//go:generate go run ./escgen escape_gen.go
