package cli

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/run/rundir"
	"github.com/SkyG-Org/Looprail/looprail/internal/waitfor"
)

// startStatusStd runs runs status --std on args, with stdin the pipe it
// returns, and gives the exit code on the channel.
func startStatusStd(t *testing.T, args ...string) (*lockedBuffer, *lockedBuffer, *io.PipeWriter, chan int) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	out, errOut, code := &lockedBuffer{}, &lockedBuffer{}, make(chan int, 1)
	in, stdin := io.Pipe()
	go func() {
		code <- statusWith(ctx, append([]string{"--std"}, args...), in, out, errOut, webHooks{})
	}()
	t.Cleanup(func() {
		cancel()
		stdin.Close()
		select {
		case <-code:
		case <-time.After(time.Minute):
			t.Error("status --std did not stop")
		}
	})
	return out, errOut, stdin, code
}

func stdExit(t *testing.T, code chan int, out *lockedBuffer) int {
	t.Helper()
	select {
	case c := <-code:
		code <- c
		return c
	case <-time.After(time.Minute):
		t.Fatalf("status --std did not exit; output:\n%s", out.String())
		return 0
	}
}

// TestStatusStdAttachesAndDetaches prints a live run's events as they are,
// appends the lines of stdin to its replies, and detaches at the end of
// stdin with 130, leaving the run going.
func TestStatusStdAttachesAndDetaches(t *testing.T) {
	project := t.TempDir()
	dir := filepath.Join(rundir.RunsDir(project), "wf-std-attach")
	// The folder may be under a runs folder the environment shares.
	t.Cleanup(func() { os.RemoveAll(dir) })
	run := startEvents(t, dir, "wf", "build")
	out, errOut, stdin, code := startStatusStd(t, "--project", project, "wf-std-attach")
	waitfor.WaitFor(t, "the design", func() bool { return strings.Contains(out.String(), `"event":"design"`) })
	run.step("build", engine.Running)
	waitfor.WaitFor(t, "the step", func() bool { return strings.Contains(out.String(), `"status":"running"`) })
	events, err := os.ReadFile(filepath.Join(dir, rundir.EventsFile))
	if err != nil {
		t.Fatal(err)
	}
	if got := out.String(); got != string(events) {
		t.Errorf("stdout is not events.jsonl:\n%s\nwant:\n%s", got, events)
	}
	for _, line := range []string{`{"id":"r-1","control":"pause"}`, ``, `{"id":"r-2","control":"resume"}`, `not json`, `{"id":"r-3","control":"kill"}`} {
		if _, err := io.WriteString(stdin, line+"\n"); err != nil {
			t.Fatal(err)
		}
	}
	replies := filepath.Join(dir, rundir.RepliesFile)
	waitfor.WaitFor(t, "the replies", func() bool {
		b, _ := os.ReadFile(replies)
		return strings.Count(string(b), "\n") == 3
	})
	b, _ := os.ReadFile(replies)
	for i, want := range []string{`{"id":"r-1","control":"pause","from":`, `{"id":"r-2","control":"resume","from":`, `{"id":"r-3","control":"kill","from":`} {
		if l := strings.Split(string(b), "\n")[i]; !strings.HasPrefix(l, want) || !strings.Contains(l, `"mode":"std"`) {
			t.Errorf("reply %d = %s, want %s... from std", i, l, want)
		}
	}
	waitfor.WaitFor(t, "the refusal", func() bool { return strings.Contains(errOut.String(), "a reply is one JSON object") })
	stdin.Close()
	if got := stdExit(t, code, out); got != 130 {
		t.Fatalf("exit %d, want 130; stderr:\n%s", got, errOut.String())
	}
	if !rundir.Running(dir) {
		t.Error("detaching stopped the run")
	}
}

// TestStatusStdExitsWithTheRun follows a run to its end: 0 when it passed,
// 1 when it failed.
func TestStatusStdExitsWithTheRun(t *testing.T) {
	for _, c := range []struct {
		exit int
		end  string
		want int
	}{{0, rundir.EndPassed, 0}, {1, rundir.EndFailed, 1}} {
		t.Run(c.end, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "run")
			run := startEvents(t, dir, "wf")
			out, errOut, _, code := startStatusStd(t, dir)
			waitfor.WaitFor(t, "the design", func() bool { return strings.Contains(out.String(), `"event":"design"`) })
			run.done(c.exit, c.end)
			if got := stdExit(t, code, out); got != c.want {
				t.Fatalf("exit %d, want %d; stderr:\n%s", got, c.want, errOut.String())
			}
			if !strings.HasSuffix(out.String(), fmt.Sprintf(`"event":"done","exit":%d,"end":%q}`+"\n", c.exit, c.end)) {
				t.Errorf("the last line is not done:\n%s", out.String())
			}
		})
	}
}

// A run whose process died before its done event exits 1, and says so on
// stderr only.
func TestStatusStdExitsOnARunnerThatDied(t *testing.T) {
	project := t.TempDir()
	dir := filepath.Join(rundir.RunsDir(project), "wf-std-dead")
	writeDeadRun(t, dir)
	out, errOut, _, code := startStatusStd(t, "--project", project, "wf-std-dead")
	if got := stdExit(t, code, out); got != 1 {
		t.Fatalf("exit %d, want 1; stderr:\n%s", got, errOut.String())
	}
	if !strings.Contains(errOut.String(), "died") || strings.Contains(out.String(), "died") {
		t.Errorf("stdout:\n%s\nstderr:\n%s", out.String(), errOut.String())
	}
}
