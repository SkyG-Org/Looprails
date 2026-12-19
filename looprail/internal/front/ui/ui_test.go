package ui

import (
	"bytes"
	"flag"
	"fmt"
	"go/parser"
	"go/token"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/ptytest"
)

var update = flag.Bool("update", false, "rewrite testdata/*.golden")

func env(vars ...string) func(string) string {
	return func(key string) string {
		for _, kv := range vars {
			if k, v, _ := strings.Cut(kv, "="); k == key {
				return v
			}
		}
		return ""
	}
}

func TestDecide(t *testing.T) {
	cases := []struct {
		name     string
		terminal bool
		env      []string
		want     Decision
	}{
		{"not a terminal", false, nil, Decision{}},
		{"plain terminal", true, []string{"TERM=xterm-256color"}, Decision{Color: true, Live: true, Profile: ANSI256}},
		{"true colour", true, []string{"TERM=xterm-256color", "COLORTERM=truecolor"}, Decision{Color: true, Live: true, Profile: TrueColor}},
		{"FORCE_COLOR=3", false, []string{"FORCE_COLOR=3"}, Decision{Color: true, Profile: TrueColor}},
		{"light COLORFGBG", true, []string{"COLORTERM=truecolor", "COLORFGBG=0;15"}, Decision{Color: true, Live: true, Profile: TrueColor, Light: true}},
		{"dark COLORFGBG", true, []string{"COLORTERM=truecolor", "COLORFGBG=15;0"}, Decision{Color: true, Live: true, Profile: TrueColor}},
		{"emoji under a UTF-8 locale", true, []string{"LANG=en_GB.UTF-8"}, Decision{Color: true, Live: true, Emoji: true}},
		{"LC_ALL over LANG", true, []string{"LC_ALL=C", "LANG=en_GB.UTF-8"}, Decision{Color: true, Live: true}},
		{"no emoji under NO_COLOR", true, []string{"LANG=en_GB.UTF-8", "NO_COLOR=1"}, Decision{Live: true}},
		{"LOOPRAIL_EMOJI=1 under NO_COLOR", true, []string{"NO_COLOR=1", "LOOPRAIL_EMOJI=1"}, Decision{Live: true, Emoji: true}},
		{"LOOPRAIL_EMOJI=0", true, []string{"LANG=en_GB.UTF-8", "LOOPRAIL_EMOJI=0"}, Decision{Color: true, Live: true}},
		{"no emoji off a terminal", false, []string{"LANG=en_GB.UTF-8", "FORCE_COLOR=1", "LOOPRAIL_EMOJI=1"}, Decision{Color: true}},
		{"no emoji on TERM=linux", true, []string{"LANG=en_GB.UTF-8", "TERM=linux"}, Decision{Color: true, Live: true}},
		{"no emoji on TERM=dumb", true, []string{"LANG=en_GB.UTF-8", "TERM=dumb", "FORCE_COLOR=1"}, Decision{Color: true}},
		{"NO_COLOR", true, []string{"NO_COLOR=1"}, Decision{Live: true}},
		{"empty NO_COLOR", true, []string{"NO_COLOR="}, Decision{Color: true, Live: true}},
		{"NO_COLOR over FORCE_COLOR", true, []string{"NO_COLOR=1", "FORCE_COLOR=1"}, Decision{Live: true}},
		{"NO_COLOR off a terminal", false, []string{"NO_COLOR=1"}, Decision{}},
		{"CLICOLOR=0", true, []string{"CLICOLOR=0"}, Decision{Live: true}},
		{"CLICOLOR=1", true, []string{"CLICOLOR=1"}, Decision{Color: true, Live: true}},
		{"FORCE_COLOR off a terminal", false, []string{"FORCE_COLOR=1"}, Decision{Color: true}},
		{"FORCE_COLOR over CLICOLOR=0", true, []string{"FORCE_COLOR=1", "CLICOLOR=0"}, Decision{Color: true, Live: true}},
		{"FORCE_COLOR=0", true, []string{"FORCE_COLOR=0"}, Decision{Live: true}},
		{"TERM=dumb", true, []string{"TERM=dumb"}, Decision{}},
		{"FORCE_COLOR with TERM=dumb", true, []string{"TERM=dumb", "FORCE_COLOR=1"}, Decision{Color: true}},
		{"TERM=xterm", true, []string{"TERM=xterm"}, Decision{Color: true, Live: true}},
	}
	for _, name := range []string{"alacritty", "contour", "foot", "rio", "wezterm", "xterm-ghostty", "xterm-kitty"} {
		cases = append(cases, struct {
			name     string
			terminal bool
			env      []string
			want     Decision
		}{"TERM=" + name, true, []string{"TERM=" + name}, Decision{Color: true, Live: true, Profile: TrueColor}})
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := Decide(c.terminal, env(c.env...)); got != c.want {
				t.Errorf("Decide = %+v, want %+v", got, c.want)
			}
		})
	}
}

func TestNewOffATerminal(t *testing.T) {
	var buf bytes.Buffer
	o := New(&buf, env("COLUMNS=100"))
	if o.Terminal || o.Color || o.Live || o.Width != 100 || o.Rows != 0 {
		t.Errorf("New on a buffer = %+v", *o)
	}
	if o := New(&buf, env()); o.Width != 80 {
		t.Errorf("width with no COLUMNS = %d, want 80", o.Width)
	}
}

// A command draws the terminal's own sixteen colours when COLORFGBG does
// not name the background, however the profile was found, and the palette
// in the profile found on the background COLORFGBG names.
func TestNewDrawsSixteenColoursOnAnUnknownBackground(t *testing.T) {
	for _, c := range []struct {
		name    string
		env     []string
		profile Profile
		light   bool
	}{
		{"COLORTERM", []string{"COLORTERM=truecolor"}, ANSI, false},
		{"TERM 256", []string{"TERM=xterm-256color"}, ANSI, false},
		{"TERM true colour", []string{"TERM=xterm-kitty"}, ANSI, false},
		{"TERM_PROGRAM", []string{"TERM_PROGRAM=iTerm.app"}, ANSI, false},
		{"FORCE_COLOR=2", []string{"FORCE_COLOR=2"}, ANSI, false},
		{"FORCE_COLOR=3", []string{"FORCE_COLOR=3"}, ANSI, false},
		{"light COLORFGBG", []string{"COLORTERM=truecolor", "COLORFGBG=0;15"}, TrueColor, true},
		{"dark COLORFGBG", []string{"COLORTERM=truecolor", "COLORFGBG=15;0"}, TrueColor, false},
		{"light COLORFGBG, 256 colours", []string{"TERM=xterm-256color", "COLORFGBG=0;15"}, ANSI256, true},
		{"dark COLORFGBG, 256 colours", []string{"TERM=xterm-256color", "COLORFGBG=15;0"}, ANSI256, false},
	} {
		for _, terminal := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s terminal=%t", c.name, terminal), func(t *testing.T) {
				var w io.Writer = &bytes.Buffer{}
				// env takes the first value of a name, so c.env's go first.
				vars := slices.Concat(c.env, []string{"FORCE_COLOR=1"})
				if terminal {
					_, w = ptytest.Open(t)
					vars = slices.Concat(c.env, []string{"TERM=xterm"})
				}
				o := New(w, env(vars...))
				if !o.Color || o.Terminal != terminal || o.Profile != c.profile || o.Light != c.light {
					t.Errorf("New = color %t terminal %t profile %d light %t, want color true terminal %t profile %d light %t",
						o.Color, o.Terminal, o.Profile, o.Light, terminal, c.profile, c.light)
				}
			})
		}
	}
}

func TestMessagesOffATerminal(t *testing.T) {
	path := "/nix/store/0123456789abcdfghijklmnpqrsvwxyz-looprail-2026.12.6/share/looprail/checks.toml"
	for _, color := range []bool{false, true} {
		var buf bytes.Buffer
		o := &Out{W: &buf, Color: color, Width: 60}
		o.Error("open " + path + ": no such file or directory")
		o.Warning("the global install is older than this looprail, and its 3 files differ")
		o.Usage("looprail run [flags] [looprail] [inputs-json]")
		o.Error("two lines\nof a message")
		want := "looprail: open " + path + ": no such file or directory\n" +
			"looprail: warning: the global install is older than this looprail, and its 3 files differ\n" +
			"looprail: usage: looprail run [flags] [looprail] [inputs-json]\n" +
			"looprail: two lines\n" +
			"          of a message\n"
		if got := strip(buf.String()); got != want {
			t.Errorf("color=%v: messages off a terminal =\n%s\nwant\n%s", color, got, want)
		}
	}
}

func TestRegionPlainLive(t *testing.T) {
	var buf bytes.Buffer
	o := &Out{W: &buf, Live: true, Width: 80}
	r := o.Region()
	r.Draw([]string{"checking"})
	r.Done([]string{"ok  claude"})
	got := buf.String()
	if !strings.Contains(got, "\x1b[?25l") || !strings.Contains(got, "\x1b[1F") || !strings.HasSuffix(got, "ok  claude\n\x1b[?25h") {
		t.Errorf("a plain live region = %q, want it to hide, climb and show", got)
	}
	if strings.Contains(got, reset) || strings.Contains(got, (&Out{Color: true}).sgr(Failure)) {
		t.Errorf("a plain live region holds a colour escape: %q", got)
	}
}

func TestRegionFitsTheScreen(t *testing.T) {
	var lines []string
	for i := range 10 {
		lines = append(lines, "line "+strconv.Itoa(i))
	}
	for _, color := range []bool{false, true} {
		var buf bytes.Buffer
		o := &Out{W: &buf, Color: color, Live: true, Width: 80, Rows: 6}
		r := o.Region()
		r.Draw(lines)
		r.Draw(lines)
		o.Region().Screen(lines)
		got := buf.String()
		if strings.Count(got, "\n") != 15 {
			t.Errorf("color=%v: wrote %d rows, want 5 a frame: %q", color, strings.Count(got, "\n"), got)
		}
		if !strings.Contains(got, "\x1b[5F") || strings.Contains(got, "line 4") {
			t.Errorf("color=%v: the frame is not cut to 5 rows: %q", color, got)
		}
		if !strings.Contains(strip(got), "line 3\n") || !strings.Contains(strip(got), " 6 more lines\n") {
			t.Errorf("color=%v: no note of the cut lines: %q", color, got)
		}
	}
}

// ScreenKeep gives keep the screen first: tail goes, then head's last
// lines, and keep's lines are never cut to the width.
func TestScreenKeepKeepsItsLinesWhole(t *testing.T) {
	head := []string{"head 0", "head 1", "head 2", "head 3", "head 4"}
	long := "keep " + strings.Repeat("x", 30)
	draw := func(rows int, head, keep, tail []string) string {
		var buf bytes.Buffer
		o := &Out{W: &buf, Live: true, Width: 20, Rows: rows}
		o.Region().ScreenKeep(head, keep, tail)
		return strings.NewReplacer("\x1b[?25l", "", "\x1b[H", "", "\x1b[J", "", "\x1b[2K", "").Replace(buf.String())
	}
	cases := []struct {
		name             string
		rows             int
		head, keep, tail []string
		want             string
	}{
		{"all fit", 12, head, []string{long}, []string{"tail"}, strings.Join(head, "\n") + "\n" + long + "\ntail\n"},
		{"tail goes first", 8, head, []string{long}, []string{"tail"}, strings.Join(head, "\n") + "\n" + long + "\n"},
		{"head keeps its first lines", 6, head, []string{long}, []string{"tail"}, "head 0\nhead 1\n... 3 more lines\n" + long + "\n"},
		{"keep alone is too tall", 3, head, []string{"keep 0", long, "keep 2"}, []string{"tail"}, "keep 0\n... 2 more lines\n"},
		{"keep's first line before its note", 3, head, []string{long, "keep 1"}, nil, long + "\n"},
		{"keep's first line keeps its start", 2, head, []string{long}, nil, "keep xxxxxxxxxxxx...\n"},
		{"keep's newlines are rows", 4, head, []string{"keep 0\nkeep 1\nkeep 2"}, nil, "keep 0\nkeep 1\nkeep 2\n"},
		{"wide runes take two columns", 4, head, []string{strings.Repeat("界", 12)}, nil, "head 0\n" + strings.Repeat("界", 12) + "\n"},
		{"head and tail cut to columns", 4, []string{strings.Repeat("界", 12)}, []string{"keep"}, []string{strings.Repeat("界", 12)}, strings.Repeat("界", 8) + "...\nkeep\n" + strings.Repeat("界", 8) + "...\n"},
		{"rows unknown", 0, []string{"head " + strings.Repeat("y", 30)}, []string{long}, nil, "head yyyyyyyyyyyy...\n" + long + "\n"},
	}
	for _, c := range cases {
		if got := draw(c.rows, c.head, c.keep, c.tail); got != c.want {
			t.Errorf("%s: drew %q, want %q", c.name, got, c.want)
		}
	}
}

// scene draws helpers, and lists the words, flags and commands that must
// stay whole on one line.
type scene struct {
	draw  func(o *Out)
	whole []string
}

var scenes = map[string]scene{
	"title": {draw: func(o *Out) {
		o.Title("doctor", "/home/you/src/looprail-example, with 3 harnesses and 2 MCP servers")
		o.Title("runs status", "")
	}},
	"text": {draw: func(o *Out) {
		o.Heading("Following a run")
		o.Text(2, "--web, --tui, --std and --detach pick how to follow the run, at most one. Run `looprail help run` for every flag, and `looprail runs status --watch <run>` to follow a run that is already going.\n\nWith --unattended, an input it was not given exits 2.")
	}, whole: []string{"--web,", "--detach", "--unattended,", "looprail help run", "looprail runs status --watch <run>"}},
	"keyvalues": {draw: func(o *Out) {
		o.Heading("Settings")
		o.KeyValues(
			KV{"run.dir", "/home/you/.local/state/looprail/runs"},
			KV{"update.check", "on, from the default; set it with looprail config set update.check off"},
			KV{"notify", ""},
			KV{"telemetry.endpoint", "https://telemetry.example.invalid/v1/events"},
		)
	}, whole: []string{"/home/you/.local/state/looprail/runs", "https://telemetry.example.invalid/v1/events"}},
	"terms": {draw: func(o *Out) {
		o.Heading("Flags")
		o.Terms(
			KV{o.Command("--stop-with-parent") + o.Faint("[=duration]"), "with --std, stop the run when the process that started it ends, and wait this long for it to stop " + o.Faint("(default 30s)")},
			KV{o.Command("--dir") + " " + o.Faint("folder"), "the run folder"},
			KV{o.Command("--yes"), ""},
		)
		o.Terms(KV{o.Command("--a-flag-name-far-too-long-to-leave-room-beside-it"), "so its text goes under it"})
	}, whole: []string{"--stop-with-parent[=duration]", "--dir folder"}},
	"table": {draw: func(o *Out) {
		o.Table(Table{
			Columns: []Column{{Name: "run"}, {Name: "state"}, {Name: "took", Right: true}, {Name: "started", Drop: 2}, {Name: "looprail", Drop: 1}, {Name: "dir", Drop: 3}},
			Rows: [][]string{
				{"20261206-101500-a1b2", o.Paint(Success, "passed"), "4m12s", "2026-12-06 10:15", "checks", "/home/you/src/looprail-example"},
				{"20261206-093000-c3d4", o.Paint(Failure, "failed: step test"), "58s", "2026-12-06 09:30", "code", "/home/you/src/other"},
				{"20261205-170000-e5f6", "running", "1h02m", "2026-12-05 17:00", "single_ticket_wave", "/home/you"},
			},
		})
	}},
	"checks": {draw: func(o *Out) {
		o.Heading("Harnesses")
		o.Checks(
			Check{OK, "go toolchain", "go1.27.0 at /nix/store/abc-go-1.27.0/bin/go"},
			Check{Failed, "claude", "not on PATH: install it, then run `looprail doctor --harness claude` to check it again"},
			Check{Skipped, "codex", "not asked for"},
			Check{Outdated, "global", "/home/you: 3 files differ; run `looprail install --global` to update them"},
		)
	}, whole: []string{"looprail doctor --harness claude", "looprail install --global"}},
	"hints": {draw: func(o *Out) {
		o.Hints(
			Hint{"looprail install --global", "update the 3 files that differ from this release"},
			Hint{"looprail doctor --verbose", "see every probe's output, with the --harness flags it ran"},
		)
	}, whole: []string{"looprail install --global", "looprail doctor --verbose", "--harness"}},
	"messages": {draw: func(o *Out) {
		o.Error("open checks.toml: no such file or directory")
		o.Warning("the global install is older than this looprail")
		o.Usage("looprail run [flags] [looprail] [inputs-json]")
	}, whole: []string{"looprail run [flags] [looprail] [inputs-json]"}},
	"symbols": {draw: func(o *Out) {
		var names []string
		for _, s := range []Symbol{Pass, Fail, Skip, Newer, Arrow, Dot, Idea, Notice, Running, Needs, NotStarted, OnHold} {
			names = append(names, o.Sym(s))
		}
		o.Line(strings.Join(names, " "))
		o.Line(o.Bold("bold") + " " + o.Faint("faint") + " " + o.Command("command") + " " + o.Paint(Active, "active") + " " + o.Paint(Attention, "warning:"))
		o.Line(o.Paint(Text, "text") + " " + o.Paint(Success, "passed") + " " + o.Paint(Failure, "failed") + " " + o.Paint(Operator, "operator") + " " + o.Paint(Border, "border"))
		o.Line(o.Kind("agent") + "agent " + o.Kind("script") + "script " + o.Kind("unknown") + "unknown")
	}},
	"region": {draw: func(o *Out) {
		r := o.Region()
		r.Draw([]string{o.Bold("looprail 2026.12.6") + o.Faint(" · checking 2 harnesses"), "", "  " + o.Command("⠋") + " claude  " + o.Faint("starting…")})
		r.Draw([]string{o.Bold("looprail 2026.12.6") + o.Faint(" · checking 2 harnesses"), ""})
		final := []string{o.Bold("looprail 2026.12.6"), ""}
		final = append(final, o.CheckLines(Check{OK, "claude", "answered in 1.2s"}, 6)...)
		final = append(final, o.CheckLines(Check{Failed, "codex", "not on PATH"}, 6)...)
		r.Done(final)
		w := o.Region()
		w.Screen([]string{"a frame of status --watch"})
		w.Close()
		w.Close()
	}},
}

// looks are the ways the golden files draw each scene: plain and in
// sixteen colours at three widths, and at 80 columns in the palette on a
// dark and a light background, in its 256 colours, with emoji, and with
// emoji under NO_COLOR.
var looks = func() []look {
	var ls []look
	for _, color := range []bool{false, true} {
		for _, width := range []int{60, 80, 120} {
			mode := "plain"
			if color {
				mode = "color"
			}
			ls = append(ls, look{name: fmt.Sprintf("%s %d", mode, width), out: Out{Color: color, Live: color, Width: width}})
		}
	}
	return append(ls,
		look{name: "truecolor dark 80", out: Out{Color: true, Live: true, Width: 80, Profile: TrueColor}},
		look{name: "truecolor light 80", out: Out{Color: true, Live: true, Width: 80, Profile: TrueColor, Light: true}},
		look{name: "256 dark 80", out: Out{Color: true, Live: true, Width: 80, Profile: ANSI256}},
		look{name: "256 light 80", out: Out{Color: true, Live: true, Width: 80, Profile: ANSI256, Light: true}},
		look{name: "emoji 60", out: Out{Color: true, Live: true, Width: 60, Profile: TrueColor, Emoji: true}},
		look{name: "plain emoji 60", out: Out{Live: true, Width: 60, Emoji: true}},
	)
}()

type look struct {
	name string
	out  Out
}

func TestHelpersGolden(t *testing.T) {
	for name, s := range scenes {
		t.Run(name, func(t *testing.T) {
			var golden strings.Builder
			for _, l := range looks {
				var buf bytes.Buffer
				o := l.out
				o.W, o.Terminal = &buf, true
				s.draw(&o)
				got := buf.String()
				checkDrawn(t, got, o, l.name, s.whole)
				fmt.Fprintf(&golden, "== %s ==\n%s", l.name, strings.ReplaceAll(got, "\x1b", `\e`))
			}
			path := filepath.Join("testdata", name+".golden")
			if *update {
				if err := os.MkdirAll("testdata", 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(golden.String()), 0o644); err != nil {
					t.Fatal(err)
				}
				return
			}
			want, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("%v; run the test with -update to write it", err)
			}
			if golden.String() != string(want) {
				t.Errorf("%s differs; run the test with -update and read the diff:\n%s", path, golden.String())
			}
		})
	}
}

func checkDrawn(t *testing.T, got string, o Out, label string, whole []string) {
	t.Helper()
	width := o.Width
	if !o.Color && !o.Emoji {
		for i := 0; i < len(got); i++ {
			if got[i] == 0x1b || got[i] >= 0x80 {
				t.Errorf("%s holds byte %#x at %d:\n%s", label, got[i], i, got)
				break
			}
		}
	}
	if !o.Color && sgrCode.MatchString(got) {
		t.Errorf("%s holds a colour:\n%q", label, got)
	}
	if o.Profile != ANSI {
		if code := SixteenColours(got); code != "" {
			t.Errorf("%s holds the ANSI-16 code %s:\n%q", label, code, got)
		}
	}
	lines := strings.Split(strip(got), "\n")
	for _, l := range lines {
		if n := Width(l); n > width {
			t.Errorf("%s: line of %d columns: %q", label, n, l)
		}
	}
	for _, w := range whole {
		found := false
		for _, l := range lines {
			found = found || strings.Contains(l, w)
		}
		if !found {
			t.Errorf("%s: %q is broken across lines:\n%s", label, w, strip(got))
		}
	}
}

func TestWrapKeepsWords(t *testing.T) {
	got := Wrap("use --dry-run-and-more with --x", 10)
	want := []string{"use", "--dry-run-and-more", "with --x"}
	if strconv.Quote(strings.Join(got, "|")) != strconv.Quote(strings.Join(want, "|")) {
		t.Errorf("Wrap = %q, want %q", got, want)
	}
}

func TestCutKeepsStyle(t *testing.T) {
	o := &Out{Color: true}
	if got := o.Cut(o.Bold("abcdef"), 4); got != bold+"abc"+reset+"…" {
		t.Errorf("Cut = %q", got)
	}
	o.Color = false
	if got := o.Cut("abcdef", 5); got != "ab..." {
		t.Errorf("plain Cut = %q", got)
	}
}

// Width and Cut count the columns a terminal gives text: two for a wide
// rune, and none for a combining mark, which Cut keeps with its letter.
func TestCutCountsColumns(t *testing.T) {
	if got := Width("界a" + "é"); got != 4 {
		t.Errorf("Width = %d, want 4", got)
	}
	o := &Out{}
	for _, c := range []struct {
		s     string
		width int
		want  string
	}{
		{strings.Repeat("界", 4), 8, strings.Repeat("界", 4)},
		{strings.Repeat("界", 4), 7, "界界..."},
		{strings.Repeat("界", 4), 6, "界..."},
		{"ééééé", 4, "é..."},
	} {
		if got := o.Cut(c.s, c.width); got != c.want || Width(got) > c.width {
			t.Errorf("Cut(%q, %d) = %q, want %q", c.s, c.width, got, c.want)
		}
	}
}

func TestImportsNoCaller(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	const mod = "github.com/SkyG-Org/Looprail/looprail/internal/"
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), f, nil, parser.ImportsOnly)
		if err != nil {
			t.Fatal(err)
		}
		for _, imp := range parsed.Imports {
			path, _ := strconv.Unquote(imp.Path.Value)
			rest, ok := strings.CutPrefix(path, mod)
			if !ok {
				continue
			}
			for _, banned := range []string{"cli", "run", "front/tui"} {
				if rest == banned || strings.HasPrefix(rest, banned+"/") {
					t.Errorf("%s imports %s", f, path)
				}
			}
		}
	}
}

// tui.emoji, as EmojiSetting reads it, turns emoji on or off, and
// LOOPRAIL_EMOJI outranks it.
func TestEmojiSetting(t *testing.T) {
	kept := EmojiSetting
	t.Cleanup(func() { EmojiSetting = kept })
	for _, c := range []struct {
		setting string
		env     []string
		want    bool
	}{
		{"off", []string{"LANG=en_GB.UTF-8"}, false},
		{"on", []string{"LANG=C", "NO_COLOR=1"}, true},
		{"on", []string{"LANG=C", "LOOPRAIL_EMOJI=0"}, false},
		{"off", []string{"LOOPRAIL_EMOJI=1"}, true},
		{"auto", []string{"LANG=en_GB.UTF-8"}, true},
	} {
		EmojiSetting = func(func(string) string) string { return c.setting }
		if got := Decide(true, env(c.env...)).Emoji; got != c.want {
			t.Errorf("tui.emoji = %s under %v: emoji %v, want %v", c.setting, c.env, got, c.want)
		}
		if Decide(false, env(c.env...)).Emoji {
			t.Errorf("tui.emoji = %s under %v: emoji off a terminal", c.setting, c.env)
		}
	}
}
