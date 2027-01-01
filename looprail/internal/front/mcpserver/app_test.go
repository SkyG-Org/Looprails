package mcpserver

import (
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
)

// Tripwires for what the run view's hand checks cover: a live run keeps
// refreshing while a field has the focus, which it gets back by its data-key,
// and an empty number is left out rather than sent as null.
func TestRunAppRefreshesWhileAFieldIsHeld(t *testing.T) {
	t.Parallel()
	page := AppHTML(RunAppURI)
	if page == "" {
		t.Fatal("no page for the run app")
	}
	for _, gone := range []string{`activeElement.matches("input, textarea, select")`, `parseInt(v, 10) : f.type === "float" ? parseFloat(v) : v`} {
		if strings.Contains(page, gone) {
			t.Errorf("the page still holds %q", gone)
		}
	}
	for _, want := range []string{`"data-key": dk`, `"data-key": key + " text"`, `n.dataset.key === key`, "function fieldValue", "delete d.values[name]", "compositionstart",
		// An agent's question: its text set as textContent, an answer of each
		// kind, and decline.
		"n.textContent = s", `p.source === "agent"`, `kind === "confirm"`, `kind === "choice"`, `kind === "multi_choice"`, `kind === "form"`, `{ action: "decline" }`} {
		if !strings.Contains(page, want) {
			t.Errorf("the page holds no %q", want)
		}
	}
}

// The run view draws a JSON value with the pages' own looprail.json and
// json.css, inlined: it may load nothing from elsewhere.
func TestRunAppCarriesTheJSONView(t *testing.T) {
	t.Parallel()
	page := AppHTML(RunAppURI)
	for _, want := range []string{"function view(", "function keep(", ".jt-tree {", "looprail.json.view(e, ", "looprail.json.view(p.schema, "} {
		if !strings.Contains(page, want) {
			t.Errorf("the page holds no %q", want)
		}
	}
	if strings.Contains(page, "__JSON_") {
		t.Error("the page holds a placeholder")
	}
}

// A human step's typed question takes the same card, worded for a step:
// its options under their groups, the selected ones picked, and stop in
// place of decline.
func TestRunAppShowsAStepsTypedQuestion(t *testing.T) {
	t.Parallel()
	page := AppHTML(RunAppURI)
	for _, want := range []string{`p.source === "agent" || p.question_kind`, "function groupedOptions", `said("div", "muted", g)`,
		"groupedOptions(p.options, ", `o.selected ? "primary"`, "filter((o) => o.selected)", `" asks a "`, `provide({ text: "stop" })`, "appendChildNodes(target, k)"} {
		if !strings.Contains(page, want) {
			t.Errorf("the page holds no %q", want)
		}
	}
}

// A sign-in takes a card of its own: each server or harness with where it
// stands, the methods, link and terminal lines of the harness acted on,
// and its input a password field emptied once sent.
func TestRunAppShowsASignIn(t *testing.T) {
	t.Parallel()
	page := AppHTML(RunAppURI)
	for _, want := range []string{`p.kind === "authorize"`, "function harnessActions", "function actingHarness", `{ action: "method", method: m.id }`,
		`type: "password", autocomplete: "off"`, `text.value = "";`, `d.raw.input = "";`, `{ action: "skip" }`, `h.terminal.join(`} {
		if !strings.Contains(page, want) {
			t.Errorf("the page holds no %q", want)
		}
	}
}

var scriptTag = regexp.MustCompile(`(?s)<script[^>]*>(.*?)</script>`)

// app.html carries only placeholder script tags and injects render.Tokens()
// instead of duplicating :root color tokens.
func TestAppHTMLUsesCompiledScriptsAndSharedTokens(t *testing.T) {
	t.Parallel()
	if strings.Contains(appHTML, ":root") {
		t.Error("app.html still defines a :root block instead of using render.Tokens()")
	}
	matches := scriptTag.FindAllStringSubmatch(appHTML, -1)
	if len(matches) != 2 {
		t.Fatalf("app.html has %d <script> tags, want 2 placeholder tags", len(matches))
	}
	for _, m := range matches {
		body := strings.TrimSpace(m[1])
		if body != "__JSON_JS__" && body != "__APP_JS__" {
			t.Errorf("app.html has inline script body %q, want only placeholders", body)
		}
	}
	page := AppHTML(RunAppURI)
	for _, ph := range []string{"__VIEW__", "__EVENTS_TOOL__", "__FAVICON__", "__TOKENS_CSS__", "__JSON_CSS__", "__JSON_JS__", "__APP_JS__"} {
		if strings.Contains(page, ph) {
			t.Errorf("AppHTML still holds placeholder %s", ph)
		}
	}
	for _, want := range []string{string(render.Tokens()), `data-view="run"`, `data-events-tool="` + EventsTool + `"`} {
		if !strings.Contains(page, want) {
			t.Errorf("AppHTML holds no %q", want[:min(len(want), 40)])
		}
	}
}

// The app carries render's build of the shared modules, the one there
// is: its tsconfig references the common/ project, which tsbuild.Build builds once
// into render's outDir, and it compiles none of them itself, so it cannot
// carry other code than render's.
func TestTheAppCarriesTheOneBuildOfTheSharedModules(t *testing.T) {
	t.Parallel()
	if err := tsbuild.ReadsTheBuildOf(filepath.FromSlash("../ts/mcpapp"), filepath.FromSlash("../ts/common")); err != nil {
		t.Fatal(err)
	}
	for _, name := range appShared {
		if render.SharedScript(name) == "" {
			t.Errorf("render carries no %s", name)
		}
	}
}
