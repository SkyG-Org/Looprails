package cli

import (
	"fmt"
	"io"
	"os"
	"strings"

	tea "github.com/charmbracelet/bubbletea"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/install"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// installPickerItem is one row in the interactive harness/mode picker.
type installPickerItem struct {
	harness  install.Harness
	found    bool
	selected bool
	modeIdx  int
}

// installPicker lets a person choose which detected harnesses and integration
// modes looprail install configures.
type installPicker struct {
	items     []installPickerItem
	nFound    int
	saved     install.Selection
	sel       int
	out       *ui.Out
	note      string
	done      bool
	confirmed bool
	cancelled bool
}

func newInstallPicker(opts install.Options, saved install.Selection, look ui.Decision) installPicker {
	var found, missing []installPickerItem
	for _, h := range install.Harnesses {
		defIdx := h.DefaultModeIndex()
		if !h.IsFound(opts) {
			missing = append(missing, installPickerItem{harness: h, found: false, modeIdx: defIdx})
			continue
		}
		item := installPickerItem{harness: h, found: true, modeIdx: defIdx}
		if modeID, ok := saved.ModeFor(h); ok {
			item.selected = true
			if idx := h.ModeIndex(modeID); idx >= 0 {
				item.modeIdx = idx
			}
		}
		found = append(found, item)
	}
	return installPicker{
		items:  append(found, missing...),
		nFound: len(found),
		saved:  saved,
		out:    look.On(io.Discard),
	}
}

func (p installPicker) Init() tea.Cmd { return nil }

func (p installPicker) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	key, ok := msg.(tea.KeyMsg)
	if !ok {
		return p, nil
	}
	p.note = ""
	if key.Type == tea.KeySpace {
		if p.sel < p.nFound {
			p.items[p.sel].selected = !p.items[p.sel].selected
		}
		return p, nil
	}
	switch key.String() {
	case "ctrl+c", "esc", "q":
		p.done, p.cancelled = true, true
		return p, tea.Quit
	case "up", "k", "shift+tab":
		if p.nFound > 0 {
			p.sel = max(p.sel-1, 0)
		}
	case "down", "j", "tab":
		if p.nFound > 0 {
			p.sel = min(p.sel+1, p.nFound-1)
		}
	case " ":
		if p.sel < p.nFound {
			p.items[p.sel].selected = !p.items[p.sel].selected
		}
	case "left", "h":
		if p.sel < p.nFound {
			modes := p.items[p.sel].harness.Modes
			if len(modes) > 1 {
				p.items[p.sel].modeIdx = (p.items[p.sel].modeIdx - 1 + len(modes)) % len(modes)
			}
		}
	case "right", "l":
		if p.sel < p.nFound {
			modes := p.items[p.sel].harness.Modes
			if len(modes) > 1 {
				p.items[p.sel].modeIdx = (p.items[p.sel].modeIdx + 1) % len(modes)
			}
		}
	case "enter":
		if p.selectedCount() == 0 {
			p.note = "Select at least one harness, or press esc to cancel."
			return p, nil
		}
		p.done, p.confirmed = true, true
		return p, tea.Quit
	}
	return p, nil
}

func (p installPicker) selectedCount() int {
	n := 0
	for i := 0; i < p.nFound; i++ {
		if p.items[i].selected {
			n++
		}
	}
	return n
}

// selection builds the install.Selection from the confirmed picker items,
// preserving any previously saved explicit choices for currently undetected
// harnesses.
func (p installPicker) selection() install.Selection {
	modes := map[string]string{}
	allFoundDefault := p.nFound > 0
	for i := 0; i < p.nFound; i++ {
		it := p.items[i]
		if !it.selected {
			allFoundDefault = false
			continue
		}
		m := it.harness.Modes[it.modeIdx]
		if !m.Default {
			allFoundDefault = false
		}
		modes[it.harness.ID] = m.ID
	}
	if !p.saved.Explicit {
		if allFoundDefault {
			return install.Selection{}
		}
		return install.Selection{Explicit: true, Modes: modes}
	}
	for i := p.nFound; i < len(p.items); i++ {
		id := p.items[i].harness.ID
		if m, ok := p.saved.Modes[id]; ok {
			modes[id] = m
		}
	}
	allKnownDefault := true
	for _, h := range install.Harnesses {
		if m, ok := modes[h.ID]; !ok || m != h.DefaultMode().ID {
			allKnownDefault = false
			break
		}
	}
	if allKnownDefault {
		return install.Selection{}
	}
	return install.Selection{Explicit: true, Modes: modes}
}

// spec formats the confirmed selection as an install.harnesses value.
func (p installPicker) spec() string {
	return p.selection().String()
}

func (p installPicker) View() string {
	if p.done {
		return ""
	}
	o := p.out
	nameWidth, modeWidth := 0, 0
	modeTexts := make([]string, len(p.items))
	for i, it := range p.items {
		if len(it.harness.Name) > nameWidth {
			nameWidth = len(it.harness.Name)
		}
		if it.found && len(it.harness.Modes) > 0 {
			m := it.harness.Modes[it.modeIdx]
			modeTexts[i] = fmt.Sprintf("mode: %s (%s)", m.Label, m.Description)
			if len(modeTexts[i]) > modeWidth {
				modeWidth = len(modeTexts[i])
			}
		}
	}
	var b strings.Builder
	b.WriteString(o.Bold("Select harnesses to install") + " " + o.Faint("(space toggles, left/right cycles mode, enter confirms, esc cancels):") + "\n")
	for i, it := range p.items {
		if !it.found {
			pad := strings.Repeat(" ", nameWidth-len(it.harness.Name))
			b.WriteString("  -   " + o.Faint(it.harness.Name+pad+"   not found") + "\n")
			continue
		}
		prefix := "  "
		if i == p.sel {
			prefix = o.Bold(o.Command(o.Sym(selMark))) + " "
		}
		box := "[ ]"
		if it.selected {
			box = "[x]"
		}
		namePad := strings.Repeat(" ", nameWidth-len(it.harness.Name))
		line := prefix + box + " " + it.harness.Name + namePad + "   " + modeTexts[i]
		if len(it.harness.Modes) > 1 {
			labels := make([]string, len(it.harness.Modes))
			for j, m := range it.harness.Modes {
				if j == it.modeIdx {
					labels[j] = o.Bold(m.Label)
				} else {
					labels[j] = o.Faint(m.Label)
				}
			}
			modePad := strings.Repeat(" ", modeWidth-len(modeTexts[i]))
			line += modePad + "   <" + strings.Join(labels, " | ") + ">"
		}
		b.WriteString(line + "\n")
	}
	if p.note != "" {
		b.WriteString("\n" + o.Paint(ui.Failure, p.note) + "\n")
	}
	return b.String()
}

// pickHarnessesOnScreen displays the interactive harness/mode picker on the
// terminal and returns the confirmed install.harnesses spec, or ok=false if
// cancelled.
func pickHarnessesOnScreen(opts install.Options, saved install.Selection, look ui.Decision, in, out *os.File) (string, bool, error) {
	m := newInstallPicker(opts, saved, look)
	if m.nFound == 0 {
		return userconfig.DefaultInstallHarnesses, true, nil
	}
	final, err := tea.NewProgram(m, tea.WithInput(in), tea.WithOutput(out)).Run()
	if err != nil {
		return "", false, err
	}
	p := final.(installPicker)
	if !p.confirmed {
		return "", false, nil
	}
	return p.spec(), true, nil
}
