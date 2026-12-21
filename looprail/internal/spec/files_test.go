package spec

import (
	"os"
	"path/filepath"
	"testing"
)

// A looprail that two others run, under one parent, is read once by the
// Files the command loads them through, and each step still gets a File of
// its own.
func TestFilesReadASharedLooprailOnce(t *testing.T) {
	runs := func(names ...string) string {
		text := "[metadata]\nspec_version = \"1.0.0\"\nname = \"x\"\n"
		for _, n := range names {
			text += "\n[[step." + n[:1] + "]]\nkind = \"looprail\"\ndescription = \"Runs " + n + ".\"\nlooprail = \"" + n + "\"\n"
		}
		return text
	}
	dir := writeFiles(t, map[string]string{
		"parent.toml": runs("a.toml", "b.toml"),
		"a.toml":      runs("shared.toml"),
		"b.toml":      runs("shared.toml"),
		"shared.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"shared\"\n" + shellStep,
	})
	files := NewFiles()
	reads := map[string]int{}
	files.read = func(path string) ([]byte, error) {
		reads[filepath.Base(path)]++
		return os.ReadFile(path)
	}
	f, err := files.Load(filepath.Join(dir, "parent.toml"))
	if err != nil {
		t.Fatal(err)
	}
	if err := files.LoadRuns(f, dir); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"parent.toml", "a.toml", "b.toml", "shared.toml"} {
		if reads[name] != 1 {
			t.Errorf("%s was read %d times, want once", name, reads[name])
		}
	}
	a, b := f.Steps[0].Child.Steps[0].Child, f.Steps[1].Child.Steps[0].Child
	if a == nil || b == nil || a == b || a.Steps[0] == b.Steps[0] {
		t.Fatalf("the two runs of shared.toml share a File or a step: %p %p", a, b)
	}
}

// A file decoded once still loads whole after an earlier load of the same
// text was changed: each load builds from its own copy.
func TestALoadDoesNotSeeAnEarlierLoadsChanges(t *testing.T) {
	text := []byte("[metadata]\nspec_version = \"1.0.0\"\nname = \"x\"\n" + shellStep)
	first, err := Parse(text, Source{Path: "x.toml"})
	if err != nil {
		t.Fatal(err)
	}
	first.Steps[0].Description = "changed"
	first.Steps[0].Run[0] = "false"
	second, err := Parse(text, Source{Path: "x.toml"})
	if err != nil {
		t.Fatal(err)
	}
	if s := second.Steps[0]; s.Description != "Runs s." || s.Run[0] != "true" {
		t.Errorf("the second load saw the first's changes: %q %q", s.Description, s.Run[0])
	}
}
