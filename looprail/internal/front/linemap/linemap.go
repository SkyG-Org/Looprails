// Package linemap draws the new looprail render: a looprail's definition,
// and every looprail it runs, as a metro line map on one self-contained,
// offline HTML page. looprail render writes it while the feature flag
// enable_new_render is on, in place of the page of internal/front/render.
//
// The page shows the definition only, never a run. It may import spec,
// spec/tmpl and packfs, and of internal/front/render only the theming
// accessors: Tokens, Sprite, ThemeHead, Favicon, SharedScript for the
// common/ modules, and Version. Its tests may use
// internal/front/render/browsertest. Nothing else of the old render's
// templates, page model, layout, scripts or styles is used here.
//
// The <body> of every page it writes carries data-render="linemap", which
// the old render's never does.
package linemap

import (
	"bytes"
	"html"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// Entry is one looprail file of a folder: the file it loaded, or the errors
// it did not load with.
type Entry struct {
	Path   string
	File   *spec.File
	Errors string
}

// HTML draws f, whose looprail steps must already be loaded.
func HTML(f *spec.File) ([]byte, error) {
	return page(f.Name), nil
}

// Folder draws the files of the folder at path as one page. A looprail
// step's path is relative to base, as it was when the files loaded.
func Folder(path, base string, entries []Entry) ([]byte, error) {
	return page(path), nil
}

// page is the placeholder the line map takes the place of: a page titled
// title that says it is not built yet.
func page(title string) []byte {
	var b bytes.Buffer
	b.WriteString("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>")
	b.WriteString(html.EscapeString(title))
	b.WriteString("</title>\n</head>\n<body data-render=\"linemap\">\n<p>looprail render: the new page is not built yet.</p>\n</body>\n</html>\n")
	return b.Bytes()
}
