package render

import (
	"path"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
	"github.com/SkyG-Org/Looprail/looprail/internal/htmlsafe"
)

// The simple page of a run, front/web/simple, draws with this page's palette,
// state colours, kind shapes, icon sprite and saved theme, so the two
// never drift apart.

// kindShapesMarker splits base.css so Tokens can carry the shared kind colour
// classes and shapes without duplicating them on disk.
const kindShapesMarker = "\n/* Kind colours and shapes"

// Tokens are the colours of the pages: tokens.css whole, the kind colours
// and shapes of base.css, and theme-dialog.css.
func Tokens() htmlsafe.CSS {
	a := pageAssets()
	_, shapes, ok := strings.Cut(a.BaseCSS, kindShapesMarker)
	if !ok {
		panic("render: base.css lacks kind colours and shapes section")
	}
	return htmlsafe.CSS(strings.Join([]string{
		a.TokensCSS,
		strings.TrimPrefix(kindShapesMarker, "\n") + shapes,
		a.ThemeDialogCSS,
	}, "\n"))
}

// BaseStyle is base.css: the shared resets, accessibility utilities, Markdown
// prose styles, kind and status colours, shapes and shared keyframes.
func BaseStyle() string { return pageAssets().BaseCSS }

// ThemeDialogStyle is theme-dialog.css: the Theme button and its modal dialog.
func ThemeDialogStyle() string { return pageAssets().ThemeDialogCSS }

// DetailStyle is detail.css: the live step detail feed, I/O modal and outline
// state styles.
func DetailStyle() string { return pageAssets().DetailCSS }

// Sprite is the sprite of kind icons the pages draw a kind's icon from, by
// #icon-<kind>.
func Sprite() htmlsafe.HTML {
	return htmlsafe.HTML(pageAssets().Sprite)
}

// ThemeHead is the script that applies a saved theme before a page paints.
func ThemeHead() htmlsafe.JS { return htmlsafe.JS(pageAssets().ThemeJS) }

// RunIcon is the run icon name, as front/icons names them, as a data URL.
func RunIcon(name string) string { return runIcons()[name] }

// JSONStyle is json.css, which draws the values render.JSON and
// looprail.json draw, for a page that carries no other style of these.
func JSONStyle() htmlsafe.CSS { return htmlsafe.CSS(pageAssets().JSONCSS) }

// JSONScript is the scripts looprail.json needs, which wire the trees
// render.JSON draws and draw them on a page of its own, such as the MCP
// app.
func JSONScript() string { return pageAssets().JSONJS }

// HeaderStyle is the style of the run's one header, as the Expert page
// draws it, for the Simple page: the run bar, the identity line and its
// chips, the controls, the title field, the selector of the views, the
// inputs and the status bar.
func HeaderStyle() htmlsafe.CSS { return htmlsafe.CSS(pageAssets().HeaderCSS) }

// SharedScript is the shared module name of ../ts/common/ as this page
// compiled it, its path under the outDir, as common/escape.js. The Simple
// page carries these from here: both pages compile the same modules, and
// the binary carries them once.
func SharedScript(name string) string {
	pageAssets()
	if !strings.HasPrefix(name, "common/") {
		panic("render: " + name + " is not a shared module")
	}
	b, err := assetFiles.ReadFile(path.Join(builtDir, name))
	if err != nil {
		panic("render: " + tsbuild.NotBuilt + " (" + err.Error() + ")")
	}
	return string(b)
}

// SimpleScript is what the Simple page carries of the live page's
// scripts, after the shared modules of ../ts/common/ it carries itself:
// markdown-it, and the scripts that draw the Expert page's requests,
// failures and the offer to update the files, its controls and Stop, the
// Release… and Fail… of a wait on until.signal, its
// Outputs and its Ask Operator view, from the run's events. One copy of
// each serves both pages.
func SimpleScript() string { return pageAssets().SimpleJS }

// SimpleStyle is the style of what SimpleScript draws on the Simple page:
// the modal shell, the requests and their modals, the Outputs modal and
// the Ask Operator view.
func SimpleStyle() htmlsafe.CSS { return htmlsafe.CSS(pageAssets().SimpleCSS) }
