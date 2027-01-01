package simple

import (
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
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

// The page carries render's build of the shared modules, the one there
// is: its tsconfig references the common/ project, which tsbuild.Build builds once
// into render's outDir, and it compiles none of them itself, so it cannot
// carry other code than render's.
func TestThePageCarriesTheOneBuildOfTheSharedModules(t *testing.T) {
	if err := tsbuild.ReadsTheBuildOf(filepath.FromSlash("../../ts/simple"), filepath.FromSlash("../../ts/common")); err != nil {
		t.Fatal(err)
	}
	for _, name := range common {
		if render.SharedScript(name) == "" {
			t.Errorf("render carries no %s", name)
		}
	}
}

// topLevel is a declaration at the top of a compiled script, which the
// browser puts on window.
var topLevel = regexp.MustCompile(`(?m)^(?:var|let|const|function|class)\s+([\w$]+)`)

// The page's own scripts, model.js and page.js, define no global but the
// root, looprail: each puts what it shares under looprail.simple, so no
// name of theirs is on window. The check finds a script that declares one.
func TestTheSimpleScriptsDefineNoGlobalButTheRoot(t *testing.T) {
	for _, name := range scripts {
		js := built(name)
		for _, m := range topLevel.FindAllStringSubmatch(js, -1) {
			if m[1] != "looprail" {
				t.Errorf("%s declares the global %s", name, m[1])
			}
		}
		if !strings.Contains(js, "var looprail;") || !strings.Contains(js, "(simple = looprail.simple || (looprail.simple = {}))") {
			t.Errorf("%s adds nothing to looprail.simple", name)
		}
	}
	if m := topLevel.FindStringSubmatch("var looprail;\nfunction start() {}\n"); m == nil || m[1] != "looprail" {
		t.Error("the check finds no declaration")
	}
	if got := topLevel.FindAllStringSubmatch("var looprail;\nconst shown = {};\n", -1); len(got) != 2 || got[1][1] != "shown" {
		t.Errorf("the check passes a script that declares shown: %v", got)
	}
}
