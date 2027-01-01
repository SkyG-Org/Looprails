// Package tsbuild is how go generate builds a page's TypeScript, as its
// tsconfig.json says: where tsc writes the compiled scripts, and the hash
// of the sources they were compiled from. The stamp command writes both
// into the page's package, and a test binary that loads the package's
// scripts holds them to their sources with them (Fresh).
package tsbuild

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
)

// NotBuilt is what a person runs when a page's scripts are missing or older
// than their sources.
const NotBuilt = `the page's scripts are not built: run "go generate ./..." in looprail/ (or looprail-dev gen)`

// PackName is the pack stamp writes in a page's outDir, beside its scripts.
const PackName = "scripts.pack"

// Packs says whether stamp packs the file name of what it packs: every file
// but the pack itself, emitted declarations, the build info tsc keeps of a
// composite project, the record Build leaves and a file a write left half
// done.
func Packs(name string) bool {
	return path.Base(name) != PackName && !strings.HasSuffix(name, ".tmp") && !strings.HasSuffix(name, ".d.ts") && !strings.HasSuffix(name, ".tsbuildinfo") && !strings.HasSuffix(name, BuiltSuffix)
}

// Written is what of packed, the folders and files of a page's pack, lies
// outside out, its outDir: the files a person writes, which packfs.Fresh
// holds the pack to. Fresh holds the scripts tsc writes in out to their
// sources.
func Written(out string, packed []string) []string {
	var w []string
	for _, p := range packed {
		if p != out && !strings.HasPrefix(p, out+"/") {
			w = append(w, p)
		}
	}
	return w
}

// Config is what tsbuild reads of a tsconfig.json: its rootDir, its outDir,
// its tsBuildInfoFile, its include and exclude globs, each relative to the
// folder that holds it, whether it keeps build info (composite or
// incremental), and the folders of the projects it references, as
// ../common.
type Config struct {
	Dir           string
	RootDir       string
	OutDir        string
	BuildInfoFile string
	Incremental   bool
	Include       []string
	Exclude       []string
	References    []string
}

// Read reads the tsconfig.json in dir. Its Dir, and so every path it gives,
// is absolute, so the paths of two projects relate however far apart they
// are, as the site's and common/.
func Read(dir string) (Config, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return Config{}, err
	}
	b, err := os.ReadFile(filepath.Join(dir, "tsconfig.json"))
	if err != nil {
		return Config{}, err
	}
	var raw struct {
		CompilerOptions struct {
			RootDir         string `json:"rootDir"`
			OutDir          string `json:"outDir"`
			TsBuildInfoFile string `json:"tsBuildInfoFile"`
			Composite       bool   `json:"composite"`
			Incremental     bool   `json:"incremental"`
		} `json:"compilerOptions"`
		Include    []string `json:"include"`
		Exclude    []string `json:"exclude"`
		References []struct {
			Path string `json:"path"`
		} `json:"references"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return Config{}, fmt.Errorf("%s: %w", filepath.Join(dir, "tsconfig.json"), err)
	}
	o := raw.CompilerOptions
	c := Config{Dir: dir, RootDir: o.RootDir, OutDir: o.OutDir, BuildInfoFile: o.TsBuildInfoFile, Incremental: o.Composite || o.Incremental, Include: raw.Include, Exclude: raw.Exclude}
	for _, r := range raw.References {
		c.References = append(c.References, filepath.Join(dir, filepath.FromSlash(r.Path)))
	}
	if c.RootDir == "" || c.OutDir == "" {
		return Config{}, fmt.Errorf("%s sets no rootDir or no outDir", filepath.Join(dir, "tsconfig.json"))
	}
	return c, nil
}

// Root is the folder the compiled scripts keep their paths under.
func (c Config) Root() string { return filepath.Join(c.Dir, filepath.FromSlash(c.RootDir)) }

// Out is the folder tsc writes the compiled scripts to.
func (c Config) Out() string { return filepath.Join(c.Dir, filepath.FromSlash(c.OutDir)) }

// BuildInfo is the build info tsc keeps of the project, or "" when it keeps
// none: its tsBuildInfoFile, or where tsc puts it by default, the path of the
// tsconfig under the rootDir, in the outDir, with .tsbuildinfo for .json.
func (c Config) BuildInfo() string {
	switch {
	case !c.Incremental:
		return ""
	case c.BuildInfoFile != "":
		return filepath.Join(c.Dir, filepath.FromSlash(c.BuildInfoFile))
	}
	rel, err := filepath.Rel(c.Root(), filepath.Join(c.Dir, "tsconfig"))
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		rel = "tsconfig"
	}
	return filepath.Join(c.Out(), rel+".tsbuildinfo")
}

// Sources are the .ts files the tsconfig compiles, sorted, with the
// tsconfig.json itself first, then the tsconfig.json of each project it
// references, whose options make the declarations it reads. An include is
// a folder's **/*.ts, and an exclude is a folder's **/*<suffix>.
func (c Config) Sources() ([]string, error) {
	files, err := c.own()
	if err != nil {
		return nil, err
	}
	for _, r := range c.References {
		files = append(files, filepath.Join(r, "tsconfig.json"))
	}
	return files, nil
}

// Emits is where the builds of c and of the projects it references write the scripts of c's own sources and of each
// project it references in c's outDir, by path without .js or .d.ts: the
// scripts that belong there, and no other. A project referenced with
// another outDir writes there, so c does not emit those sources: it reads
// their declarations.
func (c Config) Emits() (map[string]bool, error) {
	emits := map[string]bool{}
	others := map[string]bool{}
	for _, dir := range c.References {
		r, err := Read(dir)
		if err != nil {
			return nil, err
		}
		files, err := r.own()
		if err != nil {
			return nil, err
		}
		same := filepath.Clean(r.Out()) == filepath.Clean(c.Out())
		for _, f := range files[1:] {
			if same {
				if err := emit(emits, r, f); err != nil {
					return nil, err
				}
			} else {
				others[filepath.Clean(f)] = true
			}
		}
	}
	files, err := c.own()
	if err != nil {
		return nil, err
	}
	for _, f := range files[1:] {
		if !others[filepath.Clean(f)] {
			if err := emit(emits, c, f); err != nil {
				return nil, err
			}
		}
	}
	return emits, nil
}

// emit adds to emits where c writes the script of the source f, unless it
// is a declaration, which tsc reads and never writes.
func emit(emits map[string]bool, c Config, f string) error {
	if strings.HasSuffix(f, ".d.ts") {
		return nil
	}
	rel, err := filepath.Rel(c.Root(), f)
	if err != nil {
		return err
	}
	emits[filepath.Join(c.Out(), strings.TrimSuffix(rel, ".ts"))] = true
	return nil
}

// own is Sources but for the referenced projects' tsconfig.json.
func (c Config) own() ([]string, error) {
	type excl struct {
		root   string
		suffix string
	}
	var excludes []excl
	for _, glob := range c.Exclude {
		base, suffix, ok := strings.Cut(glob, "**/*")
		if !ok || strings.ContainsAny(base+suffix, "*?") {
			return nil, fmt.Errorf("%s: the exclude %q is not a folder's **/*<suffix>", filepath.Join(c.Dir, "tsconfig.json"), glob)
		}
		excludes = append(excludes, excl{
			root:   filepath.Clean(filepath.Join(c.Dir, filepath.FromSlash(base))),
			suffix: suffix,
		})
	}
	excluded := func(p string) bool {
		clean := filepath.Clean(p)
		for _, e := range excludes {
			if !strings.HasSuffix(clean, e.suffix) {
				continue
			}
			rel, err := filepath.Rel(e.root, clean)
			if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				return true
			}
		}
		return false
	}
	seen := map[string]bool{}
	var files []string
	for _, glob := range c.Include {
		base, ok := strings.CutSuffix(glob, "**/*.ts")
		if !ok {
			return nil, fmt.Errorf("%s: the include %q is not a folder's **/*.ts", filepath.Join(c.Dir, "tsconfig.json"), glob)
		}
		err := filepath.WalkDir(filepath.Join(c.Dir, filepath.FromSlash(base)), func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || filepath.Ext(p) != ".ts" || excluded(p) || seen[p] {
				return err
			}
			seen[p] = true
			files = append(files, p)
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	slices.Sort(files)
	return append([]string{filepath.Join(c.Dir, "tsconfig.json")}, files...), nil
}

// Hash is the hash of the tsconfig.json in dir and of every source it
// compiles: each one's path under the tsconfig's root and its bytes.
func Hash(dir string) (string, error) {
	c, err := Read(dir)
	if err != nil {
		return "", err
	}
	files, err := c.Sources()
	if err != nil {
		return "", err
	}
	h := sha256.New()
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			return "", err
		}
		rel, err := filepath.Rel(c.Root(), f)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(h, "%s\x00%d\x00", filepath.ToSlash(rel), len(b))
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Prune removes each .js or .d.ts of c's outDir that the project of c does
// not write there (Emits): the script of a source gone, and a
// copy of a referenced project's script from before the page read its
// declarations in place of compiling it.
func Prune(c Config) error {
	out := c.Out()
	emits, err := c.Emits()
	if err != nil {
		return err
	}
	keep := map[string]bool{}
	for stem := range emits {
		abs, err := filepath.Abs(stem)
		if err != nil {
			return err
		}
		keep[abs] = true
	}
	var dirs []string
	err = filepath.WalkDir(out, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if p != out {
				dirs = append(dirs, p)
			}
			return nil
		}
		var stem string
		switch {
		case strings.HasSuffix(p, ".d.ts"):
			stem = strings.TrimSuffix(p, ".d.ts")
		case strings.HasSuffix(p, ".js"):
			stem = strings.TrimSuffix(p, ".js")
		default:
			return nil
		}
		abs, err := filepath.Abs(stem)
		if err != nil || keep[abs] {
			return err
		}
		return os.Remove(p)
	})
	if err != nil {
		return err
	}
	// A folder left with nothing in it, deepest first, goes too.
	for _, d := range slices.Backward(dirs) {
		if entries, err := os.ReadDir(d); err == nil && len(entries) == 0 {
			if err := os.Remove(d); err != nil {
				return err
			}
		}
	}
	return nil
}

// Passed says why the scripts of the tsconfig in dir, stamped built, are
// not those of a build that passed, or nil when they are: the record Build
// writes once tsc passes must hold built, and every script be there. So a
// stamp written on scripts tsc did not build fails, however it was made.
func Passed(dir, built string) error {
	c, err := Read(dir)
	if err != nil {
		return err
	}
	if err := builtAs(c, built); err != nil {
		return fmt.Errorf("%s: %w", NotBuilt, err)
	}
	return nil
}

// BuiltSuffix ends the name of the record Build leaves in a project's
// outDir, after the project's folder name, as common.built.
const BuiltSuffix = ".built"

// Build compiles the project of the tsconfig in dir with tsc -p, after
// each project it references, unless the last build of it is of what it is
// built from now. A build that passes leaves its Stamp in the project's
// outDir, as <folder>.built; a project whose record is its Stamp now, and
// every script of which (Emits) is there with its declaration, is built
// already, and tsc does not run for it. So a page's go generate builds the
// shared project once for every page that references it, and none again
// while nothing it is built from changes. It goes by the sources' bytes,
// never their times: a source changed in the same second as the last
// build is built. It is not tsc -b, whose check of times skips such a
// source.
//
// Before tsc runs, Build removes the project's build info (BuildInfo): with
// it, tsc -p writes only the scripts of the sources it changed, so a script
// deleted beside it would stay gone. A build whose scripts are still not all
// there after tsc fails, and leaves no record.
func Build(tsc, dir string) error {
	return build(func(dir string) error {
		cmd := exec.Command(tsc, "-p", dir)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		return cmd.Run()
	}, dir, map[string]bool{})
}

// build is Build with compile in place of tsc -p of a project's folder, so
// a test can give a stand-in that starts no tsc.
func build(compile func(dir string) error, dir string, seen map[string]bool) error {
	c, err := Read(dir)
	if err != nil {
		return err
	}
	if seen[c.Dir] {
		return nil
	}
	seen[c.Dir] = true
	for _, r := range c.References {
		if err := build(compile, r, seen); err != nil {
			return err
		}
	}
	now, err := Stamp(c.Dir)
	if err != nil {
		return err
	}
	if builtAs(c, now) == nil {
		return nil
	}
	if info := c.BuildInfo(); info != "" {
		if err := os.Remove(info); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	if err := compile(c.Dir); err != nil {
		return fmt.Errorf("tsc -p %s: %w", dir, err)
	}
	if err := emitted(c); err != nil {
		return fmt.Errorf("tsc -p %s passed but did not write every script: %w", dir, err)
	}
	return os.WriteFile(builtRecord(c), []byte(now+"\n"), 0o644)
}

func builtRecord(c Config) string { return filepath.Join(c.Out(), filepath.Base(c.Dir)+BuiltSuffix) }

// Built says why the scripts of c in its outDir are not those of its last
// build of its sources and tsc now, or nil when they are: its record must
// hold its Stamp now, and each script it writes be there with its
// declaration.
func Built(c Config) error {
	now, err := Stamp(c.Dir)
	if err != nil {
		return err
	}
	return builtAs(c, now)
}

func builtAs(c Config, now string) error {
	b, err := os.ReadFile(builtRecord(c))
	if err != nil {
		return err
	}
	if strings.TrimSpace(string(b)) != now {
		return fmt.Errorf("%s was built from other sources, or by another tsc", c.Dir)
	}
	return emitted(c)
}

// emitted says which script of c (Emits), or its declaration, is not in
// c's outDir, or nil when each is.
func emitted(c Config) error {
	emits, err := c.Emits()
	if err != nil {
		return err
	}
	for stem := range emits {
		for _, ext := range []string{".js", ".d.ts"} {
			if _, err := os.Stat(stem + ext); err != nil {
				return err
			}
		}
	}
	return nil
}

// ReadsTheBuildOf says why the page of the tsconfig in dir does not carry
// the one build of the shared project in shared, or nil when it does: its
// tsconfig must reference shared, and its outDir hold no script of one of
// shared's sources, so it reads their declarations and compiles none.
func ReadsTheBuildOf(dir, shared string) error {
	c, err := Read(dir)
	if err != nil {
		return err
	}
	want, err := filepath.Abs(shared)
	if err != nil {
		return err
	}
	found := false
	for _, r := range c.References {
		if abs, err := filepath.Abs(r); err == nil && abs == want {
			found = true
		}
	}
	if !found {
		return fmt.Errorf("%s references no %s: give it \"references\": [{\"path\": ...}] to the shared project, so it reads that build", filepath.Join(dir, "tsconfig.json"), shared)
	}
	r, err := Read(shared)
	if err != nil {
		return err
	}
	files, err := r.own()
	if err != nil {
		return err
	}
	for _, f := range files[1:] {
		if strings.HasSuffix(f, ".d.ts") {
			continue
		}
		rel, err := filepath.Rel(c.Root(), f)
		if err != nil {
			return err
		}
		js := filepath.Join(c.Out(), strings.TrimSuffix(rel, ".ts")+".js")
		if _, err := os.Stat(js); err == nil {
			return fmt.Errorf("%s compiles %s again: it carries the shared project's build", js, f)
		}
	}
	return nil
}

// Compiler is the tsc the dev shell puts first on PATH, by the file it is
// with every link resolved, as /nix/store/<hash>-typescript-7.0.2/bin/tsc:
// a path that names its version and its build. It is "" with no tsc.
// browsertest names a suite's tsc alike with its own copy, since it imports
// nothing of looprail; no build is held to both names.
func Compiler() string {
	p, err := exec.LookPath("tsc")
	if err != nil {
		return ""
	}
	if real, err := filepath.EvalSymlinks(p); err == nil {
		p = real
	}
	abs, err := filepath.Abs(p)
	if err != nil {
		return p
	}
	return abs
}

// Stamp is what stamp writes as builtFrom for the tsconfig in dir: its
// Hash, then the Compiler that compiled it, after a space.
func Stamp(dir string) (string, error) {
	h, err := Hash(dir)
	if err != nil {
		return "", err
	}
	return h + " " + Compiler(), nil
}

// Stale says why the scripts built from the tsconfig in dir, with the
// stamp built, are not those of its sources and its compiler now, or nil
// when they are. With no tsc on PATH it holds them to their sources alone.
func Stale(dir, built string) error { return stale(dir, filepath.ToSlash(dir), built) }

func stale(dir, name, built string) error {
	now, err := Hash(dir)
	if err != nil {
		return fmt.Errorf("%s: %w", NotBuilt, err)
	}
	hash, by, _ := strings.Cut(built, " ")
	if now != hash {
		return fmt.Errorf("%s: the sources of %s changed since the last build", NotBuilt, name)
	}
	if tsc := Compiler(); tsc != "" && tsc != by {
		return fmt.Errorf("%s: %s was compiled by %q, and tsc is now %q", NotBuilt, name, by, tsc)
	}
	return nil
}

// Fresh is Stale for the package that carries a page's scripts, which calls
// it as it loads them: sources is the page's tsconfig folder from the root
// of the module, and built the stamp stamp wrote. In a test binary it finds
// the module's root with packfs.Checkout, so a test of any package that
// loads the scripts, itself or through another package, fails on scripts
// older than their sources, or on scripts no build that passed wrote
// (Passed). Outside a test it checks nothing: a released binary carries no
// sources.
func Fresh(sources, built string) error {
	if !testing.Testing() {
		return nil
	}
	root, ok := packfs.Checkout()
	if !ok {
		return nil
	}
	dir := filepath.Join(root, filepath.FromSlash(sources))
	if err := stale(dir, sources, built); err != nil {
		return err
	}
	return Passed(dir, built)
}
