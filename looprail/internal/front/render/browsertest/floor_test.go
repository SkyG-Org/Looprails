package browsertest

import (
	"encoding/json"
	"html"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/linemap"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/catalog"
)

// FloorEnv names the JSON file TestBrowserFloor writes its measures to.
// Unset, the test skips, so no check pays for it.
const FloorEnv = "LOOPRAIL_BROWSER_FLOOR"

// floorProbe runs once the page has loaded: it reads what a page before it
// in the same tab or context left, then uses focus, a native modal dialog,
// scrolling, the colour scheme and history, and writes what it found on
// the body.
const floorProbe = `<script>
addEventListener("load", () => setTimeout(async () => {
  const r = {};
  try {
    const active = document.activeElement;
    r.focus_before = active && active !== document.body ? (active.id || active.tagName) : "";
    r.local_before = localStorage.getItem("floor-probe");
    r.session_before = sessionStorage.getItem("floor-probe");
    r.history_before = history.length;
    r.width = innerWidth;
    r.dark = matchMedia("(prefers-color-scheme: dark)").matches;
    r.nodes = document.getElementsByTagName("*").length;
    localStorage.setItem("floor-probe", location.pathname);
    sessionStorage.setItem("floor-probe", location.pathname);
    const target = document.querySelector("button, a[href], [tabindex]");
    if (target) { target.focus(); r.focused = document.activeElement === target; }
    const d = document.createElement("dialog");
    d.textContent = "probe";
    document.body.append(d);
    d.showModal();
    r.modal = d.matches(":modal");
    d.close();
    d.remove();
    const tall = document.createElement("div");
    tall.style.height = "5000px";
    document.body.append(tall);
    scrollTo(0, 600);
    r.scrolled = scrollY;
    tall.remove();
    history.pushState({probe: 1}, "", "#probe");
    await new Promise((done) => { addEventListener("popstate", done, {once: true}); history.back(); });
    r.history_after = history.length;
  } catch (e) {
    r.error = String(e);
  }
  document.body.dataset.probe = JSON.stringify(r);
  document.body.dataset.test = "passed";
}, 20));
</script>
`

var probeAttr = regexp.MustCompile(`data-probe="([^"]*)"`)

type floorPage struct {
	name, url, size string
	dark            bool
}

// floorPages are the line map pages of a small and a large looprail of the
// repo, as looprail render draws them, each at a phone's width in the light
// and a desktop's in the dark.
func floorPages(t *testing.T) []floorPage {
	t.Helper()
	root, err := filepath.Abs("../../../../..")
	if err != nil {
		t.Fatal(err)
	}
	var pages []floorPage
	for _, path := range []string{"docs/examples/tidy/tidy.toml", ".agents/looprails/file-issue.toml"} {
		full := filepath.Join(root, path)
		t.Chdir(filepath.Dir(full))
		f, v := catalog.Load(filepath.Base(full), ".")
		if !v.Valid {
			t.Fatalf("%s does not load", path)
		}
		page, err := linemap.HTML(f)
		if err != nil {
			t.Fatal(err)
		}
		src := strings.Replace(string(page), "<head>\n", "<head>\n"+floorProbe, 1)
		file := filepath.Join(t.TempDir(), strings.TrimSuffix(filepath.Base(path), ".toml")+".html")
		if err := os.WriteFile(file, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
		name := filepath.Base(file)
		pages = append(pages,
			floorPage{name + "@390", "file://" + file, "390,844", false},
			floorPage{name + "@1440-dark", "file://" + file, "1440,1000", true})
	}
	return pages
}

// floorRun is what one strategy did in one round.
type floorRun struct {
	Strategy    string             `json:"strategy"`
	Order       string             `json:"order"`
	Round       int                `json:"round"`
	WallMS      float64            `json:"wall_ms"`
	PhasesMS    map[string]float64 `json:"phases_ms"`
	Launches    int                `json:"launches"`
	Contexts    int                `json:"contexts"`
	Tabs        int                `json:"tabs"`
	Navigations int                `json:"navigations"`
	Calls       int64              `json:"calls"`
	ChromiumCPU float64            `json:"chromium_cpu_ms"`
	GoCPU       float64            `json:"go_cpu_ms"`
	Probes      []map[string]any   `json:"probes"`
}

// TestBrowserFloor measures what a page costs in the pinned Chromium under
// four ways of isolating it: a browser process per page, a browser context
// per page in one process, a tab per page in one context, and one tab
// reused. Each round loads every page of floorPages, in order and then
// reversed, so what one page leaves the next shows in its probe. It writes
// the rounds to the file FloorEnv names.
func TestBrowserFloor(t *testing.T) {
	out := os.Getenv(FloorEnv)
	if out == "" {
		t.Skip(FloorEnv + " names no file for the browser floor")
	}
	Chromium(t)
	rounds := 5
	if n, err := strconv.Atoi(os.Getenv("LOOPRAIL_BROWSER_FLOOR_ROUNDS")); err == nil && n > 0 {
		rounds = n
	}
	pages := floorPages(t)
	var runs []floorRun
	for round := range rounds {
		for _, order := range []string{"forward", "reversed"} {
			list := slices.Clone(pages)
			if order == "reversed" {
				slices.Reverse(list)
			}
			for _, strategy := range []string{"process", "context", "tab", "reuse"} {
				r := floorRound(t, strategy, list)
				r.Order, r.Round = order, round
				runs = append(runs, r)
			}
		}
	}
	data, err := json.MarshalIndent(map[string]any{"pages": len(pages), "rounds": rounds, "runs": runs}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(out, data, 0o644); err != nil {
		t.Fatal(err)
	}
}

func floorRound(t *testing.T, strategy string, pages []floorPage) floorRun {
	t.Helper()
	r := floorRun{Strategy: strategy, PhasesMS: map[string]float64{}}
	timed := func(phase string, f func() error) {
		t.Helper()
		begun := time.Now()
		if err := f(); err != nil {
			t.Fatalf("%s %s: %v", strategy, phase, err)
		}
		r.PhasesMS[phase] += float64(time.Since(begun).Microseconds()) / 1e3
	}
	goBefore := selfCPU()
	begun := time.Now()
	var b *shared
	up := func() {
		timed("launch", func() (err error) { b, err = launch(false); return err })
		r.Launches++
	}
	down := func() {
		r.ChromiumCPU += groupCPU(b.proc.Pid)
		timed("teardown", func() error { b.stop(); return nil })
	}
	var p *Profile
	profile := func() {
		timed("context", func() (err error) { p, err = b.newProfile(); return err })
		r.Contexts++
	}
	var o *openTab
	open := func(size string) {
		w, h := parseSize(t, size)
		timed("tab", func() (err error) { o, err = b.newTab(p.id, w, h); return err })
		r.Tabs++
	}
	closeTab := func() {
		r.Calls += o.calls
		timed("close", func() error { o.close(); return nil })
	}
	load := func(pg floorPage, again bool) {
		w, h := parseSize(t, pg.size)
		var c tab
		if pg.dark {
			Dark(&c)
		}
		var dom string
		timed("load", func() (err error) { dom, err = o.load(w, h, 10*time.Second, pg.url, c, again); return err })
		r.Navigations++
		r.Probes = append(r.Probes, probeOf(t, pg.name, dom))
	}
	if strategy != "process" {
		up()
		profile()
	}
	for i, pg := range pages {
		switch strategy {
		case "process":
			up()
			profile()
			open(pg.size)
			load(pg, false)
			closeTab()
			down()
		case "context":
			if i > 0 {
				profile()
			}
			open(pg.size)
			load(pg, false)
			closeTab()
		case "tab":
			open(pg.size)
			load(pg, false)
			closeTab()
		case "reuse":
			if i == 0 {
				open(pg.size)
			}
			load(pg, i > 0)
		}
	}
	if strategy == "reuse" {
		closeTab()
	}
	if strategy != "process" {
		down()
	}
	r.WallMS = float64(time.Since(begun).Microseconds()) / 1e3
	r.GoCPU = selfCPU() - goBefore
	return r
}

func probeOf(t *testing.T, name, dom string) map[string]any {
	t.Helper()
	m := probeAttr.FindStringSubmatch(dom)
	if m == nil {
		t.Fatalf("%s: the probe wrote nothing", name)
	}
	var probe map[string]any
	if err := json.Unmarshal([]byte(html.UnescapeString(m[1])), &probe); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	probe["page"] = name
	return probe
}

// selfCPU is the CPU this process has used, in milliseconds.
func selfCPU() float64 {
	var ru syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &ru); err != nil {
		return 0
	}
	return float64(ru.Utime.Nano()+ru.Stime.Nano()) / 1e6
}

// groupCPU is the CPU the processes of the group pgid have used, with the
// children they reaped, in milliseconds, from /proc at USER_HZ, 100.
func groupCPU(pgid int) float64 {
	dirs, _ := filepath.Glob("/proc/[0-9]*/stat")
	var ticks float64
	for _, path := range dirs {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		s := string(data)
		end := strings.LastIndexByte(s, ')')
		if end < 0 {
			continue
		}
		f := strings.Fields(s[end+1:])
		// After the name: state, ppid, pgrp, ..., utime is field 14 of stat,
		// the 12th after the name.
		if len(f) < 15 || f[2] != strconv.Itoa(pgid) {
			continue
		}
		for _, k := range []int{11, 12, 13, 14} {
			v, _ := strconv.ParseFloat(f[k], 64)
			ticks += v
		}
	}
	return ticks * 10
}
