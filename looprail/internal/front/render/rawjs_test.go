package render

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// vendorDir is where the vendored scripts lie, under the repository's root:
// the only JavaScript the repository may hold, since every other script is
// strict TypeScript, which go generate compiles and Git ignores.
const vendorDir = "looprail/internal/front/render/assets/vendor/"

// TestRepoTracksNoRawJavaScript fails on a .js, .mjs or .cjs file that Git
// tracks, or would track, anywhere in the repository but the vendored
// scripts, so that no page script, test or helper is written in JavaScript
// again.
func TestRepoTracksNoRawJavaScript(t *testing.T) {
	t.Parallel()
	if found := rawJavaScript(t, filepath.Join("..", "..", "..", "..")); len(found) > 0 {
		t.Errorf("these files are JavaScript; write each as strict TypeScript, or vendor it in %s with its row in its README:\n%s", vendorDir, strings.Join(found, "\n"))
	}
}

// The ban sees a JavaScript file Git tracks, one it would track, one of
// each extension and one in the vendor folder that is not a vendored
// script, in a checkout and in a staged copy with no .git, and lets the
// vendored scripts and what Git ignores pass.
func TestTheRawJavaScriptBanFindsEachFile(t *testing.T) {
	t.Parallel()
	files := map[string]string{
		".gitignore":                 "gen/\n",
		"a/tracked.js":               "x();\n",
		"a/empty.mjs":                "",
		"b/new.cjs":                  "x();\n",
		"a/page.ts":                  "x();\n",
		"gen/compiled.js":            "x();\n",
		vendorDir + vendorScripts[0]: "x();\n",
		vendorDir + "unrecorded.js":  "x();\n",
	}
	want := []string{"a/empty.mjs", "a/tracked.js", "b/new.cjs", vendorDir + "unrecorded.js"}
	for _, checkout := range []bool{true, false} {
		root := t.TempDir()
		for name, src := range files {
			p := filepath.Join(root, filepath.FromSlash(name))
			if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		if checkout {
			git(t, root, "init", "-q")
			git(t, root, "add", "a/tracked.js", "a/empty.mjs")
		}
		if got := rawJavaScript(t, root); !slices.Equal(got, want) {
			t.Errorf("in a checkout %v, the ban found %v, want %v", checkout, got, want)
		}
	}
}

// rawJavaScript lists, sorted, the JavaScript files of the tree at root,
// by their paths under it, that Git tracks or would track, but the
// vendored scripts.
func rawJavaScript(t *testing.T, root string) []string {
	t.Helper()
	root, err := filepath.Abs(root)
	if err != nil {
		t.Fatal(err)
	}
	var args []string
	// A staged check runs in a copy of the tree with no .git, where every
	// file is one that would be tracked: an empty Git folder of the test's
	// own reads it, with the copy's .gitignore.
	if _, err := os.Stat(filepath.Join(root, ".git")); err != nil {
		dir := t.TempDir()
		git(t, dir, "init", "-q")
		args = append(args, "--git-dir", filepath.Join(dir, ".git"), "--work-tree", root)
	}
	args = append(args, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.js", "*.mjs", "*.cjs")
	out := git(t, root, args...)
	var found []string
	for name := range strings.SplitSeq(strings.TrimSuffix(out, "\x00"), "\x00") {
		if name != "" && !(strings.HasPrefix(name, vendorDir) && slices.Contains(vendorScripts, strings.TrimPrefix(name, vendorDir))) {
			found = append(found, name)
		}
	}
	slices.Sort(found)
	return found
}

// git runs git with args in dir and returns its output.
func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.Output()
	if err != nil {
		var stderr []byte
		if e := (*exec.ExitError)(nil); errors.As(err, &e) {
			stderr = e.Stderr
		}
		t.Fatalf("git %s: %v\n%s", strings.Join(args, " "), err, stderr)
	}
	return string(out)
}
