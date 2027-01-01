// Package browsertest compiles strict TypeScript browser check scripts
// together with the shared testkit into JavaScript ready for injection into
// headless browser tests. Only tests import it. It imports nothing of looprail.
//
// A suite, the project of one check folder's tsconfig.json, is compiled
// once for every test binary of the checkout: its compiled scripts are kept
// in .tmp/tsbuild/<suite>/<key>/ of the module's root, key being the hash
// of all it is built from (suiteKey), and a binary that finds them there with that hash reads
// them, each held to the hash the build wrote of it, rather than run tsc.
// Each suite keeps its own program, so its own types: one suite's check
// cannot call what another declares.
package browsertest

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
	"sync"
	"testing"
)

type compiledSuite struct {
	shared     []string
	checks     map[string]string
	checkOrder []string
}

type cacheEntry struct {
	once  sync.Once
	suite *compiledSuite
	err   error
}

var (
	cacheMu sync.Mutex
	cache   = map[string]*cacheEntry{}
)

// CompileChecks compiles the strict TypeScript project in tsconfigDir once per
// test binary into a temporary directory and returns the compiled testkit
// followed by the requested check scripts (relative to tsconfigDir) joined as
// JavaScript ready for injection into a browser page. When scripts is empty,
// every compiled script in tsconfigDir is returned after any shared scripts.
func CompileChecks(t testing.TB, tsconfigDir string, scripts ...string) string {
	t.Helper()
	return assemble(t, tsconfigDir, suiteOf(t, tsconfigDir), true, scripts)
}

// Compiled is CompileChecks without the shared scripts: the check scripts
// named alone, for a page that carries the testkit already, as one a
// CompileChecks of this or another suite gave.
func Compiled(t testing.TB, tsconfigDir string, scripts ...string) string {
	t.Helper()
	if len(scripts) == 0 {
		t.Fatal("browsertest: Compiled needs the scripts to give")
	}
	return assemble(t, tsconfigDir, suiteOf(t, tsconfigDir), false, scripts)
}

// suiteOf is the project in tsconfigDir compiled, once per test binary.
func suiteOf(t testing.TB, tsconfigDir string) *compiledSuite {
	t.Helper()
	tsc := lookTSC(t)
	absDir, err := filepath.Abs(tsconfigDir)
	if err != nil {
		t.Fatalf("browsertest: resolve %s: %v", tsconfigDir, err)
	}
	// Stat the tsconfig and its included TypeScript sources in the Go process
	// so go test's build/test cache invalidates when any .ts file changes.
	touchSources(t, absDir)

	entry := cacheEntryFor(absDir)
	entry.once.Do(func() {
		entry.suite, entry.err = buildSuite(tscCompiler(tsc), absDir)
	})
	if entry.err != nil {
		t.Fatalf("browsertest: %v", entry.err)
	}
	return entry.suite
}

func lookTSC(t testing.TB) string {
	t.Helper()
	tsc, err := exec.LookPath("tsc")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("tsc not found; nix develop provides it")
		}
		t.Skip("tsc not found; run the test in nix develop")
	}
	return tsc
}

func cacheEntryFor(absDir string) *cacheEntry {
	cacheMu.Lock()
	defer cacheMu.Unlock()
	if e, ok := cache[absDir]; ok {
		return e
	}
	e := &cacheEntry{}
	cache[absDir] = e
	return e
}

type tsconfig struct {
	CompilerOptions struct {
		RootDir string `json:"rootDir"`
	} `json:"compilerOptions"`
	Include []string `json:"include"`
	Exclude []string `json:"exclude"`
}

func readTSConfig(absDir string) (tsconfig, error) {
	path := filepath.Join(absDir, "tsconfig.json")
	b, err := os.ReadFile(path)
	if err != nil {
		return tsconfig{}, err
	}
	var cfg tsconfig
	if err := json.Unmarshal(b, &cfg); err != nil {
		return tsconfig{}, fmt.Errorf("%s: %w", path, err)
	}
	if len(cfg.Include) == 0 {
		cfg.Include = []string{"**/*.ts"}
	}
	return cfg, nil
}

func touchSources(t testing.TB, absDir string) {
	t.Helper()
	cfg, err := readTSConfig(absDir)
	if err != nil {
		t.Fatalf("browsertest: %v", err)
	}
	files, err := collectSources(absDir, cfg)
	if err != nil {
		t.Fatalf("browsertest: %v", err)
	}
	for _, f := range files {
		if _, err := os.Stat(f); err != nil {
			t.Fatalf("browsertest: stat %s: %v", f, err)
		}
	}
}

// collectSources lists the TypeScript files cfg includes and does not
// exclude, as tsc does for the forms a check folder's tsconfig.json uses:
// an include of a file, of a folder's *.ts or of its **/*.ts, and an
// exclude of a folder's *<suffix> or **/*<suffix>. It fails on an exclude
// of any other form, which it would read otherwise than tsc does.
func collectSources(absDir string, cfg tsconfig) ([]string, error) {
	type exclusion struct {
		dir, suffix string
		deep        bool
	}
	var exclusions []exclusion
	for _, pattern := range cfg.Exclude {
		dir, name := path.Split(pattern)
		folder, deep := strings.CutSuffix(dir, "**/")
		suffix, ok := strings.CutPrefix(name, "*")
		if !ok || suffix == "" || strings.ContainsAny(suffix, "*?[") || strings.ContainsAny(folder, "*?[") {
			return nil, fmt.Errorf("%s: the exclude %q is not a folder's *<suffix> or **/*<suffix>", filepath.Join(absDir, "tsconfig.json"), pattern)
		}
		exclusions = append(exclusions, exclusion{filepath.Join(absDir, filepath.FromSlash(folder)), suffix, deep})
	}
	excluded := func(p string) bool {
		for _, e := range exclusions {
			rel, err := filepath.Rel(e.dir, p)
			if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				continue
			}
			if strings.HasSuffix(rel, e.suffix) && (e.deep || !strings.ContainsRune(rel, filepath.Separator)) {
				return true
			}
		}
		return false
	}
	seen := map[string]bool{}
	var files []string
	add := func(p string) {
		p = filepath.Clean(p)
		if !seen[p] && !excluded(p) {
			seen[p] = true
			files = append(files, p)
		}
	}
	for _, pattern := range cfg.Include {
		if base, ok := strings.CutSuffix(pattern, "**/*.ts"); ok {
			root := filepath.Join(absDir, filepath.FromSlash(base))
			err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
				if err != nil {
					return err
				}
				if d.IsDir() {
					return nil
				}
				if strings.HasSuffix(p, ".ts") {
					add(p)
				}
				return nil
			})
			if err != nil {
				return nil, err
			}
			continue
		}
		if base, ok := strings.CutSuffix(pattern, "*.ts"); ok {
			matches, err := filepath.Glob(filepath.Join(absDir, filepath.FromSlash(base), "*.ts"))
			if err != nil {
				return nil, err
			}
			for _, m := range matches {
				add(m)
			}
			continue
		}
		p := filepath.Join(absDir, filepath.FromSlash(pattern))
		if _, err := os.Stat(p); err != nil {
			return nil, err
		}
		add(p)
	}
	slices.Sort(files)
	return files, nil
}

// layout is what tsc compiles of the project in absDir and how: its
// tsconfig, every source it reads, the scripts it emits (the sources but
// the .d.ts), the folder they keep their paths under, and tsc's arguments
// but the folder it writes to.
type layout struct {
	cfg     tsconfig
	sources []string
	impl    []string
	rootDir string
	args    []string
}

func layoutOf(absDir string) (layout, error) {
	cfg, err := readTSConfig(absDir)
	if err != nil {
		return layout{}, err
	}
	allSources, err := collectSources(absDir, cfg)
	if err != nil {
		return layout{}, err
	}
	var implSources []string
	for _, f := range allSources {
		if !strings.HasSuffix(f, ".d.ts") {
			implSources = append(implSources, f)
		}
	}
	if len(implSources) == 0 {
		return layout{}, fmt.Errorf("%s: no TypeScript implementation files matched", absDir)
	}
	rootDir := commonDir(implSources)
	args := []string{"-p", absDir, "--noEmit", "false"}
	if cfg.CompilerOptions.RootDir != "" {
		rootDir = filepath.Clean(filepath.Join(absDir, filepath.FromSlash(cfg.CompilerOptions.RootDir)))
	} else {
		args = append(args, "--rootDir", rootDir)
	}
	return layout{cfg: cfg, sources: allSources, impl: implSources, rootDir: rootDir, args: args}, nil
}

// compiler is what builds a suite: its id, which names it in the suite's
// key, and run, which runs it with tsc's arguments. tscCompiler gives
// tsc; a test of the store gives a stand-in.
type compiler struct {
	id  string
	run func(args ...string) ([]byte, error)
}

// tscCompiler is the tsc of path, by the file it is with every link
// resolved, as /nix/store/<hash>-typescript-7.0.2/lib/typescript/tsc: a
// path that names its version and its build, so another tsc gives another
// key. tsbuild.Compiler names the pages' tsc alike, and this copy of it is
// deliberate: this package imports nothing of looprail, and tsbuild imports
// packfs. The two need not agree, since no build is held to the other's
// id: the suite's key holds this one, a page's stamp tsbuild's.
func tscCompiler(tsc string) compiler {
	id := tsc
	if real, err := filepath.EvalSymlinks(id); err == nil {
		id = real
	}
	if abs, err := filepath.Abs(id); err == nil {
		id = abs
	}
	return compiler{id: id, run: func(args ...string) ([]byte, error) { return exec.Command(tsc, args...).CombinedOutput() }}
}

// compileLayout has c build l into outDir and reads the scripts it wrote.
func compileLayout(c compiler, absDir string, l layout, outDir string) (*compiledSuite, error) {
	if out, err := c.run(append(slices.Clone(l.args), "--outDir", outDir)...); err != nil {
		return nil, fmt.Errorf("tsc -p %s: %w\n%s", absDir, err, out)
	}
	return readSuite(absDir, l, outDir, nil)
}

// readSuite reads the scripts tsc wrote to outDir for l. With sums, each
// must have the hash sums gives it, by its path under outDir.
func readSuite(absDir string, l layout, outDir string, sums map[string]string) (*compiledSuite, error) {
	suite := &compiledSuite{checks: map[string]string{}}
	for _, src := range l.impl {
		relRoot, err := filepath.Rel(l.rootDir, src)
		if err != nil {
			return nil, err
		}
		rel := strings.TrimSuffix(relRoot, ".ts") + ".js"
		jsPath := filepath.Join(outDir, rel)
		b, err := os.ReadFile(jsPath)
		if err != nil {
			return nil, fmt.Errorf("read compiled output for %s (%s): %w", src, jsPath, err)
		}
		if sums != nil {
			if want := sums[filepath.ToSlash(rel)]; want == "" || want != sum(b) {
				return nil, fmt.Errorf("%s is not what the build of its suite wrote", jsPath)
			}
		}
		relDir, err := filepath.Rel(absDir, src)
		if err != nil {
			return nil, err
		}
		slashed := filepath.ToSlash(relDir)
		if slashed == ".." || strings.HasPrefix(slashed, "../") {
			suite.shared = append(suite.shared, string(b))
		} else {
			suite.checks[slashed] = string(b)
			suite.checkOrder = append(suite.checkOrder, slashed)
		}
	}
	return suite, nil
}

func sum(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

// suiteKey is the hash of all a suite's compiled scripts are built from:
// the compiler, its arguments, the tsconfig.json and every source tsc
// reads for it, the declarations of the pages and the testkit among them,
// each by its path from module and its bytes. A source added, changed or
// deleted, another tsc or another option gives another key.
func suiteKey(c compiler, module, absDir string, l layout) (string, error) {
	h := sha256.New()
	rel := func(p string) string {
		if r, err := filepath.Rel(module, p); err == nil {
			return filepath.ToSlash(r)
		}
		return p
	}
	fmt.Fprintf(h, "tsc\x00%s\x00", c.id)
	for _, a := range l.args {
		fmt.Fprintf(h, "arg\x00%s\x00", rel(a))
	}
	for _, f := range append([]string{filepath.Join(absDir, "tsconfig.json")}, l.sources...) {
		b, err := os.ReadFile(f)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(h, "file\x00%s\x00%d\x00", rel(f), len(b))
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// StoreDir is the folder of the module's root, which Git ignores, that
// keeps the suites' compiled scripts for every test binary.
const StoreDir = ".tmp/tsbuild"

// built is what a suite's build writes beside its scripts, in built.json:
// its key and the hash of each script, by its path under out/.
type built struct {
	Key     string            `json:"key"`
	Scripts map[string]string `json:"scripts"`
}

// buildSuite is the suite of absDir, read from the store when a build of
// its key is there and whole, or compiled there by tsc otherwise. Out of
// a module, as for a suite in a temporary folder, it is compiled for the
// binary alone.
func buildSuite(c compiler, absDir string) (*compiledSuite, error) {
	l, err := layoutOf(absDir)
	if err != nil {
		return nil, err
	}
	module, ok := moduleOf(absDir)
	if !ok {
		dir, err := os.MkdirTemp("", "looprail-checks-")
		if err != nil {
			return nil, err
		}
		defer os.RemoveAll(dir)
		return compileLayout(c, absDir, l, dir)
	}
	key, err := suiteKey(c, module, absDir, l)
	if err != nil {
		return nil, err
	}
	store := filepath.Join(module, filepath.FromSlash(StoreDir))
	if err := os.MkdirAll(store, 0o755); err != nil {
		return nil, err
	}
	suiteDir := filepath.Join(store, suiteName(module, absDir))
	if err := os.MkdirAll(suiteDir, 0o755); err != nil {
		return nil, err
	}
	dir := filepath.Join(suiteDir, key[:32])
	if suite, err := readBuilt(absDir, l, dir, key); err == nil {
		return suite, nil
	}
	tmp, err := os.MkdirTemp(suiteDir, tmpPrefix)
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	out := filepath.Join(tmp, "out")
	suite, err := compileLayout(c, absDir, l, out)
	if err != nil {
		return nil, err
	}
	b := built{Key: key, Scripts: map[string]string{}}
	err = filepath.WalkDir(out, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(out, p)
		b.Scripts[filepath.ToSlash(rel)] = sum(data)
		return err
	})
	if err != nil {
		return nil, err
	}
	manifest, err := json.Marshal(b)
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(tmp, "built.json"), manifest, 0o644); err != nil {
		return nil, err
	}
	// Another binary may have built the same key first: its build is then
	// the one kept, as this one is the same. A build there that is not
	// whole, as one changed after it was written, gives way to this one.
	if err := os.Rename(tmp, dir); err != nil {
		if _, whole := readBuilt(absDir, l, dir, key); whole == nil {
			return suite, nil
		}
		if err := os.RemoveAll(dir); err != nil {
			return nil, err
		}
		if err := os.Rename(tmp, dir); err != nil {
			return suite, nil
		}
	}
	prune(suiteDir, dir)
	return suite, nil
}

// readBuilt reads the build of key in dir, failing unless it is whole:
// its built.json of that key, and each script as it wrote it.
func readBuilt(absDir string, l layout, dir, key string) (*compiledSuite, error) {
	raw, err := os.ReadFile(filepath.Join(dir, "built.json"))
	if err != nil {
		return nil, err
	}
	var b built
	if err := json.Unmarshal(raw, &b); err != nil {
		return nil, err
	}
	if b.Key != key {
		return nil, fmt.Errorf("%s holds the build of another key", dir)
	}
	return readSuite(absDir, l, filepath.Join(dir, "out"), b.Scripts)
}

// tmpPrefix starts the name of a build still being written in a suite's
// folder of the store.
const tmpPrefix = ".tmp-"

// prune removes the other builds of the suite whose folder is suiteDir,
// which no source now gives, but keep and those still being written.
func prune(suiteDir, keep string) {
	entries, err := os.ReadDir(suiteDir)
	if err != nil {
		return
	}
	for _, e := range entries {
		p := filepath.Join(suiteDir, e.Name())
		if p != keep && !strings.HasPrefix(e.Name(), tmpPrefix) {
			os.RemoveAll(p)
		}
	}
}

// suiteName is the name of the suite's folder of the store: its folder
// from the module's root as one readable name, then the hash of that path,
// so two folders whose readable names are alike, as a/b_c and a_b/c, keep
// folders of their own.
func suiteName(module, absDir string) string {
	rel, err := filepath.Rel(module, absDir)
	if err != nil {
		rel = absDir
	}
	rel = filepath.ToSlash(rel)
	h := sha256.Sum256([]byte(rel))
	return strings.NewReplacer("/", "_", ".", "_").Replace(rel) + "-" + hex.EncodeToString(h[:6])
}

// moduleOf is the root of the Go module that holds dir: the nearest folder
// up from it with a go.mod.
func moduleOf(dir string) (string, bool) {
	for d := dir; ; d = filepath.Dir(d) {
		if _, err := os.Stat(filepath.Join(d, "go.mod")); err == nil {
			return d, true
		}
		if filepath.Dir(d) == d {
			return "", false
		}
	}
}

func commonDir(files []string) string {
	dir := filepath.Dir(files[0])
	for _, f := range files[1:] {
		other := filepath.Dir(f)
		for dir != other {
			rel, err := filepath.Rel(dir, other)
			if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				break
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	return dir
}

func assemble(t testing.TB, tsconfigDir string, suite *compiledSuite, shared bool, scripts []string) string {
	t.Helper()
	var parts []string
	if shared {
		parts = append(parts, suite.shared...)
	}
	if len(scripts) == 0 {
		for _, k := range suite.checkOrder {
			parts = append(parts, suite.checks[k])
		}
		return strings.Join(parts, "\n")
	}
	for _, name := range scripts {
		key := filepath.ToSlash(filepath.Clean(name))
		js, ok := suite.checks[key]
		if !ok {
			t.Fatalf("browsertest: script %q not compiled by %s (available: %s)", name, tsconfigDir, strings.Join(suite.checkOrder, ", "))
		}
		parts = append(parts, js)
	}
	return strings.Join(parts, "\n")
}
