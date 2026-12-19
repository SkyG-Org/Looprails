package term

import (
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
)

// TestIsTerminalTellsATerminal checks IsTerminal on /dev/null, both ends of
// a pipe and a pseudo-terminal.
func TestIsTerminalTellsATerminal(t *testing.T) {
	null, err := os.Open(os.DevNull)
	if err != nil {
		t.Fatal(err)
	}
	defer null.Close()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	defer w.Close()
	if IsTerminal(null) || IsTerminal(r) || IsTerminal(w) {
		t.Errorf("/dev/null %v, a pipe %v %v", IsTerminal(null), IsTerminal(r), IsTerminal(w))
	}
	master, tty := ptytest.Open(t)
	if !IsTerminal(master) || !IsTerminal(tty) {
		t.Errorf("a pseudo-terminal is not a terminal: %v %v", IsTerminal(master), IsTerminal(tty))
	}
}

func TestStepLabels(t *testing.T) {
	accepted := true
	for _, c := range []struct {
		s    *model.Step
		want string
	}{
		{&model.Step{Name: "code", Status: model.Passed}, "code"},
		{&model.Step{Name: "review", Status: model.Passed, Loops: 2, Accepted: &accepted}, "review  loop 2  accepted"},
		{&model.Step{Name: "fix", Status: model.Failed, Outcome: model.OutcomeLimited, Error: "usage limit"}, "fix  limited"},
		{&model.Step{Name: "file", Status: model.Running, Items: []*model.Item{{Status: model.Passed}, {Status: model.Running}}}, "file  1/2 items"},
	} {
		if got := stepLabel(c.s); got != c.want {
			t.Errorf("got  %q\nwant %q", got, c.want)
		}
	}
}

func TestTableShowsElapsedModelBriefInputOutput(t *testing.T) {
	start := time.Date(2026, 11, 9, 10, 0, 0, 0, time.UTC)
	end := start.Add(3*time.Minute + 7*time.Second)
	got := Table([]*model.Step{
		{Name: "code", Status: model.Passed, Started: &start, Finished: &end, Model: "claude-agent-acp opus", Brief: "/w/briefs/code.md", Input: "brief code.md", Output: "branch=x", Tokens: &events.Tokens{In: 120400, Out: 6100}},
		{Name: "build", Status: model.Running, Started: &start, Input: "make", Tokens: &events.Tokens{Context: 38200}},
		{Name: "ship", Status: model.Pending},
	}, start.Add(12*time.Second))
	for _, want := range []string{"ELAPSED", "TOKENS", "120.4k in / 6.1k out", "38.2k context", "3m07s", "claude-agent-acp opus", "file:///w/briefs/code.md", "brief code.md", "branch=x", "12s"} {
		if !strings.Contains(got, want) {
			t.Errorf("table lacks %q:\n%s", want, got)
		}
	}
}

// The table paints in the output package's codes only when it colours, and
// each code of term is the one the output package draws with.
func TestTheTablePaintsOnlyWhenItColours(t *testing.T) {
	now := time.Date(2026, 11, 9, 10, 0, 0, 0, time.UTC)
	steps := []*model.Step{{Name: "code", Status: model.Passed, Model: "opus"}, {Name: "lint", Status: model.Failed}}
	plain := TableWith(steps, now, TableOpts{})
	if strings.Contains(plain, "\x1b") {
		t.Errorf("the plain table holds an escape: %q", plain)
	}
	on := &ui.Out{Color: true}
	paint, k := Painter(on), InksOf(on)
	for code, want := range map[string]string{
		k.Bold: on.Bold("x"), k.Dim: on.Faint("x"), k.Bad: on.Paint(ui.Failure, "x"), k.Good: on.Paint(ui.Success, "x"),
		k.Warn: on.Paint(ui.Attention, "x"), k.Active: on.Paint(ui.Active, "x"), k.Operator: on.Paint(ui.Operator, "x"),
	} {
		if got := paint(code, "x"); got != want {
			t.Errorf("term paints %q, the output package %q", got, want)
		}
	}
	// The codes term cuts out of the output package's drawing on sixteen
	// colours, pinned: a change to how ui draws, which the comparison above
	// follows, fails here instead of breaking the table's colour unseen.
	for code, want := range map[string]string{
		k.Bold: "\x1b[1m", k.Dim: "\x1b[2m", k.Bad: "\x1b[31m", k.Good: "\x1b[32m", k.Warn: "\x1b[33m",
		k.Active: "\x1b[36m", k.Operator: "\x1b[35m", reset: "\x1b[0m",
	} {
		if code != want {
			t.Errorf("term derives the code %q, want %q", code, want)
		}
	}
	if got, want := paint(k.Warn+k.Bold, "x"), "\x1b[33m\x1b[1mx\x1b[0m"; got != want {
		t.Errorf("Warn + Bold paints %q, want %q", got, want)
	}
	painted := TableWith(steps, now, TableOpts{Out: on})
	for _, want := range []string{paint(k.Good, "ok passed"), paint(k.Bad+k.Bold, "!! failed"), paint(k.Operator, "opus"), on.Faint("-")} {
		if !strings.Contains(painted, want) {
			t.Errorf("the painted table lacks %q:\n%q", want, painted)
		}
	}
}

// In the palette the table holds no ANSI-16 colour and no faint text, and
// running is the active colour; with emoji each status is its emoji and
// each step its kind's, and the columns stay aligned by the cells a
// terminal gives them.
func TestTheTableDrawsInThePaletteWithEmoji(t *testing.T) {
	now := time.Date(2026, 11, 9, 10, 0, 0, 0, time.UTC)
	started := now.Add(-time.Minute)
	steps := []*model.Step{
		{Name: "code", Kind: "agent", Status: model.Passed, Model: "opus"},
		{Name: "lint", Kind: "shell", Status: model.Failed},
		{Name: "review", Kind: "agent-gate", Status: model.Running, Started: &started},
		{Name: "later", Kind: "mystery", Status: model.Pending},
	}
	for _, light := range []bool{false, true} {
		on := &ui.Out{Color: true, Emoji: true, Profile: ui.TrueColor, Light: light}
		painted := TableWith(steps, now, TableOpts{Out: on, Width: 100})
		if code := ui.SixteenColours(painted); code != "" {
			t.Errorf("light=%t: the table holds the ANSI-16 code %q:\n%q", light, code, painted)
		}
		if want := Painter(on)(InksOf(on).Active+InksOf(on).Bold, "⏳ running"); !strings.Contains(painted, want) {
			t.Errorf("light=%t: running is not drawn active: %q", light, painted)
		}
		lines := strings.Split(strings.TrimRight(stripCodes(painted), "\n"), "\n")
		for _, want := range []string{"✅ passed   🤖 code", "❌ failed   🐚 lint", "⏳ running  🚦 review", "⚪ pending     later"} {
			if !strings.Contains(strings.Join(lines, "\n"), want) {
				t.Errorf("the table lacks %q:\n%s", want, strings.Join(lines, "\n"))
			}
		}
	}
	on := &ui.Out{Color: true, Emoji: true, Profile: ui.TrueColor}
	grid, _ := Grid([][]Cell{{{Text: "STATUS"}, {Text: "STEP"}, {Text: "X"}}, {{Text: "✅ passed"}, {Text: "🤖 code"}, {Text: "X"}}, {{Text: "ok passed"}, {Text: "code"}, {Text: "X"}}}, on)
	for _, l := range grid {
		if got, want := ui.Width(l[:strings.Index(l, "X")]), ui.Width(grid[0][:strings.Index(grid[0], "X")]); got != want {
			t.Errorf("a cell starts at column %d, its head at %d:\n%s", got, want, strings.Join(grid, "\n"))
		}
	}
}

func stripCodes(s string) string {
	return regexp.MustCompile("\x1b\\[[0-9;]*m|\x1b\\]8;;[^\x1b]*\x1b\\\\").ReplaceAllString(s, "")
}

func TestCutDropsTabsAndControlCharacters(t *testing.T) {
	got := Cut("ok  \texample/x\t(cached)\r")
	if want := "ok   example/x (cached)"; got != want {
		t.Errorf("cut = %q, want %q", got, want)
	}
}

// Text an agent wrote, an operator's headline or detail, draws no control
// character and no escape: on one line in the status line, and keeping its
// lines in CleanLines.
func TestOperatorTextDrawsNoEscape(t *testing.T) {
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)
	s := events.Operator{Kind: "status", Headline: "Review\x1b[2K\ris\x07 next.\x1b]0;owned\x07"}
	if got, want := StatusLine(s, false, now, 0, Painter(nil), ""), "operator: Review[2Kis next.]0;owned · unknown"; got != want {
		t.Errorf("the status line is %q, want %q", got, want)
	}
	on := &ui.Out{Color: true}
	if got, want := StatusLine(s, false, now, 0, Painter(on), InksOf(on).Operator), InksOf(on).Operator+"operator: Review[2Kis next.]0;owned · unknown"+reset; got != want {
		t.Errorf("the painted status line is %q, want %q", got, want)
	}
	if got, want := CleanLines("one\x1b[31m\ttwo\nthree\u009b2J\r"), "one[31m two\nthree2J"; got != want {
		t.Errorf("CleanLines = %q, want %q", got, want)
	}
}

func TestAResponseThatFoundNoAnswerSaysWhatItLookedAt(t *testing.T) {
	lines := ResponseLines(&events.OperatorResponse{Verdict: events.VerdictGiveUp, WhatHappened: "exit 1",
		LookedAt: []string{"the log", "the brief"}, RuledOut: []string{"the network"}, WouldHelp: []string{"the CI logs"}})
	want := []string{"The operator found no answer.", "  What happened: exit 1", "  What it looked at: the log; the brief",
		"  What it ruled out: the network", "  What would help: the CI logs"}
	if !slices.Equal(lines, want) {
		t.Errorf("lines:\n%s", strings.Join(lines, "\n"))
	}
	if ResponseLines(nil) != nil {
		t.Error("no response has lines")
	}
	if got := ResponseLines(&events.OperatorResponse{Verdict: events.VerdictStopped, WhatHappened: "A person stopped the operator before it answered."}); !slices.Equal(got, []string{"The operator was stopped before it answered."}) {
		t.Errorf("a stopped investigation shows as %q", got)
	}
}

// A fix step shows whole: its script as one, the verify commands it runs
// after it, how to revert it and what the operator checked.
func TestAFixStepShowsItsScriptVerifyRevertAndChecks(t *testing.T) {
	lines := ResponseLines(&events.OperatorResponse{Verdict: events.VerdictAnswer, WhatHappened: "The cache is stale.",
		Fix: &events.FixProposal{Number: 2, Kind: "shell", Description: "Clear the cache.", Commands: []string{"set -e\nrm -rf .cache"}, Script: true,
			Verify: []string{"test -d .cache"}, Reverts: "Nothing: it is rebuilt.", Checked: []string{".cache is untracked", "no step reads it"}}})
	got := strings.Join(lines, "\n")
	want := "  Fix step fix-2 (shell): Clear the cache.\n    one script, run as one command:\n    set -e\n    rm -rf .cache\n" +
		"    then verifies, in the same step:\n    $ test -d .cache\n  To revert it: Nothing: it is rebuilt.\n  What it checked: .cache is untracked; no step reads it"
	if !strings.Contains(got, want) {
		t.Errorf("lines:\n%s\nwant:\n%s", got, want)
	}
}

func TestAStatusLineIsTheOperatorsCutToTheWidth(t *testing.T) {
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)
	s := events.Operator{Kind: "status", Headline: "Review is next.", Confidence: "high",
		ETA: &events.ETA{From: now.Add(12 * time.Minute), To: now.Add(20 * time.Minute)}}
	plain := Painter(nil)
	if got, want := StatusLine(s, false, now, 0, plain, ""), "operator: Review is next. · about 12 to 20 min more (high confidence)"; got != want {
		t.Errorf("the line is %q, want %q", got, want)
	}
	if got := StatusLine(s, false, now, 30, plain, ""); got != "operator: Review is next. ·..." {
		t.Errorf("cut to 30 the line is %q", got)
	}
	for source, by := range map[string]string{events.ETAOperator: "operator's own", events.ETAComputed: "computed"} {
		s.ETA.Source = source
		if got, want := Estimate(s, false, now), "about 12 to 20 min more (high confidence, "+by+")"; got != want {
			t.Errorf("the %s estimate is %q, want %q", source, got, want)
		}
	}
	s.ETA = &events.ETA{From: now.Add(-20 * time.Minute), To: now, Source: events.ETAOperator}
	if got := StatusLine(s, false, now, 0, plain, ""); got != "operator: Review is next. · unknown" {
		t.Errorf("with an estimate whose latest end passed the line is %q", got)
	}
	s.ETA = nil
	if got := StatusLine(s, false, now, 0, plain, ""); got != "operator: Review is next. · unknown" {
		t.Errorf("with no estimate the line is %q", got)
	}
	lines := RenderTable(nil, now, TableOpts{Status: &s})
	if got := lines[len(lines)-1]; got != "  operator: Review is next. · unknown" {
		t.Errorf("the table's last line is %q, want the update", got)
	}
	if lines := RenderTable(nil, now, TableOpts{}); strings.Contains(strings.Join(lines, "\n"), "operator:") {
		t.Errorf("with no update the table shows one:\n%s", strings.Join(lines, "\n"))
	}
}

// Cut counts characters, so a long line of multi-byte ones ends in one
// whole character and one ellipsis.
func TestCutCutsCharactersWithOneEllipsis(t *testing.T) {
	if got, want := Cut(strings.Repeat("é", 2*lineWidth)), strings.Repeat("é", lineWidth)+"…"; got != want {
		t.Errorf("Cut = %q, want %q", got, want)
	}
}
