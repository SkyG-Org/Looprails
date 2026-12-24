// This file is not part of any Go package of the repo. The Blood tests of
// internal/front/attach lay it into looprail/internal/run/rundir with go
// test -overlay, so it reads Go's package from the inside, and run
//
//	go test -count=1 -overlay <overlay.json> -run '^TestBloodAttachSurface$' ./internal/run/rundir/ -args <dir>
//
// in looprail/. It reads <dir>/cases.json, a mode and replies, and writes
// <dir>/go.json: what Go's AppendReply makes of each reply in a run folder
// this process claimed, and of one in a folder no process runs, and the
// operator part and the title in force of state.json once Record.Operator
// applied a run of title events. Those are what the surface of the Blood
// package stands in for, until looprail.run.rundir's second batch and the
// engine's operator.go are ported.
package rundir

import (
	"encoding/json"
	"flag"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
)

func TestBloodAttachSurface(t *testing.T) {
	if flag.NArg() == 0 {
		t.Skip("the Blood tests of internal/front/attach name the folder")
	}
	dir := flag.Arg(0)
	b, err := os.ReadFile(filepath.Join(dir, "cases.json"))
	if err != nil {
		t.Fatal(err)
	}
	var in struct {
		Mode    string   `json:"mode"`
		Replies []string `json:"replies"`
		Titles  []struct {
			Person string   `json:"person"`
			Events []string `json:"events"`
		} `json:"titles"`
	}
	if err := json.Unmarshal(b, &in); err != nil {
		t.Fatal(err)
	}
	out := struct {
		Errors  []string          `json:"errors"`
		Idle    string            `json:"idle"`
		Replies string            `json:"replies"`
		Titles  []json.RawMessage `json:"titles"`
	}{Errors: []string{}, Titles: []json.RawMessage{}}

	run := filepath.Join(dir, "go-run")
	claim, err := ClaimRun(run)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range in.Replies {
		e := ""
		if err := AppendReply(run, in.Mode, []byte(r)); err != nil {
			e = strings.ReplaceAll(err.Error(), run, "<dir>")
		}
		out.Errors = append(out.Errors, e)
	}
	claim.Release()
	got, _ := os.ReadFile(filepath.Join(run, RepliesFile))
	out.Replies = regexp.MustCompile(`"pid":[0-9]+`).ReplaceAllString(string(got), `"pid":0`)

	idle := filepath.Join(dir, "go-idle")
	if err := os.MkdirAll(idle, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := AppendReply(idle, in.Mode, []byte(`{"a":1}`)); err != nil {
		out.Idle = strings.ReplaceAll(err.Error(), idle, "<dir>")
	}

	for _, c := range in.Titles {
		d := t.TempDir()
		rec, err := Open(d, State{Looprail: "w"}, false)
		if err != nil {
			t.Fatal(err)
		}
		if c.Person != "" {
			if err := rec.PersonTitle(c.Person); err != nil {
				t.Fatal(err)
			}
		}
		for _, ev := range c.Events {
			step, text, _ := strings.Cut(ev, "|")
			rec.Operator(engine.OperatorEvent{Kind: engine.OperatorTitle, Step: step, Text: text})
		}
		if err := rec.Finish(0, EndPassed); err != nil {
			t.Fatal(err)
		}
		sb, err := os.ReadFile(filepath.Join(d, StateFile))
		if err != nil {
			t.Fatal(err)
		}
		var st map[string]json.RawMessage
		if err := json.Unmarshal(sb, &st); err != nil {
			t.Fatal(err)
		}
		kept := map[string]json.RawMessage{}
		for _, k := range []string{"operator", "title", "title_by"} {
			if v, ok := st[k]; ok {
				kept[k] = v
			}
		}
		m, err := json.Marshal(kept)
		if err != nil {
			t.Fatal(err)
		}
		out.Titles = append(out.Titles, m)
	}

	ob, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "go.json"), ob, 0o644); err != nil {
		t.Fatal(err)
	}
}
