package simple

import (
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

// protocolTypes are the event types events.d.ts declares, by their name
// there.
var protocolTypes = map[string]any{
	"DesignTake": events.DesignTake{}, "DesignStep": events.DesignStep{}, "Design": events.Design{},
	"Step": events.Step{}, "Option": events.Option{}, "Failure": events.Failure{}, "Question": events.Question{},
	"Limit": events.Limit{}, "Limits": events.Limits{}, "Run": events.Run{}, "Done": events.Done{},
}

var (
	tsInterface = regexp.MustCompile(`(?s)interface (\w+) \{(.*?)\n  \}`)
	tsField     = regexp.MustCompile(`(?m)^\s+(\w+)\??:`)
)

// Each field of the events events.d.ts declares is a field of protocol/events,
// so the page's types say what the protocol does.
func TestEventTypesMatchTheProtocol(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "ts", "common", "events.d.ts"))
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, m := range tsInterface.FindAllStringSubmatch(string(src), -1) {
		goType, ok := protocolTypes[m[1]]
		if !ok {
			t.Errorf("events.d.ts declares %s, which protocolTypes does not name", m[1])
			continue
		}
		seen[m[1]] = true
		keys := jsonKeys(reflect.TypeOf(goType))
		for _, f := range tsField.FindAllStringSubmatch(m[2], -1) {
			if !keys[f[1]] {
				t.Errorf("%s.%s is no field of events.%T", m[1], f[1], goType)
			}
		}
	}
	for name := range protocolTypes {
		if !seen[name] {
			t.Errorf("events.d.ts declares no %s", name)
		}
	}
}

func jsonKeys(t reflect.Type) map[string]bool {
	keys := map[string]bool{}
	for i := range t.NumField() {
		f := t.Field(i)
		if f.Anonymous {
			for k := range jsonKeys(f.Type) {
				keys[k] = true
			}
			continue
		}
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		keys[name] = true
	}
	return keys
}

// The page carries render's compiled shared modules in place of its own,
// which it leaves out of its pack: they are the same scripts, compiled from
// the same sources with the same options.
func TestThePageCarriesTheSharedModulesItCompiles(t *testing.T) {
	for _, name := range common {
		own, err := os.ReadFile(filepath.Join(filepath.FromSlash(builtDir), filepath.FromSlash(name)))
		if err != nil {
			t.Fatal(err)
		}
		if string(own) != render.SharedScript(name) {
			t.Errorf("%s compiles to other code here than in render: give ../../ts/simple/tsconfig.json the compiler options of ../../ts/expert/tsconfig.json", name)
		}
	}
}

var topLevelDecl = regexp.MustCompile(`(?m)^(?:var|let|const|function|class)\s+([A-Za-z_$][\w$]*)`)

// The Simple page's own scripts put every declaration under the shared
// looprail namespace and define no top-level global beside it.
func TestSimpleScriptsDefineNoGlobalButTheRoot(t *testing.T) {
	for _, name := range scripts {
		src := built(name)
		for _, m := range topLevelDecl.FindAllStringSubmatch(src, -1) {
			if m[1] != "looprail" {
				t.Errorf("%s defines top-level global %q outside looprail", name, m[1])
			}
		}
		if !strings.Contains(src, "var looprail;") {
			t.Errorf("%s does not attach to the root looprail namespace", name)
		}
	}
}

// page.css keeps only Simple-page-specific layout styles: shared resets,
// Markdown prose, .lv-* detail styles, trail .lp and shared keyframes come
// from render.BaseStyle and render.DetailStyle.
func TestPageCSSDoesNotDuplicateRenderStyles(t *testing.T) {
	css := string(pageCSS())
	for _, forbidden := range []struct {
		name string
		re   *regexp.Regexp
	}{
		{"universal box-sizing reset", regexp.MustCompile(`(?m)^\*\s*\{\s*box-sizing:`)},
		{"[hidden] reset", regexp.MustCompile(`(?m)^\[hidden\]\s*\{`)},
		{"body reset", regexp.MustCompile(`(?m)^body\s*\{`)},
		{"bare .sr utility", regexp.MustCompile(`(?m)^\.sr\s*\{`)},
		{"bare .skip utility", regexp.MustCompile(`(?m)^\.skip\s*\{`)},
		{"bare .md prose rule", regexp.MustCompile(`(?m)^\.md\b`)},
		{"duplicated .lv-* rule", regexp.MustCompile(`(?m)^\.lv-`)},
		{"bare .lp rule", regexp.MustCompile(`(?m)^\.lp\s*\{`)},
		{"duplicated @keyframes live-pulse", regexp.MustCompile(`@keyframes\s+live-pulse\b`)},
		{"duplicated @keyframes rl-pulse", regexp.MustCompile(`@keyframes\s+rl-pulse\b`)},
	} {
		if forbidden.re.MatchString(css) {
			t.Errorf("assets/page.css duplicates %s from render", forbidden.name)
		}
	}
}
