//go:build tmplparity

package htmlsafe

import "html/template"

// With the tmplparity tag the content types are html/template's, so a test
// can run a page's template and its generated renderer on the same data and
// compare the two byte for byte. No build of the binary sets the tag.
type (
	CSS      = template.CSS
	HTML     = template.HTML
	HTMLAttr = template.HTMLAttr
	JS       = template.JS
	JSStr    = template.JSStr
	URL      = template.URL
	Srcset   = template.Srcset
)
