package browsertest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/target"
	"github.com/chromedp/chromedp"
)

// Server is a Chromium that a suite owns for every test binary it runs,
// launched as a test binary launches its own, with a DevTools port on
// 127.0.0.1. A binary whose EndpointEnv is URL connects to it. It counts
// what the binaries do in it and what its processes use until Close.
type Server struct {
	// URL is the browser's DevTools websocket address.
	URL string

	b      *shared
	begun  time.Time
	launch time.Duration
	lost   chan struct{}

	mu       sync.Mutex
	stats    Stats
	urls     map[target.ID]string
	defaults map[cdp.BrowserContextID]bool
	contexts map[cdp.BrowserContextID]bool
	sampled  sample
	closed   bool
	// stopWatch ends watch, which closes watched as it returns.
	stopWatch chan struct{}
	watched   chan struct{}
	closeOnce sync.Once
}

// Stats is what a Server saw from its launch to its Close.
type Stats struct {
	// Launches is 1: a Server is one Chromium.
	Launches int `json:"launches"`
	// Contexts are the browser contexts a tab was opened in, the browser's
	// default one left out.
	Contexts int `json:"contexts"`
	// Tabs are the page targets opened, the first one Chromium opens left out.
	Tabs int `json:"tabs"`
	// Addresses are the times a tab's address, its fragment left out,
	// changed to another than about:blank, as the browser reports target
	// changes: each navigation to another address, and each history entry
	// a page pushed with another path. A reload of the same address is not
	// one. The trace, TraceEnv, counts each binary's loads.
	Addresses int `json:"addresses"`
	// LaunchS is the launch's wall time, and WallS the time from the
	// launch to the end of the teardown.
	LaunchS float64 `json:"launch_s"`
	WallS   float64 `json:"wall_s"`
	// CPUS is the user and system CPU of Chromium's process group as the
	// last read before the teardown found it: each process's own, and what
	// the main process had of the children it reaped.
	CPUS float64 `json:"cpu_s"`
	// PeakRSSKiB is the most resident memory the group's processes held
	// together at one read, pages they share counted once per process.
	PeakRSSKiB int64 `json:"peak_rss_kib"`
	// PeakProcesses is the most processes the group held at one read.
	PeakProcesses int `json:"peak_processes"`
	// Lost is true when the browser ended before Close.
	Lost bool `json:"lost,omitempty"`
}

// sampleEvery is how often a Server reads its group's processes.
const sampleEvery = 200 * time.Millisecond

// Serve launches a Chromium for a suite. Close stops it, and what the
// binaries connected to it left goes with it.
func Serve() (*Server, error) {
	begun := time.Now()
	b, err := launch(true)
	if err != nil {
		return nil, err
	}
	s := &Server{b: b, begun: begun, launch: time.Since(begun), lost: make(chan struct{}),
		urls: map[target.ID]string{}, defaults: map[cdp.BrowserContextID]bool{}, contexts: map[cdp.BrowserContextID]bool{},
		stopWatch: make(chan struct{}), watched: make(chan struct{})}
	s.stats.Launches = 1
	if s.URL, err = endpoint(filepath.Join(b.tmp, "profile")); err == nil {
		err = s.watchTargets()
	}
	if err != nil {
		b.stop()
		return nil, err
	}
	go s.watch()
	return s, nil
}

// endpoint reads the DevTools address Chromium writes in its profile's
// DevToolsActivePort once it listens: the port, then the browser's path.
func endpoint(profile string) (string, error) {
	file := filepath.Join(profile, "DevToolsActivePort")
	deadline := time.Now().Add(time.Minute)
	for {
		b, err := os.ReadFile(file)
		if lines := strings.Fields(string(b)); err == nil && len(lines) == 2 {
			return "ws://127.0.0.1:" + lines[0] + lines[1], nil
		}
		if time.Now().After(deadline) {
			return "", fmt.Errorf("chromium wrote no DevTools address in %s within a minute", file)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// watchTargets counts the tabs, contexts and addresses of every client
// from the browser's target events.
func (s *Server) watchTargets() error {
	ctx, cancel := context.WithTimeout(s.b.ctx, time.Minute)
	defer cancel()
	chromedp.ListenBrowser(s.b.ctx, func(ev any) {
		s.mu.Lock()
		defer s.mu.Unlock()
		switch ev := ev.(type) {
		case *target.EventTargetCreated:
			s.created(ev.TargetInfo)
		case *target.EventTargetInfoChanged:
			s.changed(ev.TargetInfo)
		}
	})
	got, err := cdp.Call(ctx, s.b.browser(), target.GetTargets, target.GetTargetsParams{})
	if err != nil {
		return err
	}
	s.mu.Lock()
	for _, info := range got.TargetInfos {
		s.defaults[info.BrowserContextID] = true
		s.urls[info.TargetID] = info.URL
	}
	s.mu.Unlock()
	_, err = cdp.Call(ctx, s.b.browser(), target.SetDiscoverTargets, target.SetDiscoverTargetsParams{Discover: true})
	return err
}

func (s *Server) created(info *target.Info) {
	if info.Type != "page" {
		return
	}
	if _, seen := s.urls[info.TargetID]; seen {
		return
	}
	s.stats.Tabs++
	if id := info.BrowserContextID; id != "" && !s.defaults[id] && !s.contexts[id] {
		s.contexts[id] = true
		s.stats.Contexts++
	}
	s.urls[info.TargetID] = info.URL
	s.addressed(info.URL, "")
}

func (s *Server) changed(info *target.Info) {
	if info.Type != "page" {
		return
	}
	last, seen := s.urls[info.TargetID]
	if !seen {
		s.created(info)
		return
	}
	s.urls[info.TargetID] = info.URL
	s.addressed(info.URL, last)
}

func (s *Server) addressed(url, last string) {
	url, _, _ = strings.Cut(url, "#")
	last, _, _ = strings.Cut(last, "#")
	if url != last && url != "" && url != "about:blank" {
		s.stats.Addresses++
	}
}

// watch reads the group's processes until Close, and notes a browser that
// ends before it.
func (s *Server) watch() {
	defer close(s.watched)
	tick := time.NewTicker(sampleEvery)
	defer tick.Stop()
	for {
		s.read()
		select {
		case <-s.stopWatch:
			return
		case <-s.b.ctx.Done():
			s.mu.Lock()
			s.stats.Lost = !s.closed
			s.mu.Unlock()
			close(s.lost)
			return
		case <-tick.C:
		}
	}
}

// Lost is closed when the browser ends before Close.
func (s *Server) Lost() <-chan struct{} { return s.lost }

// read takes one read of the group's processes.
func (s *Server) read() {
	r := readGroup(s.b.proc.Pid)
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.processes == 0 {
		return
	}
	s.sampled = r
	s.stats.PeakProcesses = max(s.stats.PeakProcesses, r.processes)
	s.stats.PeakRSSKiB = max(s.stats.PeakRSSKiB, r.rssKiB)
}

// Close stops the browser as a test binary stops its own, once, and gives
// what the server saw.
func (s *Server) Close() Stats {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closed = true
		s.mu.Unlock()
		close(s.stopWatch)
		<-s.watched
		s.read()
		s.b.stop()
		s.mu.Lock()
		defer s.mu.Unlock()
		s.stats.LaunchS = s.launch.Seconds()
		s.stats.WallS = time.Since(s.begun).Seconds()
		s.stats.CPUS = s.sampled.cpu.Seconds()
	})
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stats
}

// PID is the browser's main process, whose group holds every process it
// starts.
func (s *Server) PID() int { return s.b.proc.Pid }

// sample is one read of a process group.
type sample struct {
	processes int
	rssKiB    int64
	cpu       time.Duration
}

// clockTick is the unit of /proc's CPU times: USER_HZ, 100 on Linux.
const clockTick = 10 * time.Millisecond

// readGroup reads every process of the group pgid in /proc: how many
// there are, their resident memory, and their CPU, with what the group's
// leader has of the children it reaped.
func readGroup(pgid int) sample {
	var r sample
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return r
	}
	page := int64(os.Getpagesize() / 1024)
	for _, e := range entries {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		f, ok := statFields(pid)
		if !ok || f.pgrp != pgid {
			continue
		}
		r.processes++
		r.rssKiB += f.rss * page
		r.cpu += time.Duration(f.utime+f.stime) * clockTick
		if pid == pgid {
			r.cpu += time.Duration(f.cutime+f.cstime) * clockTick
		}
	}
	return r
}

type procStat struct {
	pgrp                         int
	utime, stime, cutime, cstime int64
	rss                          int64
}

// statFields reads /proc/<pid>/stat, whose second field, the command's
// name in parentheses, can hold spaces.
func statFields(pid int) (procStat, bool) {
	b, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return procStat{}, false
	}
	end := strings.LastIndexByte(string(b), ')')
	if end < 0 {
		return procStat{}, false
	}
	// After the name: state(3) ppid(4) pgrp(5) ... utime(14) stime(15)
	// cutime(16) cstime(17) ... rss(24), counted from the state as 0.
	f := strings.Fields(string(b[end+1:]))
	if len(f) < 22 {
		return procStat{}, false
	}
	n := func(i int) int64 { v, _ := strconv.ParseInt(f[i], 10, 64); return v }
	return procStat{pgrp: int(n(2)), utime: n(11), stime: n(12), cutime: n(13), cstime: n(14), rss: n(21)}, true
}

// groupAlive reports whether any process of the group pgid is left.
func groupAlive(pgid int) bool {
	err := syscall.Kill(-pgid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

// Endpoint is what browserd writes for the suite once its browser serves:
// the address the binaries connect to, and browserd's own process, which
// the suite stops.
type Endpoint struct {
	URL string `json:"url"`
	PID int    `json:"pid"`
}

// WriteEndpoint writes e to file whole, so a reader never sees half of it.
func WriteEndpoint(file string, e Endpoint) error {
	b, err := json.Marshal(e)
	if err != nil {
		return err
	}
	part := file + ".part"
	if err := os.WriteFile(part, b, 0o600); err != nil {
		return err
	}
	return os.Rename(part, file)
}
