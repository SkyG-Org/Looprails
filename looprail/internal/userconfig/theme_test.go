package userconfig

import (
	"os"
	"strings"
	"testing"
)

// The look's three keys take only their own values, naming them when
// config set refuses another; SaveTheme writes them under [web], unsets
// each at its default, and writes nothing to a file others can read.
func TestTheLookIsSavedUnderWeb(t *testing.T) {
	for name, values := range map[string][]string{KeyThemeMode: ThemeModes, KeyThemeStyle: ThemeStyles, KeyColorVision: ColorVisions} {
		k, ok := Lookup(name)
		if !ok || k.Default != values[0] || k.Section() != "web" {
			t.Fatalf("%s is %+v", name, k)
		}
		for _, v := range values {
			if _, err := k.Parse(v); err != nil {
				t.Errorf("%s %s: %v", name, v, err)
			}
		}
		if _, err := k.Parse("nope"); err == nil || !strings.Contains(err.Error(), name+": takes "+list(values)+`, not "nope"`) {
			t.Errorf("%s nope: %v", name, err)
		}
	}

	home := t.TempDir()
	if got, err := ReadTheme(home); got != DefaultTheme() || err != nil {
		t.Errorf("no file: %+v %v", got, err)
	}
	want := Theme{Mode: "dark", Style: "moss", Vision: "deuteranopia"}
	if err := SaveTheme(home, want); err != nil {
		t.Fatal(err)
	}
	text, err := os.ReadFile(Path(home))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(text), "[web]\ntheme_mode = \"dark\"\ntheme_style = \"moss\"\ncolor_vision = \"deuteranopia\"\n") {
		t.Errorf("the file holds:\n%s", text)
	}
	if got, err := ReadTheme(home); got != want || err != nil {
		t.Errorf("read back: %+v %v", got, err)
	}
	if err := SaveTheme(home, Theme{Mode: "light", Style: "autumn", Vision: "none"}); err != nil {
		t.Fatal(err)
	}
	f, err := Load(home)
	if err != nil {
		t.Fatal(err)
	}
	if f.HasKey(KeyThemeStyle) || f.HasKey(KeyColorVision) || !f.HasKey(KeyThemeMode) {
		t.Errorf("the defaults are not unset:\n%s", f.Text())
	}
	if err := SaveTheme(home, DefaultTheme()); err != nil {
		t.Fatal(err)
	}
	if f, _ := Load(home); f.HasKey(KeyThemeMode) {
		t.Errorf("Reset left the mode:\n%s", f.Text())
	}

	if err := SaveTheme(home, Theme{Mode: "dark", Style: "nope", Vision: "none"}); err == nil || !strings.Contains(err.Error(), "web.theme_style: takes autumn,") {
		t.Errorf("an unknown style: %v", err)
	}
	if f, _ := Load(home); f.HasKey(KeyThemeMode) {
		t.Error("an unknown style wrote the mode")
	}

	// Others can read the file, and its group can write it, which root
	// refuses too: root's own file nobody else can write is managed.
	open := t.TempDir()
	path := writeConfig(t, open, "[web]\nfirst_page = \"simple\"\n", 0o664)
	if err := SaveTheme(open, want); err == nil {
		t.Error("a file others can read was written")
	}
	if b, _ := os.ReadFile(path); string(b) != "[web]\nfirst_page = \"simple\"\n" {
		t.Errorf("the refused file changed:\n%s", b)
	}
	if got, err := ReadTheme(open); got != DefaultTheme() || err == nil {
		t.Errorf("a file that does not load: %+v %v", got, err)
	}
}

// tui.emoji takes auto, on or off, auto by default and for a file that
// sets none; LOOPRAIL_EMOJI=1 or 0 outranks it as on or off.
func TestEmojiIsAutoOnOrOff(t *testing.T) {
	k, ok := Lookup(KeyEmoji)
	if !ok || k.Default != "auto" || k.Env != EnvEmoji {
		t.Fatalf("%s is %+v", KeyEmoji, k)
	}
	if _, err := k.Parse("sometimes"); err == nil {
		t.Error("tui.emoji takes sometimes")
	}
	home := t.TempDir()
	if got := EmojiMode(home); got != "auto" {
		t.Errorf("with no file tui.emoji is %s", got)
	}
	if _, err := Update(home, func(e *Editor) error { return e.Set(KeyEmoji, "off") }); err != nil {
		t.Fatal(err)
	}
	if got := EmojiMode(home); got != "off" {
		t.Errorf("the file sets off, tui.emoji is %s", got)
	}
	f, err := Load(home)
	if err != nil {
		t.Fatal(err)
	}
	for env, want := range map[string]string{"1": "on", "0": "off", "": "off"} {
		s := f.Setting(k, Environment{Getenv: func(name string) string {
			if name == EnvEmoji {
				return env
			}
			return ""
		}})
		if s.Value != want {
			t.Errorf("LOOPRAIL_EMOJI=%q: tui.emoji is %v from %v, want %s", env, s.Value, s.Source, want)
		}
	}
}
