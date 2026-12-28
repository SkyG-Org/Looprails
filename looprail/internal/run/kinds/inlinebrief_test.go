package kinds

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/agent/harness"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// inlineBriefSteps are an agent step and the gate on it, whose briefs %CODE
// and %REVIEW stand for.
const inlineBriefSteps = `[metadata]
spec_version = "1.3.0"
name = "t"

[inputs.static]
issue = { description = "The issue.", schema = { type = "integer" } }
notes = { description = "The notes.", schema = { type = "string" } }

[agents.coder]
lifetime = "step"

[[agents.coder.llm]]
command = ["fake-acp"]

[[step.code]]
kind = "agent"
description = "Runs code."
agent = { name = "coder" }
%CODE

[step.code.outputs]
message = { description = "The message.", schema = { type = "string" } }

[[step.review]]
kind = "agent-gate"
description = "Reviews code."
needs = ["code"]
agent = { name = "coder" }
accept = "accept"
%REVIEW
`

const (
	codeBrief   = "Fix issue {{ inputs.issue }}.\nNotes:\n{{ inputs.notes }}\n"
	reviewBrief = "Review the fix of issue {{ inputs.issue }}, which says {{ steps.code.outputs.message }}.\n"
)

// inlinePrompts runs the two steps, their briefs given as written, and
// returns the prompt each session got, in order: code's, code's failover
// after a retry, and review's.
func inlinePrompts(t *testing.T, code, review string) ([]string, *states) {
	t.Helper()
	dir := t.TempDir()
	for name, text := range map[string]string{"code.md": codeBrief, "review.md": reviewBrief} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	text := strings.NewReplacer("%CODE", code, "%REVIEW", review).Replace(inlineBriefSteps)
	f, err := spec.Parse([]byte(text), spec.Source{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	var convs []*replyConv
	spawn := func(context.Context, harness.Spec) (conversation, error) {
		reply := `{"message":"fixed it"}`
		if len(convs) == 2 {
			reply = `{"verdict":"accept"}`
		}
		c := &replyConv{reply: reply}
		convs = append(convs, c)
		return c, nil
	}
	runners := Runners()
	runners[spec.KindAgent] = &failingOver{Agent: Agent{self: []string{"/bin/looprail"}, spawn: spawn}}
	runners[spec.KindAgentGate] = Agent{self: []string{"/bin/looprail"}, spawn: spawn}
	st := &states{}
	runDir := t.TempDir()
	e := &engine.Engine{File: f, Inputs: map[string]any{"issue": int64(7), "notes": "first line\nsecond line"}, Runners: runners, Attention: &person{}, Observer: st, RunDir: runDir, Output: &bytes.Buffer{}}
	if code := e.Run(context.Background()); code != 0 || len(convs) != 3 {
		t.Fatalf("exit %d, %d sessions", code, len(convs))
	}
	out := make([]string, len(convs))
	for i, c := range convs {
		out[i] = strings.ReplaceAll(c.prompt, runDir, "<run>")
	}
	return out, st
}

// A brief given inline prompts the agent exactly as the same brief in a
// file does: its multiline input kept line for line, the note on its
// outputs, the failover's failure, the retry, and the gate's verdict, which
// accepts it either way.
func TestAnInlineBriefPromptsAsABriefFileDoes(t *testing.T) {
	t.Parallel()
	files, fileStates := inlinePrompts(t, `brief = "code.md"`, `brief = "review.md"`)
	inline, inlineStates := inlinePrompts(t, "brief_text = '''\n"+codeBrief+"'''", "brief_text = '''"+reviewBrief+"'''")
	for i := range files {
		if inline[i] != files[i] {
			t.Errorf("session %d: the inline brief's prompt\n%s\nthe brief file's\n%s", i, inline[i], files[i])
		}
	}
	if !strings.HasPrefix(files[0], "Fix issue 7.\nNotes:\nfirst line\nsecond line\n") {
		t.Errorf("the prompt does not start with the brief, its notes line for line:\n%s", files[0])
	}
	if !strings.Contains(files[1], "the session crashed") || !strings.Contains(files[1], failedMarker+": exit 1") {
		t.Errorf("the failover's prompt lacks the failure or the retry:\n%s", files[1])
	}
	if !strings.HasPrefix(files[2], "Review the fix of issue 7, which says fixed it.\n") || !strings.Contains(files[2], `write exactly "accept"`) {
		t.Errorf("the gate's prompt:\n%s", files[2])
	}
	for name, st := range map[string]*states{"file": fileStates, "inline": inlineStates} {
		if r := st.get("review"); r.Status != engine.Passed || !r.Accepted || r.Outputs["verdict"] != "accept" {
			t.Errorf("%s: the gate %+v, want it accepted", name, r)
		}
	}
}

// A file that gives one step's brief in a file and the other's inline
// prompts as one with both in files does.
func TestBriefsOfEachKindInOneFile(t *testing.T) {
	t.Parallel()
	files, _ := inlinePrompts(t, `brief = "code.md"`, `brief = "review.md"`)
	mixed, _ := inlinePrompts(t, `brief = "code.md"`, "brief_text = '''"+reviewBrief+"'''")
	if strings.Join(mixed, "\x00") != strings.Join(files, "\x00") {
		t.Errorf("a file mixing both ways prompts\n%q\nwant\n%q", mixed, files)
	}
}
