package cli

import (
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// The output package reads tui.emoji from the config file in the home the
// environment of each Out names, so a command and the run screen draw emoji
// as the file says.
func init() {
	ui.EmojiSetting = func(getenv func(string) string) string {
		return userconfig.EmojiMode(getenv("HOME"))
	}
}
