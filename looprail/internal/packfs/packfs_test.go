package packfs

import (
	"bytes"
	"io/fs"
	"testing"
	"testing/fstest"
)

// A pack served over the files a package embeds as they are reads as one
// tree: each file from where it is, and a folder both hold listing both.
func TestOverServesThePackBesideTheBase(t *testing.T) {
	built := fstest.MapFS{
		"assets/gen/a.js":       {Data: []byte("a")},
		"assets/gen/deep/b.js":  {Data: []byte("bb")},
		"assets/gen/skip.map":   {Data: []byte("no")},
		"assets/gen/deep/c.js":  {Data: []byte("ccc")},
		"assets/css/packed.css": {Data: []byte("p")},
	}
	data, err := Pack(built, func(name string) bool { return name != "assets/gen/skip.map" }, "assets")
	if err != nil {
		t.Fatal(err)
	}
	again, err := Pack(built, func(name string) bool { return name != "assets/gen/skip.map" }, "assets")
	if err != nil || !bytes.Equal(data, again) {
		t.Fatalf("two packs of the same files differ (%v)", err)
	}
	base := fstest.MapFS{
		"assets/page.tmpl":   {Data: []byte("page")},
		"assets/css/a.css":   {Data: []byte("css")},
		"assets/vendor/x.js": {Data: []byte("x")},
	}
	f := Over(base, data)
	if err := fstest.TestFS(f, "assets/page.tmpl", "assets/css/a.css", "assets/css/packed.css", "assets/vendor/x.js", "assets/gen/a.js", "assets/gen/deep/b.js", "assets/gen/deep/c.js"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Open("assets/gen/skip.map"); err == nil {
		t.Error("a file the pack left out opens")
	}
	if b, err := f.ReadFile("assets/gen/deep/c.js"); err != nil || string(b) != "ccc" {
		t.Errorf("assets/gen/deep/c.js reads %q, %v", b, err)
	}
	var walked []string
	err = fs.WalkDir(f, "assets", func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			walked = append(walked, p)
		}
		return err
	})
	if err != nil || len(walked) != 7 {
		t.Errorf("walking assets found %q, %v", walked, err)
	}
}

// A pack that does not decode fails the reads of what only it holds, and
// leaves the base's files readable.
func TestABrokenPackFailsOnlyItsOwnReads(t *testing.T) {
	f := Over(fstest.MapFS{"page.tmpl": {Data: []byte("page")}}, []byte("not gzip"))
	if b, err := f.ReadFile("page.tmpl"); err != nil || string(b) != "page" {
		t.Errorf("the base's file reads %q, %v", b, err)
	}
	if _, err := f.ReadFile("gen/a.js"); err == nil {
		t.Error("a broken pack serves a file")
	}
}
