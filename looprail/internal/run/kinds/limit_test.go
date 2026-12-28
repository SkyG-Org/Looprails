package kinds

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/bgtask"
	"github.com/SkyG-Org/Looprail/looprail/internal/agent/acptest"
	"github.com/SkyG-Org/Looprail/looprail/internal/agent/harness"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// limitRows is claudeRows with a second agent whose first row is the same
// Claude model as the coder's.
const limitRows = `
[agents.reviewer]
lifetime = "step"

[[agents.reviewer.llm]]
provider = "claude"
model = "claude-opus-5-5"

[[agents.reviewer.llm]]
provider = "codex"
`

const limitSteps = `
[[step.code]]
kind = "agent"
description = "Runs code."
agent = { name = "coder" }
brief = "brief.md"
on_fail = "code"

[step.code.outputs]
message = { description = "The message.", schema = { type = "string" } }

[[step.again]]
kind = "agent"
description = "Runs code again."
agent = { name = "coder" }
brief = "brief.md"
needs = ["code"]

[step.again.outputs]
message = { description = "The message.", schema = { type = "string" } }

[[step.review]]
kind = "agent"
description = "Reviews."
agent = { name = "reviewer" }
brief = "brief.md"
needs = ["again"]

[step.review.outputs]
message = { description = "The message.", schema = { type = "string" } }
`

func limitFile() string {
	return fmt.Sprintf(claudeRows, "claude-opus-5-5") + limitRows + limitSteps
}

func pinRow(i int) func(*spec.File) error {
	return func(f *spec.File) error {
		sets := spec.Sets{}
		set, err := spec.ParseSet("@coder", fmt.Sprintf("llm=%d", i))
		if err != nil {
			return err
		}
		sets.Add("@coder", set)
		return f.ApplySets(sets)
	}
}

// A usage limit asks a person whether to switch, and a switch moves the
// agent to its next row, for this step and every later one of any agent.
func TestAUsageLimitMovesTheAgentToItsNextRow(t *testing.T) {
	t.Parallel()
	r := runSessions(t, limitFile(), map[string][]string{
		"CLAUDE": {"-models", "default,opus", "-limit"},
		"CODEX":  {"-reply", `{"message":"codex"}`},
	}, nil, "switch|")
	if r.code != 0 {
		t.Fatalf("exit %d\n%s", r.code, r.output)
	}
	// The fake's command stands for each row's harness in its model.
	const ask = "Step code: the coder agent's model llm[0] (%s claude-opus-5-5 (alias opus)) failed with a provider error: Internal error: You've hit your limit · resets 5pm (UTC). Switch to llm[1] (%s default model)? Answer switch to run the step on it, or fail to fail the step."
	fake := strings.TrimSuffix(r.st.get("review").Model, " default model")
	if len(r.asks) != 1 || r.asks[0].Ask != fmt.Sprintf(ask, fake, fake) || !slices.Equal(r.asks[0].Choices, []string{"switch", "fail"}) || r.asks[0].Failure != nil {
		t.Fatalf("asks %+v", r.asks)
	}
	code := r.st.get("code")
	if code.Status != engine.Passed || code.Outputs["message"] != "codex" || code.Loops != 1 || code.Retry != 0 || code.Returns != 0 {
		t.Errorf("code %+v", code)
	}
	if !strings.Contains(code.Session, "llm[0]") || !strings.Contains(code.Session, "failed with a provider error") || !strings.Contains(code.Session, "llm[1]") {
		t.Errorf("code's session says %q", code.Session)
	}
	if !strings.Contains(r.output, "failed with a provider error, so it runs on llm[1]") {
		t.Errorf("the output does not show the switch:\n%s", r.output)
	}
	for _, name := range []string{"code", "again", "review"} {
		if st := r.st.get(name); !strings.HasSuffix(st.Model, "default model") {
			t.Errorf("%s shows the model as %q, not the codex row", name, st.Model)
		}
	}
	want := []string{
		"session/new", "session/set_config_option model=opus", "session/prompt",
		"session/new", "session/prompt",
		"session/new", "session/prompt",
		"session/new", "session/prompt",
	}
	if !slices.Equal(r.calls, want) {
		t.Errorf("calls %q, want %q", r.calls, want)
	}
	if len(r.prompts) != 4 || !strings.Contains(r.prompts[1], "Fix issue 7.") || !strings.Contains(r.prompts[1], "stopped at a provider error") {
		t.Errorf("prompts %q", r.prompts)
	}
	dir := stepDirWith(t, r.runDir, "code", "reply-limited-1.md")
	if got := readFile(t, filepath.Join(dir, "reply-limited-1.md")); strings.Contains(got, "codex") {
		t.Errorf("reply-limited-1.md holds the next row's reply: %q", got)
	}
	if got := readFile(t, filepath.Join(dir, "reply.md")); !strings.Contains(got, `{"message":"codex"}`) {
		t.Errorf("reply.md is not the codex row's: %q", got)
	}
	if got := readFile(t, filepath.Join(dir, "prompt-limited-1.md")); got != r.prompts[0] {
		t.Errorf("prompt-limited-1.md %q, want the first row's prompt %q", got, r.prompts[0])
	}
	if got := readFile(t, filepath.Join(dir, "prompt.md")); got != r.prompts[1] {
		t.Errorf("prompt.md %q, want the codex row's prompt %q", got, r.prompts[1])
	}
}

// stepDirWith is the folder of a run of step that holds the file name.
func stepDirWith(t *testing.T, runDir, step, name string) string {
	t.Helper()
	var found []string
	filepath.WalkDir(filepath.Join(runDir, "steps", step), func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && d.Name() == name {
			found = append(found, filepath.Dir(path))
		}
		return nil
	})
	if len(found) != 1 {
		t.Fatalf("%s of step %s is in %q", name, step, found)
	}
	return found[0]
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// heldRows is a run-long coder and a reviewer whose first rows are the same
// Claude model, and three steps: code, then a review that hits a usage limit
// on that model, then code again on the coder's held session.
const heldRows = `
[harnesses.claude]
command = %CLAUDE

[harnesses.codex]
command = %CODEX

[agents.coder]
lifetime = "run"

[[agents.coder.llm]]
provider = "claude"
model = "claude-opus-5-5"

[[agents.coder.llm]]
provider = "codex"

[agents.reviewer]
lifetime = "step"

[[agents.reviewer.llm]]
provider = "claude"
model = "claude-opus-5-5"

[[agents.reviewer.llm]]
provider = "codex"

[[step.code]]
kind = "agent"
description = "Runs code."
agent = { name = "coder" }
brief = "brief.md"

[step.code.outputs]
message = { description = "The message.", schema = { type = "string" } }

[[step.review]]
kind = "agent"
description = "Reviews."
agent = { name = "reviewer" }
brief = "brief.md"
needs = ["code"]

[step.review.outputs]
notes = { description = "The notes.", schema = { type = "string" } }

[[step.again]]
kind = "agent"
description = "Runs code again."
agent = { name = "coder" }
brief = "brief.md"
needs = ["review"]

[step.again.outputs]
message = { description = "The message.", schema = { type = "string" } }
`

const limitMessage = "You've hit your limit · resets 5pm (UTC)"

const forbiddenRows = `
[harnesses.claude]
command = %CLAUDE

[harnesses.codex]
command = %CODEX

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"
model = "claude-opus-5-5"

[[agents.coder.llm]]
provider = "claude"
model = "claude-sonnet-5-5"

[[agents.coder.llm]]
provider = "codex"
model = "gpt-5"
`

// brokenRows is a coder whose second row runs on another harness than
// its first and third.
const brokenRows = `
[harnesses.claude]
command = %CLAUDE

[harnesses.code]
command = %CODE

[harnesses.codex]
command = %CODEX

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
provider = "claude"
model = "claude-opus-5-5"

[[agents.coder.llm]]
provider = "code"

[[agents.coder.llm]]
provider = "codex"
`

// notesStep is a step of the coder after code, whose prompt asks for notes.
const notesStep = `
[[step.notes]]
kind = "agent"
description = "Writes notes."
agent = { name = "coder" }
brief = "brief.md"
needs = ["code"]

[step.notes.outputs]
notes = { description = "The notes.", schema = { type = "string" } }
`

// rowScript is what a fake harness does: refuse a model it does not offer,
// fail to start, or answer each prompt.
type rowScript struct {
	offered []string
	start   error
	limit   bool
	limitOn string
	crash   error
	// reply answers a prompt, and failoverReply a failover's; either one
	// empty answers with the harness's name in each field the prompt asks for.
	reply, failoverReply string
}

// fakeRows starts the sessions of a run with no process, as scripts says for
// each harness command, and records each start it was asked for, as the
// command and the model, its spec and each prompt.
type fakeRows struct {
	scripts map[string]rowScript
	mu      sync.Mutex
	tried   []string
	specs   []harness.Spec
	prompts []string
}

func (f *fakeRows) spawn(_ context.Context, sp harness.Spec) (conversation, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.tried = append(f.tried, strings.TrimSpace(sp.Command[0]+" "+sp.Model))
	f.specs = append(f.specs, sp)
	s := f.scripts[sp.Command[0]]
	if len(s.offered) > 0 && !slices.Contains(s.offered, sp.Model) {
		return nil, &harness.ModelNotOfferedError{Model: sp.Model, Offered: s.offered}
	}
	if s.start != nil {
		return nil, s.start
	}
	return &fakeSession{f: f, name: sp.Command[0], s: s}, nil
}

type fakeSession struct {
	f    *fakeRows
	name string
	s    rowScript
}

func (c *fakeSession) Prompt(_ context.Context, text string) (harness.Turn, error) {
	c.f.mu.Lock()
	c.f.prompts = append(c.f.prompts, text)
	c.f.mu.Unlock()
	reply := c.s.reply
	if strings.Contains(text, failedMarker) {
		reply = c.s.failoverReply
	}
	switch {
	case c.s.crash != nil:
		return harness.Turn{}, c.s.crash
	case c.s.limit || c.s.limitOn != "" && strings.Contains(text, c.s.limitOn):
		return harness.Turn{}, &harness.LimitedError{Msg: limitMessage}
	case reply != "":
		return harness.Turn{Text: reply}, nil
	}
	fields := map[string]string{}
	for _, line := range strings.Split(text, "\n") {
		if name, schema, ok := strings.Cut(line, ": matches the JSON Schema "); ok && strings.HasPrefix(name, "- ") && strings.Contains(schema, `"type":"string"`) {
			fields[name[2:]] = c.name
		}
	}
	b, err := json.Marshal(fields)
	return harness.Turn{Text: string(b)}, err
}

func (c *fakeSession) BackgroundTasks() bool      { return false }
func (c *fakeSession) SetIdleLimit(time.Duration) {}
func (c *fakeSession) Exited() bool               { return false }
func (c *fakeSession) Close() error               { return nil }

var harnessVar = regexp.MustCompile(`%[A-Z]+`)

// runRows runs text with every %NAME a harness command ["name"] that rows
// fakes, with run.on_provider_error set to onError.
func runRows(t *testing.T, text string, scripts map[string]rowScript, prepare func(*spec.File) error, onError string, answers ...string) (agentRun, *fakeRows) {
	t.Helper()
	f := &fakeRows{scripts: scripts}
	runners := Runners()
	runners[spec.KindAgent] = Agent{spawn: f.spawn}
	runners[spec.KindAgentGate] = runners[spec.KindAgent]
	text = harnessVar.ReplaceAllStringFunc(text, func(v string) string { return fmt.Sprintf("[%q]", strings.ToLower(v[1:])) })
	r := runEngine(t, runners, text, nil, prepare, func(e *engine.Engine) { e.OnProviderError = onError }, answers...)
	r.prompts = f.prompts
	return r, f
}

func pinConfig(f *spec.File) error {
	sets := spec.Sets{}
	set, err := spec.ParseSet("@coder", "llm=0,config.effort=low")
	if err != nil {
		return err
	}
	sets.Add("@coder", set)
	return f.ApplySets(sets)
}

func hasEnv(sp harness.Spec, kv string) bool { return slices.Contains(sp.Env, kv) }

func TestTheRowsAnAgentTries(t *testing.T) {
	failover := strings.Replace(limitFile(), "on_fail = \"code\"\n", "failover = \"agent\"\n", 1)
	limited := map[string]rowScript{"claude": {limit: true}, "codex": {limit: true}}
	claudeLimited := map[string]rowScript{"claude": {limit: true}, "codex": {}}
	claude := func(model string) string { return fmt.Sprintf(claudeRows, model) + namedCode }
	pinEnv := strings.Replace(namedCode, `brief = "brief.md"`, "brief = \"brief.md\"\nenv = { ANTHROPIC_DEFAULT_OPUS_MODEL = \"claude-opus-5-1\" }", 1)
	for _, c := range []struct {
		name    string
		text    string
		env     map[string]string
		rows    map[string]rowScript
		prepare func(*spec.File) error
		answers []string
		// onError is run.on_provider_error; empty is switch, as these
		// cases are about the rows a switch tries.
		onError string
		// tried is every start, in order; nil leaves it to check.
		tried []string
		check func(t *testing.T, r agentRun, f *fakeRows)
	}{{
		name: "a usage limit moves the agent and later steps to the next row",
		text: limitFile(), rows: claudeLimited,
		tried: []string{"claude opus", "codex", "codex", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			code := r.st.get("code")
			if code.Status != engine.Passed || code.Outputs["message"] != "codex" || code.Loops != 1 || code.Retry != 0 || code.Returns != 0 || len(r.asks) != 0 {
				t.Errorf("code %+v, asks %+v", code, r.asks)
			}
			if !strings.Contains(code.Session, "llm[0]") || !strings.Contains(code.Session, "failed with a provider error") || !strings.Contains(code.Session, "llm[1]") {
				t.Errorf("code's session says %q", code.Session)
			}
			for _, name := range []string{"code", "again", "review"} {
				if st := r.st.get(name); !strings.HasSuffix(st.Model, "default model") {
					t.Errorf("%s shows the model as %q, not the codex row", name, st.Model)
				}
			}
		},
	}, {
		name: "every row limited fails as limited",
		text: limitFile(), rows: limited,
		tried: []string{"claude opus", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			st := r.st.get("code")
			if st.Status != engine.Failed || st.Outcome != engine.Limited || st.Returns != 0 || st.Loops != 1 || strings.Contains(st.Error, "no llm row started") {
				t.Errorf("%+v", st)
			}
			if len(r.asks) != 1 || len(r.prompts) != 2 {
				t.Errorf("asks %+v, prompts %q", r.asks, r.prompts)
			}
		},
	}, {
		name: "a retry after a usage limit runs the last row once",
		text: limitFile(), rows: limited, answers: []string{"retry|"},
		tried: []string{"claude opus", "codex", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); st.Status != engine.Failed || st.Outcome != engine.Limited || st.Retry != 1 || len(r.asks) != 2 {
				t.Errorf("%+v, asks %+v", st, r.asks)
			}
		},
	}, {
		name: "a held session on a row another step exhausted moves to the next row",
		text: heldRows, rows: map[string]rowScript{"claude": {limitOn: "- notes:"}, "codex": {}},
		tried: []string{"claude opus", "claude opus", "codex", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if code := r.st.get("code"); code.Outputs["message"] != "claude" {
				t.Errorf("code %+v", code)
			}
			again := r.st.get("again")
			if again.Status != engine.Passed || again.Outputs["message"] != "codex" || !strings.Contains(again.Session, "earlier in this run, so it runs on llm[1]") {
				t.Errorf("again %+v", again)
			}
		},
	}, {
		name: "a failover agent starts no exhausted row",
		text: failover, rows: limited,
		tried: []string{"claude opus", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); st.Status != engine.Failed || st.Outcome != engine.Limited {
				t.Errorf("%+v", st)
			}
		},
	}, {
		name: "a switched failover keeps the original failure",
		text: failover, rows: map[string]rowScript{"claude": {reply: "not json", limitOn: failedMarker}, "codex": {}},
		onError: engine.OnProviderErrorAsk, answers: []string{"fail|", "switch|"},
		tried: []string{"claude opus", "claude opus", "codex", "codex", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			code := r.st.get("code")
			if r.code != 0 || code.Status != engine.Passed || code.Outputs["message"] != "codex" || code.Failover == "" {
				t.Fatalf("exit %d, code %+v\n%s", r.code, code, r.output)
			}
			dir := stepDirWith(t, r.runDir, "code", "prompt-limited-1.md")
			if got := readFile(t, filepath.Join(dir, "prompt-limited-1.md")); !strings.Contains(got, failedMarker) {
				t.Errorf("the failover's first row was not told the failure:\n%s", got)
			}
			got := readFile(t, filepath.Join(dir, "prompt.md"))
			for _, want := range []string{failedMarker, "does not end with a JSON object", "stopped at a provider error"} {
				if !strings.Contains(got, want) {
					t.Errorf("the switched row's prompt.md lacks %q:\n%s", want, got)
				}
			}
			if !slices.Contains(r.prompts, got) {
				t.Errorf("prompt.md is not a prompt the codex row got:\n%s", got)
			}
		},
	}, {
		name: "a pinned row goes to failover on a usage limit",
		text: limitFile(), rows: claudeLimited, prepare: pinRow(0),
		tried: []string{"claude opus"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); st.Status != engine.Failed || st.Outcome != engine.Limited || st.Returns != 0 || len(r.asks) != 1 {
				t.Errorf("%+v, asks %+v", st, r.asks)
			}
		},
	}, {
		name: "a pinned row is the only one tried",
		text: configRows + namedCode, rows: map[string]rowScript{"code": {}}, prepare: pinConfig,
		tried: []string{"code"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); r.code != 0 || st.Status != engine.Passed || f.specs[0].Config["effort"] != "low" {
				t.Errorf("exit %d, %+v, config %v", r.code, st, f.specs[0].Config)
			}
		},
	}, {
		name: "a usage limit skips the rows looprail models forbids",
		text: forbiddenRows + namedCode, env: map[string]string{ModelsEnv: "claude-opus-5-5, gpt-5"}, rows: claudeLimited,
		tried: []string{"claude opus", "codex gpt-5"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if code := r.st.get("code"); code.Status != engine.Passed || code.Outputs["message"] != "codex" || !strings.Contains(code.Session, "so it runs on llm[2]") {
				t.Errorf("code %+v", code)
			}
		},
	}, {
		name: "a retry after a fail runs the row that failed, not one exhausted before",
		text: brokenRows + namedCode + notesStep, rows: map[string]rowScript{"claude": {limit: true}, "code": {limitOn: "- notes:"}, "codex": {}},
		onError: engine.OnProviderErrorAsk, answers: []string{"switch|", "fail|", "retry|", "fail|"},
		tried: []string{"claude opus", "code", "code", "code"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if code := r.st.get("code"); code.Status != engine.Passed || code.Outputs["message"] != "code" {
				t.Errorf("code %+v", code)
			}
			if notes := r.st.get("notes"); notes.Status != engine.Failed || notes.Outcome != engine.Limited || notes.Retry != 1 {
				t.Errorf("notes %+v", notes)
			}
			if len(r.asks) != 5 || !strings.Contains(r.asks[3].Ask, "llm[1] (code") || !strings.Contains(r.asks[3].Ask, "Switch to llm[2]") {
				t.Errorf("asks %+v", r.asks)
			}
		},
	}, {
		name: "a named row that does not start says which row runs",
		text: brokenRows + namedCode, rows: map[string]rowScript{"claude": {limit: true}, "code": {start: errors.New("the harness is broken")}, "codex": {}},
		onError: engine.OnProviderErrorAsk, answers: []string{"switch|"},
		tried: []string{"claude opus", "code", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if len(r.asks) != 1 || !strings.Contains(r.asks[0].Ask, "Switch to llm[1] (code") {
				t.Errorf("asks %+v", r.asks)
			}
			code := r.st.get("code")
			if code.Status != engine.Passed || code.Outputs["message"] != "codex" || !strings.Contains(code.Session, "so it runs on llm[2]") {
				t.Errorf("code %+v", code)
			}
			if !regexp.MustCompile(`llm\[1\] \(code[^)]*\) of agent coder did not start, so the step runs on llm\[2\] \(codex`).MatchString(r.output) {
				t.Errorf("the output does not say the named row did not start:\n%s", r.output)
			}
		},
	}, {
		name: "parallel steps share an exhausted row",
		text: fmt.Sprintf(claudeRows, "claude-opus-5-5") + strings.ReplaceAll(namedCode, "step.code", "step.one") + strings.ReplaceAll(namedCode, "step.code", "step.two"),
		rows: claudeLimited,
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if r.code != 0 || len(r.asks) != 0 {
				t.Fatalf("exit %d, asks %+v\n%s", r.code, r.asks, r.output)
			}
			for _, name := range []string{"one", "two"} {
				if st := r.st.get(name); st.Status != engine.Passed || st.Outputs["message"] != "codex" || !strings.HasSuffix(st.Model, "default model") {
					t.Errorf("%s %+v", name, st)
				}
			}
			// A step tries the Claude row only while the other has not
			// exhausted it yet.
			claude := count(f.tried, "claude opus")
			if claude < 1 || claude > 2 || count(f.tried, "codex") != 2 || len(r.prompts) != claude+2 {
				t.Errorf("tried %q, prompts %d", f.tried, len(r.prompts))
			}
		},
	}, {
		name: "no row started names each row's error",
		text: configRows + namedCode, rows: map[string]rowScript{"code": {start: errors.New("config option effort is not offered")}},
		tried: []string{"code", "code"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			st := r.st.get("code")
			for _, want := range []string{"agent coder: no llm row started", "llm[0]: code: config option effort is not offered", "llm[1]: code: config option effort is not offered"} {
				if !strings.Contains(st.Error, want) {
					t.Errorf("the error lacks %q: %s", want, st.Error)
				}
			}
		},
	}, {
		name:  "a crash does not switch rows",
		text:  strings.Replace(limitFile(), "on_fail = \"code\"\n", "on_fail = \"code\"\nmax_loops = 1\n", 1),
		rows:  map[string]rowScript{"claude": {crash: errors.New("the harness exited: upstream answered 429: you've hit your quota")}, "codex": {}},
		tried: []string{"claude opus"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); st.Status != engine.Failed || st.Outcome != "" || st.Returns != 1 {
				t.Errorf("%+v", st)
			}
			if len(r.prompts) != 3 || !strings.HasPrefix(r.prompts[2], "This step failed: ") {
				t.Errorf("on_fail did not loop on a crash, then summarise: %q", r.prompts)
			}
		},
	}, {
		name:  "a failover starts a new session told the failure",
		text:  strings.Replace(strings.Replace(codeStep, "model = \"big\"\n", "", 1), `brief = "brief.md"`, "brief = \"brief.md\"\nfailover = \"agent\"", 1),
		rows:  map[string]rowScript{"code": {reply: "not json", failoverReply: `{"message":"second try"}`}},
		tried: []string{"code", "code"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); r.code != 0 || st.Status != engine.Passed || st.Outputs["message"] != "second try" || st.Failover == "" || len(r.asks) != 0 {
				t.Fatalf("exit %d, %+v, asks %+v", r.code, st, r.asks)
			}
			last := r.prompts[len(r.prompts)-1]
			if len(r.prompts) != 2+jsonFixes || !strings.HasPrefix(last, "Fix issue 7.") || !strings.Contains(last, "does not end with a JSON object") {
				t.Errorf("prompts %q", r.prompts)
			}
		},
	}, {
		name: "a claude row pins its version in its own env",
		text: claude("claude-opus-5-5"), env: map[string]string{"ANTHROPIC_DEFAULT_OPUS_MODEL": "outer"},
		rows:  map[string]rowScript{"claude": {offered: []string{"default", "opus", "sonnet"}}, "codex": {}},
		tried: []string{"claude opus"},
		check: checkPin("claude-opus-5-5", "outer"),
	}, {
		name: "a claude row's short model pins its version in its own env",
		text: claude("opus-5-5"), env: map[string]string{"ANTHROPIC_DEFAULT_OPUS_MODEL": "outer"},
		rows:  map[string]rowScript{"claude": {offered: []string{"default", "opus", "sonnet"}}, "codex": {}},
		tried: []string{"claude opus"},
		check: checkPin("claude-opus-5-5", "outer"),
	}, {
		name:  "the step's env wins over the row's pin",
		text:  fmt.Sprintf(claudeRows, "claude-opus-5-5") + pinEnv,
		rows:  map[string]rowScript{"claude": {offered: []string{"default", "opus"}}, "codex": {}},
		tried: []string{"claude opus"},
		check: checkPin("claude-opus-5-1", "claude-opus-5-5"),
	}, {
		name: "another row of the agent gets no claude pin",
		text: claude("claude-opus-5-5"), env: map[string]string{"ANTHROPIC_DEFAULT_OPUS_MODEL": "outer"},
		rows:  map[string]rowScript{"claude": {offered: []string{"default", "sonnet"}}, "codex": {}},
		tried: []string{"claude opus", "codex"},
		check: func(t *testing.T, r agentRun, f *fakeRows) {
			if st := r.st.get("code"); r.code != 0 || st.Status != engine.Passed {
				t.Fatalf("exit %d, %+v\n%s", r.code, st, r.output)
			}
			if !hasEnv(f.specs[1], "ANTHROPIC_DEFAULT_OPUS_MODEL=outer") {
				t.Errorf("the codex row got the Claude row's pin: %q", f.specs[1].Env)
			}
		},
	}} {
		t.Run(c.name, func(t *testing.T) {
			if len(c.env) == 0 {
				t.Parallel()
			}
			for k, v := range c.env {
				t.Setenv(k, v)
			}
			r, f := runRows(t, c.text, c.rows, c.prepare, cmp.Or(c.onError, engine.OnProviderErrorSwitch), c.answers...)
			if c.tried != nil && !slices.Equal(f.tried, c.tried) {
				t.Errorf("tried %q, want %q", f.tried, c.tried)
			}
			c.check(t, r, f)
		})
	}
}

// checkPin checks that the step ran on its Claude row, pinned to version and
// not to other.
func checkPin(version, other string) func(*testing.T, agentRun, *fakeRows) {
	return func(t *testing.T, r agentRun, f *fakeRows) {
		st := r.st.get("code")
		if r.code != 0 || st.Status != engine.Passed {
			t.Fatalf("exit %d, %+v\n%s", r.code, st, r.output)
		}
		if sp := f.specs[0]; sp.Model != "opus" || !hasEnv(sp, "ANTHROPIC_DEFAULT_OPUS_MODEL="+version) || hasEnv(sp, "ANTHROPIC_DEFAULT_OPUS_MODEL="+other) {
			t.Errorf("the Claude row starts with model %q and env %q", sp.Model, sp.Env)
		}
		if !strings.Contains(st.Model, version+" (alias opus)") {
			t.Errorf("the step shows the model as %q", st.Model)
		}
	}
}

// providerSteps are code and again, on the coder of claudeRows, whose
// claude row the fake's first flags fail.
const providerSteps = namedCode + `
[[step.again]]
kind = "agent"
description = "Runs code again."
agent = { name = "coder" }
brief = "brief.md"
needs = ["code"]

[step.again.outputs]
message = { description = "The message.", schema = { type = "string" } }
`

// runProviderRows runs providerSteps with the claude row's harness as
// claude's flags say and the codex row's answering, with
// run.on_provider_error set to onError.
func runProviderRows(t *testing.T, claude []string, onError string, answers ...string) sessionRun {
	t.Helper()
	log := filepath.Join(t.TempDir(), "calls")
	flags := map[string][]string{
		"CLAUDE": append([]string{"-log", log, "-models", "default,opus"}, claude...),
		"CODEX":  {"-log", log, "-reply", `{"message":"codex"}`},
	}
	r := runEngine(t, Runners(), fmt.Sprintf(claudeRows, "claude-opus-5-5")+providerSteps, flags, nil, func(e *engine.Engine) { e.OnProviderError = onError }, answers...)
	return sessionRun{agentRun: r, calls: acptest.Calls(t, log)}
}

// providerErrors are the provider errors of LRP-0039 as the fake makes them
// on the first row: whether a failed step's outcome is limited, and what
// the provider's reason says.
var providerErrors = []struct {
	name    string
	flags   []string
	limited bool
	says    string
}{
	{"a usage limit", []string{"-error-kind", "rate_limit", "-error", "Rate limited"}, true, "Internal error: Rate limited"},
	{"an API error", []string{"-error-status", "429", "-error", "slow down"}, true, "Internal error: slow down"},
	{"an ACP error", []string{"-error", "upstream unavailable"}, false, "session/prompt: Internal error: upstream unavailable"},
	{"a harness that exits", []string{"-crash"}, false, "session/prompt: the harness exited"},
	{"a refusal", []string{"-reply", `{"message":"claude"}`, "-stop", "refusal"}, false, "the harness refused the prompt"},
	{"a reply with no JSON", []string{"-reply", "not json"}, false, "(and still after asking 2 times for it again)"},
}

// Each provider error asks a person, by default, whether the agent moves to
// its next row: switch moves it, for the step and the later ones, and fail
// fails the step with the outcome it has today and leaves the row to the
// later steps. run.on_provider_error = "switch" moves it unasked, and
// "fail" never.
func TestAProviderErrorAsksBeforeTheAgentSwitchesRows(t *testing.T) {
	t.Parallel()
	opus := "session/set_config_option model=opus"
	for _, pe := range providerErrors {
		for _, c := range []struct {
			onError  string
			answers  []string
			switched bool
			// asked is how many switch questions there are.
			asked int
		}{
			{"", []string{"switch|"}, true, 1},
			{"", []string{"fail|", "skip|", "fail|"}, false, 2},
			{engine.OnProviderErrorAsk, []string{"switch"}, true, 1},
			{engine.OnProviderErrorSwitch, nil, true, 0},
			{engine.OnProviderErrorFail, []string{"skip|"}, false, 0},
		} {
			t.Run(fmt.Sprintf("%s, %q, %q", pe.name, c.onError, c.answers), func(t *testing.T) {
				t.Parallel()
				r := runProviderRows(t, pe.flags, c.onError, c.answers...)
				var switches []engine.Question
				for _, q := range r.asks {
					if slices.Equal(q.Choices, []string{"switch", "fail"}) {
						switches = append(switches, q)
					}
				}
				if len(switches) != c.asked {
					t.Fatalf("%d switch questions, want %d: %+v", len(switches), c.asked, r.asks)
				}
				for _, q := range switches {
					// The fake's command stands for each row's harness.
					ok := strings.HasPrefix(q.Ask, "Step "+q.Step+": the coder agent's model llm[0] (") && strings.Contains(q.Ask, " claude-opus-5-5 (alias opus)) failed with a provider error: ") &&
						strings.Contains(q.Ask, pe.says) && strings.HasSuffix(q.Ask, " default model)? Answer switch to run the step on it, or fail to fail the step.")
					if q.Failure != nil || q.Item != nil || !ok || !strings.Contains(q.Ask, ". Switch to llm[1] (") {
						t.Errorf("the question %+v does not say %q", q, pe.says)
					}
					if q.Check(engine.Answer{Action: "switch"}) != nil || q.Check(engine.Answer{Text: "fail"}) != nil || q.Check(engine.Answer{Action: "retry"}) == nil {
						t.Error("the question takes other answers than switch and fail")
					}
				}
				code, again := r.st.get("code"), r.st.get("again")
				if c.switched {
					if r.code != 0 || code.Status != engine.Passed || code.Outputs["message"] != "codex" || code.Retry != 0 || code.Loops != 1 || !strings.Contains(code.Session, "failed with a provider error, so it runs on llm[1]") {
						t.Fatalf("exit %d, code %+v\n%s", r.code, code, r.output)
					}
					if again.Status != engine.Passed || !strings.HasSuffix(again.Model, "default model") || count(r.calls, opus) != 1 {
						t.Errorf("the row was not exhausted for the run: again %+v, calls %q", again, r.calls)
					}
					if !slices.ContainsFunc(r.prompts, func(p string) bool {
						return strings.HasPrefix(p, "Fix issue 7.") && strings.Contains(p, "stopped at a provider error") && strings.Contains(p, pe.says)
					}) {
						t.Errorf("no prompt told the next row why it takes over: %q", r.prompts)
					}
					return
				}
				// The person skipped code's failure, and again ran on the
				// same row, which the fail left to it.
				want := ""
				if pe.limited {
					want = engine.Limited
				}
				if again.Status != engine.Failed || again.Outcome != want || !strings.Contains(again.Error, pe.says) || count(r.calls, opus) != 2 || count(r.calls, "session/new") != 2 {
					t.Errorf("again %+v, calls %q", again, r.calls)
				}
				if failures := len(r.asks) - len(switches); failures != 2 {
					t.Errorf("%d failure questions, want 2: %+v", failures, r.asks)
				}
			})
		}
	}
}

// With no row to switch to, a pinned agent or one on its last row is asked
// nothing, and fails as it did: limited for a usage limit, which exhausts
// the row.
func TestAProviderErrorWithNoNextRowAsksNothing(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		text    string
		rows    map[string]rowScript
		prepare func(*spec.File) error
		outcome string
		tried   []string
	}{
		{"a pinned agent's usage limit", limitFile(), map[string]rowScript{"claude": {limit: true}, "codex": {}}, pinRow(0), engine.Limited, []string{"claude opus"}},
		{"a pinned agent's reply with no JSON", limitFile(), map[string]rowScript{"claude": {reply: "not json"}, "codex": {}}, pinRow(0), "", []string{"claude opus"}},
		{"the last row's usage limit", limitFile(), map[string]rowScript{"claude": {limit: true}, "codex": {limit: true}}, nil, engine.Limited, []string{"claude opus", "codex"}},
		{"the last row's reply with no JSON", limitFile(), map[string]rowScript{"claude": {limit: true}, "codex": {reply: "not json"}}, nil, "", []string{"claude opus", "codex"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			// The first switch, from claude to codex, is answered; the
			// failure question then stops the run.
			var answers []string
			wantAsks := 1
			if len(c.tried) > 1 {
				answers, wantAsks = []string{"switch|"}, 2
			}
			r, f := runRows(t, strings.Replace(c.text, "on_fail = \"code\"\n", "", 1), c.rows, c.prepare, engine.OnProviderErrorAsk, answers...)
			if !slices.Equal(f.tried, c.tried) {
				t.Errorf("tried %q, want %q", f.tried, c.tried)
			}
			if len(r.asks) != wantAsks || r.asks[len(r.asks)-1].Failure == nil {
				t.Errorf("asks %+v", r.asks)
			}
			if st := r.st.get("code"); st.Status != engine.Failed || st.Outcome != c.outcome {
				t.Errorf("code %+v", st)
			}
		})
	}
}

// Failures that are no provider error never ask about the row or switch
// it, whatever run.on_provider_error says.
func TestOtherFailuresDoNotSwitchRows(t *testing.T) {
	t.Parallel()
	const gate = `
[[step.code]]
kind = "agent-gate"
description = "Judges."
agent = { name = "coder" }
brief = "brief.md"
accept = "ok"
`
	text := fmt.Sprintf(claudeRows, "claude-opus-5-5")
	for _, c := range []struct {
		name  string
		steps string
		row   rowScript
	}{
		{"a rejected verdict", gate, rowScript{reply: `{"verdict":"no"}`}},
		{"the wrong outputs", namedCode, rowScript{reply: `{"other":"x"}`}},
		{"a refused permission", namedCode, rowScript{crash: &harness.PermissionError{Tool: "Edit", Why: "read-only"}}},
		{"a repeated call", namedCode, rowScript{crash: &harness.RepeatError{Tool: "Bash", Message: "no such file", Times: 5}}},
		{"an idle wait", namedCode, rowScript{crash: &bgtask.IdleError{Limit: time.Minute}}},
		{"a step timeout", namedCode, rowScript{crash: context.DeadlineExceeded}},
	} {
		for _, onError := range []string{engine.OnProviderErrorAsk, engine.OnProviderErrorSwitch, engine.OnProviderErrorFail} {
			t.Run(c.name+", "+onError, func(t *testing.T) {
				t.Parallel()
				r, f := runRows(t, text+c.steps, map[string]rowScript{"claude": c.row, "codex": {}}, nil, onError)
				if !slices.Equal(f.tried, []string{"claude opus"}) {
					t.Errorf("tried %q", f.tried)
				}
				for _, q := range r.asks {
					if q.Failure == nil {
						t.Errorf("asked %+v", q)
					}
				}
				if st := r.st.get("code"); st.Status != engine.Failed {
					t.Errorf("code %+v", st)
				}
			})
		}
	}
}
