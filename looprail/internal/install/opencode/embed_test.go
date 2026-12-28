package opencode

import (
	"encoding/json"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func files(t *testing.T, fsys fs.FS) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || strings.HasSuffix(p, ".go") {
			return err
		}
		b, err := fs.ReadFile(fsys, p)
		out[p] = string(b)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// TestFilesMatchFolder checks that the native and the embedded plugins
// together are every file in this folder, so a file added here is not left
// out of the binary; that each mode has only its own TUI and Desktop
// parts; and that its package.json and Desktop plugin.toml name only files
// it has.
func TestFilesMatchFolder(t *testing.T) {
	native, embedded, want := files(t, Files), files(t, Embedded), files(t, os.DirFS("."))
	got := map[string]bool{}
	for p := range native {
		got[p] = true
	}
	for p := range embedded {
		if p == "package.json" {
			p = "package-embedded.json"
		}
		got[p] = true
	}
	if !reflect.DeepEqual(slices.Sorted(maps.Keys(got)), slices.Sorted(maps.Keys(want))) {
		t.Errorf("embedded %v, folder %v", slices.Sorted(maps.Keys(got)), slices.Sorted(maps.Keys(want)))
	}
	for _, m := range []struct {
		files      map[string]string
		gui, tui   string
		caps       string
		notHere    []string
		manifestOf string
	}{
		{native, "gui", "src/tui.tsx", `capabilities = ["server-rpc"]`, []string{"src/tui-embedded.tsx", "gui-embedded/init.ts", "package-embedded.json"}, "package.json"},
		{embedded, "gui-embedded", "src/tui-embedded.tsx", `capabilities = ["server-rpc", "embeds", "terminal"]`, []string{"gui/init.ts", "package-embedded.json"}, "package-embedded.json"},
	} {
		if m.files["package.json"] != want[m.manifestOf] {
			t.Errorf("%s: package.json is not %s", m.gui, m.manifestOf)
		}
		for _, p := range m.notHere {
			if _, ok := m.files[p]; ok {
				t.Errorf("%s: has %s", m.gui, p)
			}
		}
		named := manifestPaths(t, m.files["package.json"])
		toml := m.files[m.gui+"/plugin.toml"]
		if e := regexp.MustCompile(`(?m)^entry = "(.+)"$`).FindStringSubmatch(toml); e != nil {
			named = append(named, path.Join(m.gui, e[1]))
		} else {
			t.Errorf("%s/plugin.toml names no entry", m.gui)
		}
		for _, p := range []string{"src/index.ts", m.tui} {
			if !slices.Contains(named, p) {
				t.Errorf("%s: package.json does not name %s", m.gui, p)
			}
		}
		for _, p := range named {
			if _, ok := m.files[p]; !ok {
				t.Errorf("%s: %s is named, and not embedded", m.gui, p)
			}
		}
		for _, w := range []string{`contract = "1.22"`, m.caps} {
			if !strings.Contains(toml, w) {
				t.Errorf("%s/plugin.toml has no %s", m.gui, w)
			}
		}
	}
}

// manifestPaths is every file path a package.json names.
func manifestPaths(t *testing.T, data string) []string {
	t.Helper()
	var manifest any
	if err := json.Unmarshal([]byte(data), &manifest); err != nil {
		t.Fatal(err)
	}
	var named []string
	var walk func(v any)
	walk = func(v any) {
		switch v := v.(type) {
		case string:
			if strings.HasPrefix(v, "./") && path.Ext(v) != "" {
				named = append(named, path.Clean(v))
			}
		case map[string]any:
			for _, e := range v {
				walk(e)
			}
		case []any:
			for _, e := range v {
				walk(e)
			}
		}
	}
	walk(manifest)
	return named
}

// sources is the plugin's TypeScript files, by their path in this folder.
func sources(t *testing.T) []string {
	t.Helper()
	var out []string
	for p := range files(t, os.DirFS(".")) {
		if strings.HasSuffix(p, ".ts") || strings.HasSuffix(p, ".tsx") {
			out = append(out, p)
		}
	}
	slices.Sort(out)
	return out
}

func tool(t *testing.T, name string) string {
	t.Helper()
	bin, err := exec.LookPath(name)
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatalf("%s not found; nix develop provides it", name)
		}
		t.Skipf("%s not found; run the test in nix develop", name)
	}
	return bin
}

// nodeTypes is the folder of @types/node: nix develop has none of its own,
// so it is the one of the pi package on PATH, as the pi extension's check
// finds it.
func nodeTypes(t *testing.T) string {
	t.Helper()
	bin := tool(t, "pi")
	real, err := filepath.EvalSymlinks(bin)
	if err != nil {
		t.Fatal(err)
	}
	types := filepath.Join(filepath.Dir(filepath.Dir(real)), "lib", "node_modules", "pi-monorepo", "node_modules", "@types")
	if _, err := os.Stat(filepath.Join(types, "node")); err != nil {
		t.Fatalf("pi at %s has no @types/node: %v", bin, err)
	}
	return types
}

// TestPluginTypeChecks runs tsc --noEmit on every source of the plugin.
// OpenCode ships no declarations for its plugin packages, only its
// compiled binary, so they are declared here as modules of any, and
// solid-js as far as the TUI uses it: what this checks is the plugin's own
// code, against the contexts its sources declare they use.
func TestPluginTypeChecks(t *testing.T) {
	tsc := tool(t, "tsc")
	types := nodeTypes(t)
	dir := t.TempDir()
	stub := filepath.Join(dir, "opencode.d.ts")
	var decls strings.Builder
	for _, m := range []string{"@opencode/plugin", "@opencode/plugin/rpc", "@opencode/plugin/tui"} {
		decls.WriteString("declare module " + strconvQuote(m) + ";\n")
	}
	decls.WriteString(`declare module "solid-js" {
	export function createSignal<T>(value: T): [() => T, (next: T | ((prev: T) => T)) => void];
	export function createEffect(fn: () => void): void;
	export function onCleanup(fn: () => void): void;
	export const For: (props: { each: readonly unknown[]; fallback?: unknown; children: (item: any) => unknown }) => unknown;
	export const Show: (props: { when: unknown; fallback?: unknown; children: unknown }) => unknown;
}
declare namespace JSX { interface IntrinsicElements { [name: string]: any } interface ElementChildrenAttribute { children: {} } type Element = any }
`)
	if err := os.WriteFile(stub, []byte(decls.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	var entries []string
	for _, p := range sources(t) {
		abs, err := filepath.Abs(p)
		if err != nil {
			t.Fatal(err)
		}
		entries = append(entries, abs)
	}
	config := map[string]any{
		"compilerOptions": map[string]any{
			"strict":                     true,
			"noEmit":                     true,
			"noUnusedLocals":             true,
			"target":                     "ES2023",
			"lib":                        []string{"ES2023"},
			"module":                     "ESNext",
			"moduleResolution":           "bundler",
			"allowImportingTsExtensions": true,
			"jsx":                        "preserve",
			"skipLibCheck":               true,
			"types":                      []string{"node"},
			"typeRoots":                  []string{types},
		},
		"files": append(entries, stub),
	}
	b, _ := json.Marshal(config)
	if err := os.WriteFile(filepath.Join(dir, "tsconfig.json"), b, 0o644); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(tsc, "-p", filepath.Join(dir, "tsconfig.json")).CombinedOutput()
	if err != nil {
		t.Fatalf("tsc: %v\n%s", err, out)
	}
}

// TestPluginLint lints the plugin's sources with biome under the linter
// rules of internal/front/biome.json, staged under the repo's git-ignored
// .tmp/ as the pi extension's lint says why.
func TestPluginLint(t *testing.T) {
	biome := tool(t, "biome")
	raw, err := os.ReadFile(filepath.Join("..", "..", "front", "biome.json"))
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]any
	if err := json.Unmarshal(raw, &config); err != nil {
		t.Fatal(err)
	}
	config["vcs"] = map[string]any{"enabled": false}
	delete(config, "files")
	delete(config, "plugins")
	b, err := json.Marshal(config)
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join("..", "..", "..", "..", ".tmp")
	if err := os.MkdirAll(root, 0o755); err != nil {
		t.Fatal(err)
	}
	dir, err := os.MkdirTemp(root, "opencode-lint-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	if err := os.WriteFile(filepath.Join(dir, "biome.json"), b, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, p := range sources(t) {
		src, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		to := filepath.Join(dir, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(to, src, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command(biome, "lint", "--colors=off", "--max-diagnostics=none", "--error-on-warnings", ".")
	cmd.Dir = dir
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("biome on the OpenCode plugin: %v\n%s", err, out)
	}
}

// TestSchemasAreJSONSchemas reads the RPC contract's schemas under node:
// every method has an object input and output, and the events and errors
// are the ones the contract names.
func TestSchemasAreJSONSchemas(t *testing.T) {
	schemas, err := filepath.Abs(filepath.Join("src", "schemas.ts"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	driver := filepath.Join(dir, "driver.ts")
	src := `import * as s from ` + strconvQuote("file://"+schemas) + `;
console.log(JSON.stringify({ methods: s.METHODS, errors: Object.keys(s.ERRORS), events: Object.keys(s.EVENTS) }));
`
	if err := os.WriteFile(driver, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(node(t), "--no-warnings", driver).CombinedOutput()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, out)
	}
	var got struct {
		Methods map[string]struct {
			Input, Output map[string]any
		}
		Errors, Events []string
	}
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	want := []string{
		"answerRequest", "askOperator", "closeTuiPty", "closeWebView", "controlRun", "getRun", "getStepLogs", "keepViews", "listLooprails", "listRuns",
		"openTuiPty", "openWebView", "resizeTuiPty", "resumeRun", "sendTuiPtyInput", "signalStep", "startRun", "tuiCommand",
	}
	if names := slices.Sorted(maps.Keys(got.Methods)); !slices.Equal(names, want) {
		t.Errorf("methods = %v, want %v", names, want)
	}
	for name, m := range got.Methods {
		if m.Input["type"] != "object" || m.Output["type"] != "object" {
			t.Errorf("%s: input %v, output %v", name, m.Input["type"], m.Output["type"])
		}
	}
	if !slices.Equal(got.Errors, []string{"not_found", "refused", "process_error"}) {
		t.Errorf("errors = %v", got.Errors)
	}
	if !slices.Equal(got.Events, []string{"run.updated", "request.opened", "request.closed", "run.ended", "pty.frame", "pty.closed"}) {
		t.Errorf("events = %v", got.Events)
	}
}
