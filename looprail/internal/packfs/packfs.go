// Package packfs packs the files under folders into one gzip stream, which
// go generate writes and a binary embeds in place of the files: text files
// compress far better together than one by one. Over serves a pack back
// beside the files a package embeds as they are, decoding it on first use,
// so a command that reads none of it never pays for it. Fresh holds a pack
// to its files in a test binary, so no test runs on a stale one. It imports
// nothing of looprail.
package packfs

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// NotPacked is what a person runs when a pack is missing or older than its
// files.
const NotPacked = `the packed files are not built: run "go generate ./..." in looprail/ (or looprail-dev gen)`

// Pack is the files under each root in fsys, each by its path in fsys, as
// one gzip stream. The same files always give the same bytes. keep picks
// the files it packs; nil packs them all.
func Pack(fsys fs.FS, keep func(name string) bool, roots ...string) ([]byte, error) {
	var buf bytes.Buffer
	zw, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return nil, err
	}
	for _, root := range roots {
		err = fs.WalkDir(fsys, root, func(name string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || keep != nil && !keep(name) {
				return err
			}
			b, err := fs.ReadFile(fsys, name)
			if err != nil {
				return err
			}
			for _, part := range [][]byte{[]byte(name), b} {
				zw.Write(binary.AppendUvarint(nil, uint64(len(part))))
				zw.Write(part)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// unpack is the files of a pack, by path.
func unpack(data []byte) (map[string][]byte, error) {
	zr, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	r := bufio.NewReader(zr)
	files := map[string][]byte{}
	for {
		name, err := record(r)
		if errors.Is(err, io.EOF) {
			return files, nil
		}
		if err != nil {
			return nil, err
		}
		b, err := record(r)
		if err != nil {
			return nil, fmt.Errorf("packfs: %s: %w", name, io.ErrUnexpectedEOF)
		}
		if !fs.ValidPath(string(name)) {
			return nil, fmt.Errorf("packfs: %q is no path of a file", name)
		}
		files[string(name)] = b
	}
}

func record(r *bufio.Reader) ([]byte, error) {
	n, err := binary.ReadUvarint(r)
	if err != nil {
		return nil, err
	}
	b := make([]byte, n)
	if _, err := io.ReadFull(r, b); err != nil {
		return nil, io.ErrUnexpectedEOF
	}
	return b, nil
}

// Fresh says why packed, the pack the package in the folder pkg embeds, does
// not hold the files under roots as they are now, or nil when it does. pkg
// and the roots are from the root of the module and of pkg; keep picks the
// files, as for Pack. Only in a test binary does it check, as tsbuild.Fresh
// does, finding the module's root with Checkout: a released binary carries
// no files to hold it to.
//
// The roots are the files a person writes. The rest of the pack, the
// scripts tsc compiles, tsbuild.Fresh holds to their sources: a go generate
// that runs beside the test, as a check does, rewrites those scripts in
// place, so reading them here could find one half written.
func Fresh(pkg string, packed []byte, keep func(name string) bool, roots ...string) error {
	if !testing.Testing() {
		return nil
	}
	root, ok := Checkout()
	if !ok {
		return nil
	}
	now, err := Pack(os.DirFS(filepath.Join(root, filepath.FromSlash(pkg))), keep, roots...)
	if err != nil {
		return fmt.Errorf("%s: %w", NotPacked, err)
	}
	want, err := unpack(now)
	if err != nil {
		return fmt.Errorf("%s: %w", NotPacked, err)
	}
	got, err := unpack(packed)
	if err != nil {
		return fmt.Errorf("%s: %w", NotPacked, err)
	}
	maps.DeleteFunc(got, func(name string, _ []byte) bool {
		return !slices.ContainsFunc(roots, func(r string) bool { return name == r || strings.HasPrefix(name, r+"/") })
	})
	if !maps.EqualFunc(got, want, bytes.Equal) {
		return fmt.Errorf("%s: the files of %s changed since the last build", NotPacked, pkg)
	}
	return nil
}

// Checkout is the root of the module this test binary was built from: from
// the path this file was compiled at, or under -trimpath from the folder
// the test runs in. It is not found when neither is in the checkout, as in
// a test binary that runs itself as the command in a temporary folder
// after -trimpath; the first run of that binary, in its package's folder,
// checked already.
func Checkout() (string, bool) {
	var from []string
	if _, file, _, ok := runtime.Caller(0); ok && filepath.IsAbs(file) {
		from = append(from, filepath.Dir(file))
	}
	if here, err := os.Getwd(); err == nil {
		from = append(from, here)
	}
	for _, dir := range from {
		if root, err := ModuleRoot(dir); err == nil {
			return root, true
		}
	}
	return "", false
}

// ModuleRoot is the folder of the go.mod that holds dir.
func ModuleRoot(dir string) (string, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	for d := dir; ; d = filepath.Dir(d) {
		if _, err := os.Stat(filepath.Join(d, "go.mod")); err == nil {
			return d, nil
		}
		if filepath.Dir(d) == d {
			return "", fmt.Errorf("no go.mod holds %s", dir)
		}
	}
}

// FS is the files of a base FS and of a pack together. A path both hold
// is the base's, and a folder lists what each holds in it.
type FS struct {
	base   fs.FS
	packed func() (*tree, error)
}

// Over serves the files of base and of the pack data, which Pack wrote. A
// pack that does not decode fails every read of a path the base does not
// hold.
func Over(base fs.FS, data []byte) *FS {
	return &FS{base: base, packed: sync.OnceValues(func() (*tree, error) {
		files, err := unpack(data)
		if err != nil {
			return nil, err
		}
		return newTree(files), nil
	})}
}

// Open serves the files of the pack data alone.
func Open(data []byte) *FS { return Over(embed.FS{}, data) }

// Open opens name in the base, or else in the pack. A folder of both lists
// the entries of both.
func (f *FS) Open(name string) (fs.File, error) {
	if !fs.ValidPath(name) {
		return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrInvalid}
	}
	file, err := f.base.Open(name)
	if err == nil {
		st, err := file.Stat()
		if err != nil || !st.IsDir() {
			return file, nil
		}
		if t, err := f.packed(); err == nil && t.dirs[name] != nil {
			file.Close()
			return &dir{name: name, entries: f.entries(t, name)}, nil
		}
		return file, nil
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	t, err := f.packed()
	if err != nil {
		return nil, &fs.PathError{Op: "open", Path: name, Err: err}
	}
	if b, ok := t.files[name]; ok {
		return &file1{name: name, r: bytes.NewReader(b), size: int64(len(b))}, nil
	}
	if _, ok := t.dirs[name]; ok {
		return &dir{name: name, entries: f.entries(t, name)}, nil
	}
	return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrNotExist}
}

// ReadFile is the bytes of name, as Open finds it.
func (f *FS) ReadFile(name string) ([]byte, error) {
	if b, err := fs.ReadFile(f.base, name); err == nil || !errors.Is(err, fs.ErrNotExist) {
		return b, err
	}
	t, err := f.packed()
	if err != nil {
		return nil, &fs.PathError{Op: "read", Path: name, Err: err}
	}
	if b, ok := t.files[name]; ok {
		return slices.Clone(b), nil
	}
	return nil, &fs.PathError{Op: "read", Path: name, Err: fs.ErrNotExist}
}

// ReadDir lists the folder name of the base and of the pack, by name.
func (f *FS) ReadDir(name string) ([]fs.DirEntry, error) {
	t, err := f.packed()
	if err != nil {
		return nil, &fs.PathError{Op: "readdir", Path: name, Err: err}
	}
	if _, ok := t.dirs[name]; !ok {
		return fs.ReadDir(f.base, name)
	}
	return f.entries(t, name), nil
}

func (f *FS) entries(t *tree, name string) []fs.DirEntry {
	out, _ := fs.ReadDir(f.base, name)
	for _, e := range t.dirs[name] {
		if !slices.ContainsFunc(out, func(o fs.DirEntry) bool { return o.Name() == e.Name() }) {
			out = append(out, e)
		}
	}
	slices.SortFunc(out, func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })
	return out
}

// tree is a pack's files and the folders that hold them, each folder's
// entries sorted by name.
type tree struct {
	files map[string][]byte
	dirs  map[string][]fs.DirEntry
}

func newTree(files map[string][]byte) *tree {
	t := &tree{files: files, dirs: map[string][]fs.DirEntry{}}
	seen := map[string]bool{}
	for _, name := range slices.Sorted(maps.Keys(files)) {
		child, isDir := name, false
		for child != "." {
			parent := path.Dir(child)
			if !seen[child] {
				seen[child] = true
				e := info{name: path.Base(child), dir: isDir}
				if !isDir {
					e.size = int64(len(files[child]))
				}
				t.dirs[parent] = append(t.dirs[parent], e)
			}
			child, isDir = parent, true
		}
	}
	for _, entries := range t.dirs {
		slices.SortFunc(entries, func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })
	}
	return t
}

// info describes a file or a folder of a pack, as its entry and its Stat.
type info struct {
	name string
	size int64
	dir  bool
}

func (i info) Name() string { return i.name }
func (i info) Size() int64  { return i.size }
func (i info) Mode() fs.FileMode {
	if i.dir {
		return fs.ModeDir | 0o555
	}
	return 0o444
}
func (i info) ModTime() time.Time         { return time.Time{} }
func (i info) IsDir() bool                { return i.dir }
func (i info) Sys() any                   { return nil }
func (i info) Type() fs.FileMode          { return i.Mode().Type() }
func (i info) Info() (fs.FileInfo, error) { return i, nil }

type file1 struct {
	name string
	r    *bytes.Reader
	size int64
}

func (f *file1) Stat() (fs.FileInfo, error) {
	return info{name: path.Base(f.name), size: f.size}, nil
}
func (f *file1) Read(b []byte) (int, error) { return f.r.Read(b) }
func (f *file1) Close() error               { return nil }

type dir struct {
	name    string
	entries []fs.DirEntry
	at      int
}

func (d *dir) Stat() (fs.FileInfo, error) { return info{name: path.Base(d.name), dir: true}, nil }
func (d *dir) Read([]byte) (int, error) {
	return 0, &fs.PathError{Op: "read", Path: d.name, Err: errors.New("is a directory")}
}
func (d *dir) Close() error { return nil }

func (d *dir) ReadDir(n int) ([]fs.DirEntry, error) {
	rest := d.entries[d.at:]
	if n <= 0 {
		d.at = len(d.entries)
		return rest, nil
	}
	if len(rest) == 0 {
		return nil, io.EOF
	}
	rest = rest[:min(n, len(rest))]
	d.at += len(rest)
	return rest, nil
}
