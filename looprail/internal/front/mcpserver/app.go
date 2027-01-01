package mcpserver

import (
	"context"
	_ "embed"
	"encoding/json"
	"path"
	"strings"
	"sync"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ts/tsbuild"
	"github.com/SkyG-Org/Looprail/looprail/internal/packfs"
	"github.com/modelcontextprotocol/go-sdk/jsonrpc"
)

// The app's scripts are not built in a fresh clone: run "go generate ./..."
// in looprail/ (or looprail-dev gen). The app's TypeScript, in ../ts/mcpapp/,
// compiles against the declarations of ../ts/common/'s one build, which
// render's outDir holds, to the outDir of ../ts/mcpapp/tsconfig.json, which
// Git does not track. The stamp runs tsc for both (tsbuild.Build). Until it is built the build fails with
// "undefined: run_go_generate_in_looprail_first": an undefined symbol carries
// no prose, so its name says the command. ts_gen.go declares it, with
// builtDir, where the scripts are, and builtFrom, the hash of their sources,
// which appJS holds them to in a test binary (tsbuild.Fresh).
//
//go:generate go run ../ts/stamp ../ts/mcpapp
var _ = run_go_generate_in_looprail_first

const (
	// AppMIMEType is the MIME type of an MCP App.
	AppMIMEType = "text/html;profile=mcp-app"
	RunsAppURI  = "ui://looprail/runs"
	RunAppURI   = "ui://looprail/run"
	appScheme   = "ui://looprail/"
	// EventsTool is the tool that gives a run's events, which the run view
	// calls too.
	EventsTool = "get_looprail_events"
)

//go:embed app.html
var appHTML string

// appAssets holds the app's compiled scripts in builtDir, packed into
// builtPack. The shared modules in builtDir/common are left out of the pack:
// the app carries render's copy of them through render.JSONScript.
var appAssets = packfs.Open(builtPack)

var (
	appShared  = []string{"common/escape.js", "common/markup.js", "common/dom.js", "common/values.js", "common/json.js", "common/authorize.js"}
	appScripts = []string{"mcpapp/model.js", "mcpapp/app.js"}
)

var appJS = sync.OnceValue(func() string {
	if err := tsbuild.Fresh(builtSources, builtFrom); err != nil {
		panic("mcpserver: " + err.Error())
	}
	if err := packfs.Fresh(builtPackage, builtPack, tsbuild.Packs, tsbuild.Written(builtDir, builtPacked)...); err != nil {
		panic("mcpserver: " + err.Error())
	}
	parts := make([]string, 0, 1+len(appScripts))
	parts = append(parts, render.SharedScript("common/authorize.js"))
	for _, name := range appScripts {
		b, err := appAssets.ReadFile(path.Join(builtDir, name))
		if err != nil {
			panic("mcpserver: " + tsbuild.NotBuilt + " (" + err.Error() + ")")
		}
		parts = append(parts, string(b))
	}
	return strings.Join(parts, "\n")
})

// App is one UI resource.
type App struct {
	URI         string `json:"uri"`
	Name        string `json:"name"`
	Description string `json:"description"`
	view        string
}

// Apps are the UI resources a client that declares the UI extension sees
// beside the text ones.
func Apps() []App {
	return []App{
		{RunsAppURI, "looprail-runs", "The looprails to start and the runs of the server, each opening its run view.", "runs"},
		{RunAppURI, "looprail-run", "One run, live: its state, steps, pending requests, checkpoint and last events, with start, answer, cancel and resume.", "run"},
	}
}

// AppHTML is the app the UI resource uri serves, or "" for none.
func AppHTML(uri string) string {
	for _, a := range Apps() {
		if a.URI == uri {
			return strings.NewReplacer(
				"__VIEW__", a.view,
				"__EVENTS_TOOL__", EventsTool,
				"__FAVICON__", render.Favicon,
				"__TOKENS_CSS__", string(render.Tokens()),
				"__JSON_CSS__", string(render.JSONStyle()),
				"__JSON_JS__", render.JSONScript(),
				"__APP_JS__", appJS(),
			).Replace(appHTML)
		}
	}
	return ""
}

func (c *extConn) readApp(_ context.Context, _ string, params json.RawMessage) (any, error) {
	uri := uriOf(params)
	page := AppHTML(uri)
	if page == "" {
		return nil, &jsonrpc.Error{Code: jsonrpc.CodeInvalidParams, Message: "no resource has the URI " + uri}
	}
	return map[string]any{"contents": []map[string]any{{"uri": uri, "mimeType": AppMIMEType, "text": page}}}, nil
}

// appTools are the tools whose results a UI client shows in an app.
var appTools = map[string]string{
	"list_looprails":         RunsAppURI,
	"start_looprail":         RunAppURI,
	"resume_looprail":        RunAppURI,
	"cancel_looprail":        RunAppURI,
	"get_looprail_status":    RunAppURI,
	"provide_looprail_input": RunAppURI,
}

func linkApp(tool map[string]any) {
	name, _ := tool["name"].(string)
	uri, ok := appTools[name]
	if !ok && strings.HasPrefix(name, AliasPrefix) {
		uri, ok = RunAppURI, true
	}
	if !ok {
		return
	}
	meta, _ := tool["_meta"].(map[string]any)
	if meta == nil {
		meta = map[string]any{}
	}
	meta["ui"] = map[string]any{"resourceUri": uri}
	tool["_meta"] = meta
}
