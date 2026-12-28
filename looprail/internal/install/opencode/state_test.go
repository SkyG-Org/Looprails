package opencode

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// node is the node of nix develop, which runs src/state.ts as it is.
func node(t *testing.T) string {
	t.Helper()
	bin, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	return bin
}

// reduce runs src/state.ts under node on the --std event lines, and gives
// the run it ends with and every change each line made.
func reduce(t *testing.T, script string, lines ...string) map[string]any {
	t.Helper()
	state, err := filepath.Abs(filepath.Join("src", "state.ts"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	driver := filepath.Join(dir, "driver.ts")
	src := `import * as s from ` + strconvQuote("file://"+state) + `;
const run = s.newRun("pending");
const changes: unknown[] = [];
for (const line of JSON.parse(process.argv[2]) as string[]) changes.push(s.apply(run, JSON.parse(line)));
const extra = (() => {` + script + `})();
console.log(JSON.stringify({ run, changes, extra }));
`
	if err := os.WriteFile(driver, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	arg, _ := json.Marshal(lines)
	out, err := exec.Command(node(t), "--no-warnings", driver, string(arg)).CombinedOutput()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, out)
	}
	var got map[string]any
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	return got
}

func strconvQuote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// TestStateFollowsARun reduces the events of a run that asks a question
// and ends: its id is its folder's, its steps carry their model and tokens,
// the question opens and closes, and the end says how it went.
func TestStateFollowsARun(t *testing.T) {
	got := reduce(t, `return { summary: s.summarize(run), footer: s.footerText([run]), reply: s.replyFor({ id: "q2", kind: "question", ask: "" }, { text: "yes" }, "r-1") };`,
		`{"event":"run","state":"starting"}`,
		`{"event":"design","looprail":"release","path":"/p/release.toml","steps":[{"step":"build","kind":"shell"},{"step":"review","kind":"agent"}]}`,
		`{"event":"run","state":"running","dir":"/p/.tmp/agents/looprail/runs/release-3f9a01c2","controls":true,"title":"Ship 1.4"}`,
		`{"event":"step","step":"build","status":"passed","loops":1,"started_at":"2026-12-27T19:00:00Z","finished_at":"2026-12-27T19:00:04.2Z"}`,
		`{"event":"step","step":"review","status":"running","loops":1,"model":"openai/gpt-5.5","tokens":{"in":12000,"out":1800},"started_at":"2026-12-27T19:00:05Z"}`,
		`{"event":"step","step":"review","item":0,"status":"failed","loops":1}`,
		`{"event":"question","id":"q2","step":"review","ask":"Proceed with release tag v1.4.0?","choices":["yes","no"]}`,
		`{"event":"run","state":"running","pause":"paused","controls":true,"title":"Ship 1.4"}`,
		`{"event":"closed","id":"q2","reply":"r-1"}`,
		`{"event":"done","exit":0,"end":"passed"}`,
	)
	run := got["run"].(map[string]any)
	if run["id"] != "release-3f9a01c2" || run["looprail"] != "release" || run["title"] != "Ship 1.4" || run["state"] != "passed" || run["controls"] != true {
		t.Errorf("run = %v", run)
	}
	steps := run["steps"].([]any)
	if len(steps) != 2 {
		t.Fatalf("steps = %v", steps)
	}
	build, review := steps[0].(map[string]any), steps[1].(map[string]any)
	if build["status"] != "passed" || build["durationMs"] != 4200.0 || build["kind"] != "shell" {
		t.Errorf("build = %v", build)
	}
	if review["status"] != "running" || review["model"] != "openai/gpt-5.5" || review["tokensIn"] != 12000.0 || review["tokensOut"] != 1800.0 {
		t.Errorf("review = %v: an item's step event changed it", review)
	}
	var types []string
	for _, cs := range got["changes"].([]any) {
		for _, c := range cs.([]any) {
			types = append(types, c.(map[string]any)["type"].(string))
		}
	}
	want := []string{"updated", "updated", "updated", "updated", "updated", "updated", "opened", "updated", "updated", "closed", "updated", "ended"}
	if !reflect.DeepEqual(types, want) {
		t.Errorf("changes = %v, want %v", types, want)
	}
	extra := got["extra"].(map[string]any)
	if s := extra["summary"].(map[string]any); s["passed"] != 1.0 || s["steps"] != 2.0 || s["tokens"] != 13800.0 {
		t.Errorf("summary = %v", s)
	}
	if extra["footer"] != "" {
		t.Errorf("footer of an ended run = %q", extra["footer"])
	}
	if r := extra["reply"].(map[string]any); r["answer"] != "q2" || r["text"] != "yes" || r["id"] != "r-1" {
		t.Errorf("reply = %v", r)
	}
}

// The requests of the run itself, the inputs, close once the run goes on,
// as no closed event names them; a live run waiting on one shows in the
// footer.
func TestStateClosesRunRequestsOnceTheRunGoesOn(t *testing.T) {
	got := reduce(t, `const footer = s.footerText([run]); return { footer };`,
		`{"event":"run","state":"starting"}`,
		`{"event":"inputs","fields":[{"name":"slug","schema":{"type":"string"}}]}`,
	)
	run := got["run"].(map[string]any)
	pending := run["pending"].([]any)
	if len(pending) != 1 || pending[0].(map[string]any)["kind"] != "inputs" || !strings.Contains(pending[0].(map[string]any)["ask"].(string), "slug") {
		t.Fatalf("pending = %v", pending)
	}
	if footer := got["extra"].(map[string]any)["footer"]; footer != "lr: 1 running · 1 needs input" {
		t.Errorf("footer = %q", footer)
	}
	got = reduce(t, `return s.replyFor(run.pending[0] ?? { id: "inputs", kind: "inputs", ask: "" }, { slug: "fix" }, "r-2");`,
		`{"event":"inputs","fields":[{"name":"slug"}]}`,
		`{"event":"design","looprail":"wf","path":"/w.toml","steps":[]}`,
	)
	if pending := got["run"].(map[string]any)["pending"].([]any); len(pending) != 0 {
		t.Errorf("the inputs stayed open: %v", pending)
	}
	if r := got["extra"].(map[string]any); !reflect.DeepEqual(r["inputs"], map[string]any{"slug": "fix"}) {
		t.Errorf("inputs reply = %v", r)
	}
}
