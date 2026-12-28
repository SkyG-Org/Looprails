// Package browsertest compiles strict TypeScript browser check scripts
// together with the shared testkit into JavaScript ready for injection into
// headless browser tests. Only tests import it. It imports nothing of looprail.
package browsertest

import (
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
		entry.suite, entry.err = compileSuite(tsc, absDir, t.TempDir())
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

func compileSuite(tsc, absDir, outDir string) (*compiledSuite, error) {
	cfg, err := readTSConfig(absDir)
	if err != nil {
		return nil, err
	}
	allSources, err := collectSources(absDir, cfg)
	if err != nil {
		return nil, err
	}
	var implSources []string
	for _, f := range allSources {
		if !strings.HasSuffix(f, ".d.ts") {
			implSources = append(implSources, f)
		}
	}
	if len(implSources) == 0 {
		return nil, fmt.Errorf("%s: no TypeScript implementation files matched", absDir)
	}

	rootDir := commonDir(implSources)
	args := []string{"-p", absDir, "--noEmit", "false", "--outDir", outDir}
	if cfg.CompilerOptions.RootDir != "" {
		rootDir = filepath.Clean(filepath.Join(absDir, filepath.FromSlash(cfg.CompilerOptions.RootDir)))
	} else {
		args = append(args, "--rootDir", rootDir)
	}

	cmd := exec.Command(tsc, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return nil, fmt.Errorf("tsc -p %s: %w\n%s", absDir, err, out)
	}

	suite := &compiledSuite{checks: map[string]string{}}
	for _, src := range implSources {
		relRoot, err := filepath.Rel(rootDir, src)
		if err != nil {
			return nil, err
		}
		jsPath := filepath.Join(outDir, strings.TrimSuffix(relRoot, ".ts")+".js")
		b, err := os.ReadFile(jsPath)
		if err != nil {
			return nil, fmt.Errorf("read compiled output for %s (%s): %w", src, jsPath, err)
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
