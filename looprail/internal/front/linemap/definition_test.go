package linemap

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestDefinitionShape(t *testing.T) {
	b, d := document(t, "testdata/shape/a.toml")
	var raw map[string]any
	if err := json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"version", "root", "files", "hidden"} {
		if _, ok := raw[key]; !ok {
			t.Errorf("the document has no %s", key)
		}
	}
	if d.Root != "a.toml" || d.Hidden != Hidden || d.Folder != nil {
		t.Errorf("root %q, hidden %q, folder %v", d.Root, d.Hidden, d.Folder)
	}
	a := d.Files["a.toml"]
	if a.Path != "a.toml" || a.Name != "A" || a.Description != "Lists, then runs B for each item." || a.SpecVersion != "1.3.0" || a.Format != "toml" {
		t.Errorf("file: %+v", a)
	}
	check := func(what string, got, want any) {
		t.Helper()
		if !reflect.DeepEqual(got, want) {
			gb, _ := json.Marshal(got)
			wb, _ := json.Marshal(want)
			t.Errorf("%s:\n got %s\nwant %s", what, gb, wb)
		}
	}
	check("config", a.Config, []ConfigDef{{Key: "enable_nix", Value: true}})
	check("tmpdirs", a.Tmpdirs, []string{"SCRATCH"})
	check("inputs", a.Inputs, []InputDef{
		{Name: "n", Group: "static", Description: "How many.", Schema: map[string]any{"type": "integer", "minimum": float64(1)}, SourceSpan: &Span{6, 8}, ReadBy: []string{"list"}},
		{Name: "label", Group: "derived", Value: "run {{ inputs.n }}", SourceSpan: &Span{11, 11}, ReadBy: []string{"long"}},
	})
	check("state", a.State, []StateDef{
		{Name: "seen", Description: "What was seen.", Schema: map[string]any{"type": "array", "items": map[string]any{"type": "string"}}, Default: []any{}, SourceSpan: &Span{13, 16},
			SetBy: []string{}, AppendedBy: []string{"list"}, ReadBy: []string{}, FileReadBy: []string{"list"}, Outputs: []string{}},
		{Name: "last", Description: "The last item.", Schema: map[string]any{"type": "string"}, Default: "", SourceSpan: &Span{18, 21},
			SetBy: []string{"list"}, AppendedBy: []string{}, ReadBy: []string{"short", "long"}, FileReadBy: []string{"list"}, Outputs: []string{"last"}},
	})
	check("outputs", a.Outputs, []OutputDef{{Name: "last", Description: "The last item.", From: "{{ state.last }}", SourceSpan: &Span{108, 110}}})
	check("limits: its own, one b sets, and one nothing caps", a.Limits, []LimitDef{
		{Key: "agent.claude-agent-acp", MaxParallel: 0, Steps: []string{"code"}},
		{Key: "script", MaxParallel: 2, Steps: []string{"script"}},
		{Key: "shell", MaxParallel: 4, Steps: []string{"list", "short", "long"}},
	})
	check("tables", a.Tables, []TableDef{
		{Name: "metadata", SourceSpan: Span{1, 4}}, {Name: "config", SourceSpan: Span{26, 30}},
	})
	coder := AgentDef{Name: "coder", Lifetime: "step", LLM: []LLMDef{{Provider: "claude", Model: "opus"}}, Steps: []string{"code"}, Operator: true}
	check("agents", a.Agents, []AgentDef{coder})
	check("operator", a.Operator, &OperatorDef{Agent: "coder", SourceSpan: &Span{119, 120}})
	check("env_below", a.EnvBelow, []EnvBelow{{Step: "each", File: "b.toml", Names: 1}})
	bf := d.Files["b.toml"]
	coder.Steps, coder.Operator, coder.DefinedIn = []string{"review"}, false, "a.toml"
	check("b's agents, of a", bf.Agents, []AgentDef{coder})
	check("b's limits", bf.Limits, []LimitDef{
		{Key: "agent.claude-agent-acp", Steps: []string{"review"}}, {Key: "script", MaxParallel: 2, Steps: []string{}}, {Key: "shell", Steps: []string{"show"}},
	})

	steps := map[string]*StepDef{}
	for i, s := range a.Steps {
		steps[s.Name] = s
		if s.Number != i+1 {
			t.Errorf("step %s is number %d, at place %d", s.Name, s.Number, i+1)
		}
	}
	list, each, short, long, script := steps["list"], steps["each"], steps["short"], steps["long"], steps["script"]
	check("list", []any{list.Kind, list.Needs, list.Gate, list.LimitKeys, list.ReadsStateFile, *list.SourceSpan}, []any{"shell", []string{}, false, []string{"shell"}, true, Span{33, 61}})
	check("list keys", list.Keys, []KeyDef{
		{Key: "run", Role: roleShell, Text: "seq {{ inputs.n }} > $LOOPRAIL_OUTPUTS # inputs.x is no reference"},
		{Key: "run", Role: roleShell, Text: `cat "$LOOPRAIL_STATE" > /dev/null`},
	})
	check("list reads, which the text's inputs.x is not", list.Reads, []*ReadDef{{Scope: "inputs", Name: "n", In: []string{"run"}}})
	check("list outputs", []any{list.Outputs[0].Name, list.Outputs[0].Own, list.Outputs[1].Name, list.Outputs[1].ReadBy}, []any{"first", true, "items", []string{"each"}})
	check("list state_update", list.StateUpdate, []UpdateDef{{Name: "last", How: "set"}, {Name: "seen", How: "append"}})
	eight := 8
	check("each for_each", each.ForEach, &ForEachDef{Text: "{{ steps.list.outputs.items }}", MaxItems: &eight})
	check("each runs", each.Runs, &RunsDef{File: "b.toml", Path: "b.toml"})
	check("each reads", each.Reads, []*ReadDef{{Scope: "steps", Step: "list", Field: "outputs", Name: "items", In: []string{"for_each"}}})
	check("each keys", each.Keys, []KeyDef{})
	check("short", []any{short.When, short.OneOf, short.Reads}, []any{"{{ state.last == 'a' }}", []string{"long"}, []*ReadDef{{Scope: "state", Name: "last", In: []string{"when", "run"}}}})
	two := 2
	check("long", []any{long.Gate, long.OneOf, long.OnFail}, []any{true, []string{"short"}, &OnFailDef{Step: "list", MaxLoops: &two}})
	check("long keys", long.Keys[1], KeyDef{Key: "accept_exit", Role: roleTOML, Text: "accept_exit = [0]"})
	check("script", []any{script.LimitKeys, script.Keys}, []any{[]string{"script"}, []KeyDef{
		{Key: "runtime", Role: roleTemplate, Text: "starlark"},
		{Key: "file", Role: rolePath, Text: "tally.star", Content: "def main(input):\n    return {\"tally\": \"{{ not a template }}\"}\n"},
	}})
	wait, code := steps["wait"], steps["code"]
	check("wait", []any{wait.Until, wait.Timeout, wait.LimitKeys, *wait.SourceSpan}, []any{&UntilDef{Condition: "command", Text: `until = { command = ["test -s tally.txt"] }`}, "10m", []string{}, Span{94, 99}})
	check("code", []any{code.Agent, code.Brief, code.LimitKeys}, []any{"coder", &BriefDef{Text: "Code it."}, []string{"agent.claude-agent-acp"}})
	if a.Env == nil || bf.Steps[0].Name != "show" {
		t.Error("the child is not in the document")
	}
}

func TestBriefIsUnresolved(t *testing.T) {
	_, d := document(t, "testdata/sentinel/root.toml")
	code := d.Files["root.toml"].Steps[0]
	if code.Brief == nil || code.Brief.Path != "brief.md" || !strings.Contains(code.Brief.Text, "{{ inputs.accept }} stays as written") {
		t.Errorf("brief: %+v", code.Brief)
	}
	check := d.Files["root.toml"].Steps[1]
	if check.Brief == nil || check.Brief.Text != "Check it." {
		t.Errorf("brief_text: %+v", check.Brief)
	}
}

func TestNestedFilesOnce(t *testing.T) {
	b, d := document(t, "testdata/nested/root.toml")
	keys := slices.Sorted(func(yield func(string) bool) {
		for k := range d.Files {
			if !yield(k) {
				return
			}
		}
	})
	if !slices.Equal(keys, []string{"end.json", "leaf.toml", "mid.toml", "root.toml"}) {
		t.Errorf("files %v", keys)
	}
	if strings.Count(string(b), `"name":"Mid"`) != 1 {
		t.Error("mid.toml, which two steps run, is in the document more than once")
	}
	for key, fd := range d.Files {
		for _, s := range fd.Steps {
			if s.Kind == "looprail" && (s.Runs == nil || d.Files[s.Runs.File] == nil) {
				t.Errorf("%s: step %s runs %+v, no key of files", key, s.Name, s.Runs)
			}
		}
	}
	end := d.Files["end.json"]
	if end.Format != "json" {
		t.Error("end.json is not JSON")
	}
	if got := []any{*end.Steps[0].SourceSpan, end.Tables}; !reflect.DeepEqual(got, []any{Span{3, 3}, []TableDef{{Name: "metadata", SourceSpan: Span{2, 2}}}}) {
		t.Errorf("end.json spans %v", got)
	}
}

// TestSharedFileMergesEveryVisit checks a looprail two others run, each
// with an agent and a decision provider of its own: it is in files once,
// with what each gives it.
func TestSharedFileMergesEveryVisit(t *testing.T) {
	_, d := document(t, "testdata/shared/root.toml")
	s := d.Files["shared.toml"]
	agent := func(provider, in string) AgentDef {
		return AgentDef{Name: "coder", Lifetime: "step", LLM: []LLMDef{{Provider: provider}}, Steps: []string{"code"}, DefinedIn: in}
	}
	if want := []AgentDef{agent("claude", "p1.toml"), agent("codex", "p2.toml")}; !reflect.DeepEqual(s.Agents, want) {
		t.Errorf("agents %+v", s.Agents)
	}
	if want := []string{"agent.claude-agent-acp", "agent.codex-acp"}; !slices.Equal(s.Steps[0].LimitKeys, want) {
		t.Errorf("code counts against %v", s.Steps[0].LimitKeys)
	}
	if len(s.Limits) != 3 || !slices.Equal(s.Limits[1].Steps, []string{"code"}) {
		t.Errorf("limits %+v", s.Limits)
	}
	row := func(name, file string) *EnvDef {
		return &EnvDef{Group: groupEnvironment, Name: name, At: []EnvAt{{Table: "decision-providers.local", Key: "auth_env", File: file}}, UsedBy: []string{"judge"}}
	}
	if want := []*EnvDef{row("P1_KEY", "p1.toml"), row("P2_KEY", "p2.toml")}; !reflect.DeepEqual(s.Env, want) {
		t.Errorf("env %+v", s.Env)
	}
	for _, p := range []string{"p1.toml", "p2.toml"} {
		if below := d.Files[p].EnvBelow; !reflect.DeepEqual(below, []EnvBelow{{Step: "run", File: "shared.toml", Names: 2}}) {
			t.Errorf("%s: env_below %+v", p, below)
		}
	}
}

func TestEnvRows(t *testing.T) {
	b, d := document(t, "testdata/env/env.toml")
	hidden := Hidden
	want := []*EnvDef{
		{Group: groupSet, Name: "GOFLAGS", Value: hidden, At: []EnvAt{{Step: "fix", Key: "env"}}, UsedBy: []string{"fix"}},
		{Group: groupRequest, Name: "Accept", Value: "{{ inputs.accept }}", Takes: []string{"inputs.accept"}, At: []EnvAt{{Step: "notify", Key: "headers"}}, UsedBy: []string{"notify"}},
		{Group: groupRequest, Name: "Authorization", Value: hidden, Takes: []string{"env.HOOK_TOKEN"}, At: []EnvAt{{Step: "notify", Key: "headers"}}, UsedBy: []string{"notify"}},
		{Group: groupRequest, Name: "X-Hook", Value: hidden, Takes: []string{"env.HOOK_TOKEN"}, At: []EnvAt{{Step: "poll", Key: "until.api.headers"}}, UsedBy: []string{"poll"}},
		{Group: groupRequest, Name: "X-Token", Value: "{{ env.WAIT_TOKEN }}", Takes: []string{"env.WAIT_TOKEN"}, At: []EnvAt{{Step: "poll", Key: "until.api.headers"}}, UsedBy: []string{"poll"}},
		{Group: groupRequest, Name: "X-Team", Value: hidden, At: []EnvAt{{Table: "mcp-servers.tracker", Key: "headers"}}, UsedBy: []string{"served"}},
		{Group: groupRequest, Name: "auth.client.secret", Value: "{{ env.TRACKER_SECRET }}", Takes: []string{"env.TRACKER_SECRET"}, At: []EnvAt{{Table: "mcp-servers.tracker", Key: "auth.client.secret"}}, UsedBy: []string{"served"}},
		// One row for a variable two steps reference, with both.
		{Group: groupEnvironment, Name: "HOOK_TOKEN", At: []EnvAt{{Step: "notify", Key: "headers"}, {Step: "poll", Key: "until.api.headers"}}, UsedBy: []string{"notify", "poll"}},
		{Group: groupEnvironment, Name: "WAIT_TOKEN", At: []EnvAt{{Step: "poll", Key: "until.api.headers"}}, UsedBy: []string{"poll"}},
		{Group: groupEnvironment, Name: "TRACKER_SECRET", At: []EnvAt{{Table: "mcp-servers.tracker", Key: "auth.client.secret"}}, UsedBy: []string{"served"}},
		{Group: groupEnvironment, Name: "LOCAL_KEY", At: []EnvAt{{Table: "decision-providers.local", Key: "auth_env"}}, UsedBy: []string{"decide"}},
		{Group: groupProvided, Name: "TMPDIR", At: []EnvAt{{Table: "config.tmpdirs", Key: "TMPDIR"}}, UsedBy: []string{}},
		{Group: groupProvided, Name: "LOOPRAIL_OUTPUTS", At: []EnvAt{{Step: "list", Key: "run"}}, UsedBy: []string{"list"}},
		{Group: groupCommand, Name: "HOME", At: []EnvAt{{Step: "list", Key: "run"}}, UsedBy: []string{"list"}},
	}
	got := d.Files["env.toml"].Env
	if len(got) != len(want) {
		t.Fatalf("%d rows, want %d", len(got), len(want))
	}
	for i := range want {
		if !reflect.DeepEqual(got[i], want[i]) {
			gb, _ := json.Marshal(got[i])
			wb, _ := json.Marshal(want[i])
			t.Errorf("row %d:\n got %s\nwant %s", i, gb, wb)
		}
	}
	child := d.Files["child.toml"].Env
	wantChild := []*EnvDef{{Group: groupEnvironment, Name: "LOCAL_KEY", At: []EnvAt{{Table: "decision-providers.local", Key: "auth_env", File: "env.toml"}}, UsedBy: []string{"judge"}}}
	if !reflect.DeepEqual(child, wantChild) {
		t.Errorf("the child's rows: %+v", child)
	}
	if below := d.Files["env.toml"].EnvBelow; !reflect.DeepEqual(below, []EnvBelow{{Step: "child", File: "child.toml", Names: 1}}) {
		t.Errorf("env_below: %+v", below)
	}
	if strings.Contains(string(b), "-mod=mod") {
		t.Error("the value of GOFLAGS is in the document")
	}

	quiet, _ := document(t, "testdata/env/quiet.toml")
	if strings.Contains(string(quiet), `"env"`) {
		t.Errorf("a looprail that sets and reads none has env: %s", quiet)
	}
}

func TestCommandVars(t *testing.T) {
	for _, tt := range []struct {
		cmd  string
		want []string
	}{
		{`echo $HOME`, []string{"HOME"}},
		{`echo "${HOME}/x"`, []string{"HOME"}},
		{`echo ${NAME:-x} ${#LIST}`, []string{"NAME", "LIST"}},
		{`echo '$SINGLE' "$DOUBLE"`, []string{"DOUBLE"}},
		{`echo "it's $X"`, []string{"X"}},
		{`echo \$ESCAPED $1 $? $$`, nil},
		{`N=1; echo "$N"`, nil},
		{`echo "$N"; N=1`, []string{"N"}},
		{`PATH=$PATH:/x`, []string{"PATH"}},
		{`export A=1 && local B=2; echo $A $B`, nil},
		{`for f in *; do echo "$f"; done`, nil},
		{`read -r line other; echo "$line $other $rest"`, []string{"rest"}},
		{`cat "$LOOPRAIL_STATE" > "$LOOPRAIL_OUTPUTS"`, []string{"LOOPRAIL_STATE", "LOOPRAIL_OUTPUTS"}},
		{`echo $(date) $HOME $HOME`, []string{"HOME"}},
		{`echo "$HOME…" $VARé`, []string{"HOME", "VAR"}},
	} {
		if got := commandVars(tt.cmd); !slices.Equal(got, tt.want) {
			t.Errorf("%s reads %v, want %v", tt.cmd, got, tt.want)
		}
	}
}

func TestFolderDocument(t *testing.T) {
	f := load(t, "testdata/nested/mid.toml")
	b, err := FolderDocument("nested", ".", []Entry{{Path: "mid.toml", File: f}, {Path: "broken.toml", Errors: "step.x: no kind"}})
	if err != nil {
		t.Fatal(err)
	}
	var d Definition
	if err := json.Unmarshal(b, &d); err != nil {
		t.Fatal(err)
	}
	want := &FolderDef{Path: "nested", Entries: []EntryDef{{Key: "mid.toml", Path: "mid.toml"}, {Path: "broken.toml", Errors: "step.x: no kind"}}}
	if !reflect.DeepEqual(d.Folder, want) || d.Files["mid.toml"] == nil || d.Files["leaf.toml"] == nil {
		t.Errorf("folder %+v, files %v", d.Folder, len(d.Files))
	}
}

func TestDocumentEndsNoScript(t *testing.T) {
	b, err := Document(load(t, "testdata/shape/a.toml"))
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{"</script", "<!--", "<", ">"} {
		if strings.Contains(string(b), s) {
			t.Errorf("the document holds %q", s)
		}
	}
}
