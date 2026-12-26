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
//
// The page is drawn from one JSON value, the definition document, which Go
// builds from the loaded file and every looprail it runs, so the page
// parses no TOML. Every environment value and secret the file writes is
// masked here, as Hidden, so that none is anywhere in the written page.
//
// HTML and Folder write the one file: assets/page.html.tmpl, the shell,
// rendered by renderPage, which tmplgen writes from it,
// with the shared tokens and the page's own sheet in one style, the icon
// sprite, the definition document in one JSON block, and one script of the
// shared modules and the page's TypeScript, ../ts/linemap/, compiled by go
// generate (page.go). The scripts draw everything inside the shell from
// the document; nothing on the page is fetched. VISUALS.md maps each
// element the page draws to the field it shows and the function that
// draws it, and a browser test per row holds it.
package linemap

import (
	"encoding/json"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// Entry is one looprail file of a folder: the file it loaded, with the
// looprails its looprail steps run, or the errors it did not load with.
type Entry struct {
	Path   string
	File   *spec.File
	Errors string
}

// HTML draws f, whose looprail steps must already be loaded.
func HTML(f *spec.File) ([]byte, error) {
	return draw(f.Name, build(f))
}

// Folder draws the files of the folder at path as one page. A looprail
// step's path is relative to base, as it was when the files loaded.
func Folder(path, base string, entries []Entry) ([]byte, error) {
	return draw(path, buildFolder(path, base, entries))
}

// Document is the definition document of f, whose looprail steps must
// already be loaded, as JSON. Its <, > and & are escaped, so no </script
// or <!-- in it can end the block it is written into.
func Document(f *spec.File) ([]byte, error) {
	return json.Marshal(build(f))
}

// FolderDocument is the definition document of the files of the folder at
// path, as Document writes it. A looprail step's path is relative to base.
func FolderDocument(path, base string, entries []Entry) ([]byte, error) {
	return json.Marshal(buildFolder(path, base, entries))
}

func build(f *spec.File) *Definition {
	d := newDefinition()
	b := newBuilder(".", d.Files)
	d.Root = b.file(f, nil)
	b.finish()
	return d
}

func buildFolder(path, base string, entries []Entry) *Definition {
	d := newDefinition()
	b := newBuilder(base, d.Files)
	d.Folder = &FolderDef{Path: path, Entries: []EntryDef{}}
	for _, e := range entries {
		en := EntryDef{Path: e.Path, Errors: e.Errors}
		if e.File != nil {
			en.Key = b.file(e.File, nil)
		}
		d.Folder.Entries = append(d.Folder.Entries, en)
	}
	b.finish()
	return d
}
