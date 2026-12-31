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
// but the pack itself, emitted declarations and a file a write left half done.
func Packs(name string) bool {
	return path.Base(name) != PackName && !strings.HasSuffix(name, ".tmp") && !strings.HasSuffix(name, ".d.ts")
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

// Config is what tsbuild reads of a tsconfig.json: its rootDir, its outDir
// and its include and exclude globs, each relative to the folder that holds it.
type Config struct {
	Dir     string
	RootDir string
	OutDir  string
	Include []string
	Exclude []string
}

// Read reads the tsconfig.json in dir.
func Read(dir string) (Config, error) {
	b, err := os.ReadFile(filepath.Join(dir, "tsconfig.json"))
	if err != nil {
		return Config{}, err
	}
	var raw struct {
		CompilerOptions struct {
			RootDir string `json:"rootDir"`
			OutDir  string `json:"outDir"`
		} `json:"compilerOptions"`
		Include []string `json:"include"`
		Exclude []string `json:"exclude"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return Config{}, fmt.Errorf("%s: %w", filepath.Join(dir, "tsconfig.json"), err)
	}
	c := Config{Dir: dir, RootDir: raw.CompilerOptions.RootDir, OutDir: raw.CompilerOptions.OutDir, Include: raw.Include, Exclude: raw.Exclude}
	if c.RootDir == "" || c.OutDir == "" {
		return Config{}, fmt.Errorf("%s sets no rootDir or no outDir", filepath.Join(dir, "tsconfig.json"))
	}
	return c, nil
}

// Root is the folder the compiled scripts keep their paths under.
func (c Config) Root() string { return filepath.Join(c.Dir, filepath.FromSlash(c.RootDir)) }

// Out is the folder tsc writes the compiled scripts to.
func (c Config) Out() string { return filepath.Join(c.Dir, filepath.FromSlash(c.OutDir)) }

// Sources are the .ts files the tsconfig compiles, sorted, with the
// tsconfig.json itself first. An include is a folder's **/*.ts, and an
// exclude is a folder's **/*<suffix>.
func (c Config) Sources() ([]string, error) {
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

// Compiler is the tsc the dev shell puts first on PATH, by the file it is
// with every link resolved, as /nix/store/<hash>-typescript-7.0.2/bin/tsc:
// a path that names its version and its build. It is "" with no tsc.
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
// older than their sources. Outside a test it checks nothing: a
// released binary carries no sources.
func Fresh(sources, built string) error {
	if !testing.Testing() {
		return nil
	}
	root, ok := packfs.Checkout()
	if !ok {
		return nil
	}
	return stale(filepath.Join(root, filepath.FromSlash(sources)), sources, built)
}
