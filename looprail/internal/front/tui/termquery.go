package tui

import (
	"io"
	"os"

	"github.com/charmbracelet/lipgloss"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/term"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"

	// Imported for its init, which runs before bubbletea's and keeps it
	// from querying the terminal; front/termquery says why the order holds.
	// Every binary that links bubbletea through looprail's packages links
	// this package.
	_ "github.com/SkyG-Org/Looprail/looprail/internal/front/termquery"
)

// detectBackground asks the terminal out for its background and stores the
// answer for lipgloss's adaptive colours, which the palette's roles and the
// textarea of the input form draw with. front/termquery stored a dark
// background, so that bubbletea's init queries no terminal; Follow, Run and
// SignIn ask here, before their program takes out, through the output
// package, which asks once a process. An out that is no terminal is not asked,
// and the stored background stays. On a terminal that never answers this
// waits for termenv's OSCTimeout, as bubbletea's init did.
func detectBackground(out io.Writer) {
	f, ok := out.(*os.File)
	if !ok || !term.IsTerminal(f) {
		return
	}
	lipgloss.SetHasDarkBackground(!ui.LightBackground(f))
}
