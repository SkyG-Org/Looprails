// Package linemap builds the new render of a looprail definition, a metro
// line map, behind the enable_new_render feature flag. It may import spec,
// spec/tmpl, packfs and, of internal/front/render, only the theming
// accessors (Tokens, Sprite, ThemeHead, Favicon, SharedScript) and Version:
// nothing of the old render's page model, templates, layout or scripts.
//
// The page is drawn from one JSON value, the definition document, which Go
// builds from the loaded file and every looprail it runs, so the page
// parses no TOML. Every environment value and secret the file writes is
// masked here, as Hidden, so that none is anywhere in the written page.
package linemap

import (
	"encoding/json"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// Entry is a file of a folder: the looprail loaded, with the looprails its
// looprail steps run, or the errors that stopped it loading.
type Entry struct {
	Path   string
	File   *spec.File
	Errors string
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
	b := &builder{base: ".", files: d.Files}
	d.Root = b.file(f, nil)
	return d
}

func buildFolder(path, base string, entries []Entry) *Definition {
	d := newDefinition()
	b := &builder{base: base, files: d.Files}
	d.Folder = &FolderDef{Path: path, Entries: []EntryDef{}}
	for _, e := range entries {
		en := EntryDef{Path: e.Path, Errors: e.Errors}
		if e.File != nil {
			en.Key = b.file(e.File, nil)
		}
		d.Folder.Entries = append(d.Folder.Entries, en)
	}
	return d
}
