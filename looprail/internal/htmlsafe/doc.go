// Package htmlsafe is what the renderers tmplgen writes need of
// html/template as they run, so the binary links neither template package:
// the content types HTML, CSS, JS, JSStr, URL, HTMLAttr and Srcset, which
// mark a value trusted in its context, and the escapers html/template adds
// to an action for the context the action is in, which a renderer calls in
// its place (Escapers). Every renderer, the text ones too, calls the
// template's methods and functions through Call, and takes the truth of a
// value of no static type with Truth, as text/template does.
//
// The escapers and what they read are html/template's own, copied from Go
// 1.27.5, under the Go licence, LICENSE, and kept as they are. The parity
// tests of the renderers, which run each template beside its renderer,
// fail when a Go release changes how html/template escapes.
//
// With the build tag tmplparity the content types are html/template's
// (types_parity.go), so a test can run a template and its renderer on the
// same data. No build of the binary sets it.
//
// It imports nothing of looprail.
package htmlsafe
