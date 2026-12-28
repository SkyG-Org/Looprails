package cli

import (
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// The output package reads tui.emoji from the config file in the home of
// its environment, and names the variable the file's key does.
func TestTheOutputPackageReadsTuiEmoji(t *testing.T) {
	t.Parallel()
	if ui.EnvEmoji != userconfig.EnvEmoji {
		t.Errorf("ui reads %s, the config file's key %s", ui.EnvEmoji, userconfig.EnvEmoji)
	}
	home := t.TempDir()
	if _, err := userconfig.Update(home, func(e *userconfig.Editor) error { return e.Set(userconfig.KeyEmoji, "off") }); err != nil {
		t.Fatal(err)
	}
	vars := map[string]string{"HOME": home, "LANG": "en_GB.UTF-8"}
	get := func(k string) string { return vars[k] }
	if ui.Decide(true, get).Emoji {
		t.Error("tui.emoji = off draws emoji")
	}
	vars["LOOPRAIL_EMOJI"] = "1"
	if !ui.Decide(true, get).Emoji {
		t.Error("LOOPRAIL_EMOJI=1 draws no emoji over tui.emoji = off")
	}
}
