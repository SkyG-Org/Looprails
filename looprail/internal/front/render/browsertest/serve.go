package browsertest

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Server is a Chromium that a suite owns for every test binary it runs,
// launched with the flags a test binary launches its own with. Chromium
// opens no port: it speaks the DevTools protocol on its pipe to the
// Server alone, and the Server serves it on the unix socket Socket, in a
// folder only this user may open. A binary whose EndpointEnv is Socket
// connects there. The Server passes each binary's commands to Chromium
// with ids of its own, and the answers and its sessions' events back to
// that binary alone. It counts what the binaries ask for and what
// Chromium's processes use until Close.
type Server struct {
	// Socket is the unix socket the binaries connect to.
	Socket string

	cmd      *exec.Cmd
	tmp, dir string
	ln       net.Listener
	chrome   io.WriteCloser
	chromeMu sync.Mutex
	begun    time.Time
	launch   time.Duration
	exited   chan struct{}
	state    *os.ProcessState
	lost     chan struct{}

	mu        sync.Mutex
	next      int64
	pending   map[int64]pending
	sessions  map[string]*client
	attaching map[string]*client
	clients   map[*client]bool
	stats     Stats
	seen      map[int]time.Duration
	closed    bool
	stopWatch chan struct{}
	watched   chan struct{}
	closeOnce sync.Once
}

// Stats is what a Server saw from its launch to its Close.
type Stats struct {
	// Launches is 1: a Server is one Chromium.
	Launches int `json:"launches"`
	// Contexts, Tabs and Navigations are the browser contexts, targets
	// and Page.navigate calls the binaries asked for, and Calls every
	// command they sent, the browser's round trips.
	Contexts    int `json:"contexts"`
	Tabs        int `json:"tabs"`
	Navigations int `json:"navigations"`
	Calls       int `json:"calls"`
	// LaunchS is the launch's wall time, to the browser's first answer,
	// and WallS the time from the launch to the end of the teardown.
	LaunchS float64 `json:"launch_s"`
	WallS   float64 `json:"wall_s"`
	// CPUS is at least the user and system CPU of Chromium's process
	// group: the larger of what its main process and the children it
	// reaped used, as its exit reports, and the sum over every process of
	// the group of the most any read of /proc found. A process that ends
	// unreaped between two reads loses what it used after the last.
	CPUS float64 `json:"cpu_s"`
	// PeakRSSKiB is the most resident memory the group's processes held
	// together at one read, pages they share counted once per process.
	PeakRSSKiB int64 `json:"peak_rss_kib"`
	// PeakProcesses is the most processes the group held at one read.
	PeakProcesses int `json:"peak_processes"`
	// Lost is true when the browser ended before Close.
	Lost bool `json:"lost,omitempty"`
}

// pending is a command a binary sent, by the id the Server gave it: the
// binary and the id it gave, or, for one the Server sent, where its answer
// goes.
type pending struct {
	c      *client
	id     int64
	method string
	answer chan message
}

// client is one binary's connection.
type client struct {
	conn net.Conn
	mu   sync.Mutex
}

// message is one protocol message, as the pipe carries it.
type message struct {
	ID        int64           `json:"id,omitempty"`
	SessionID string          `json:"sessionId,omitempty"`
	Method    string          `json:"method,omitempty"`
	Params    json.RawMessage `json:"params,omitempty"`
	Result    json.RawMessage `json:"result,omitempty"`
	Error     json.RawMessage `json:"error,omitempty"`
}

// sampleEvery is how often a Server reads its group's processes.
const sampleEvery = 200 * time.Millisecond

// Serve launches a Chromium for a suite. Close stops it, and what the
// binaries connected to it left goes with it.
func Serve() (*Server, error) {
	begun := time.Now()
	path, err := exec.LookPath("chromium")
	if err != nil {
		return nil, err
	}
	s := &Server{begun: begun, exited: make(chan struct{}), lost: make(chan struct{}),
		pending: map[int64]pending{}, sessions: map[string]*client{}, attaching: map[string]*client{},
		clients: map[*client]bool{}, seen: map[int]time.Duration{}, stopWatch: make(chan struct{}), watched: make(chan struct{})}
	s.stats.Launches = 1
	if err := s.start(path); err != nil {
		s.cleanup()
		return nil, err
	}
	go s.watch()
	go s.accept()
	return s, nil
}

// start starts Chromium on its pipe, waits for its first answer, and
// listens on the socket.
func (s *Server) start(path string) error {
	var err error
	if s.tmp, err = os.MkdirTemp(chromiumBase(), "lr-chromium-"); err != nil {
		return err
	}
	// Chromium reads commands from fd 3 and writes answers and events to
	// fd 4, each message ended by a NUL byte.
	in, toChrome, err := os.Pipe()
	if err != nil {
		return err
	}
	fromChrome, out, err := os.Pipe()
	if err != nil {
		in.Close()
		toChrome.Close()
		return err
	}
	args := []string{"--remote-debugging-pipe", "--user-data-dir=" + filepath.Join(s.tmp, "profile")}
	for _, f := range chromiumFlags {
		if f.value == true {
			args = append(args, "--"+f.name)
		} else {
			args = append(args, fmt.Sprintf("--%s=%v", f.name, f.value))
		}
	}
	s.cmd = exec.Command(path, append(args, "about:blank")...)
	s.cmd.Env = chromiumEnv(s.tmp)
	s.cmd.ExtraFiles = []*os.File{in, out}
	s.cmd.SysProcAttr = chromiumProc()
	err = s.cmd.Start()
	in.Close()
	out.Close()
	if err != nil {
		toChrome.Close()
		fromChrome.Close()
		s.cmd = nil
		return err
	}
	s.chrome = toChrome
	go func() {
		_ = s.cmd.Wait()
		s.mu.Lock()
		s.state = s.cmd.ProcessState
		s.mu.Unlock()
		close(s.exited)
	}()
	go s.readChrome(fromChrome)
	if _, err := s.call("Browser.getVersion", time.Minute); err != nil {
		return fmt.Errorf("chromium did not answer: %w", err)
	}
	s.launch = time.Since(s.begun)
	trace(Span{Kind: "launch"}, s.begun)
	if s.dir, err = os.MkdirTemp(chromiumBase(), "lr-browserd-"); err != nil {
		return err
	}
	s.Socket = filepath.Join(s.dir, "cdp")
	s.ln, err = net.Listen("unix", s.Socket)
	return err
}

// call sends the command method, with no parameters, as the Server's own,
// and gives its answer's result.
func (s *Server) call(method string, within time.Duration) (json.RawMessage, error) {
	answer := make(chan message, 1)
	s.mu.Lock()
	s.next++
	id := s.next
	s.pending[id] = pending{id: id, method: method, answer: answer}
	s.mu.Unlock()
	if err := s.toChrome(message{ID: id, Method: method}); err != nil {
		return nil, err
	}
	select {
	case m := <-answer:
		if len(m.Error) > 0 {
			return nil, fmt.Errorf("%s: %s", method, m.Error)
		}
		return m.Result, nil
	case <-s.exited:
		return nil, errors.New("chromium ended")
	case <-time.After(within):
		return nil, fmt.Errorf("%s: no answer within %s", method, within)
	}
}

func (s *Server) toChrome(m message) error {
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	s.chromeMu.Lock()
	defer s.chromeMu.Unlock()
	_, err = s.chrome.Write(append(b, 0))
	return err
}

func (c *client) send(m message) {
	b, err := json.Marshal(m)
	if err != nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	_, _ = c.conn.Write(append(b, 0))
}

// readChrome routes each message Chromium writes: an answer to the binary
// that sent its command, with the binary's id, and an event of a session to
// the binary that attached it. An event of the browser that names no
// session goes to every binary.
func (s *Server) readChrome(r io.ReadCloser) {
	defer r.Close()
	br := bufio.NewReader(r)
	for {
		b, err := br.ReadBytes(0)
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(bytes.TrimSuffix(b, []byte{0}), &m) != nil {
			continue
		}
		s.route(m)
	}
}

func (s *Server) route(m message) {
	s.mu.Lock()
	if m.ID != 0 {
		p, ok := s.pending[m.ID]
		delete(s.pending, m.ID)
		if ok && len(m.Error) == 0 {
			switch p.method {
			case "Target.attachToTarget":
				var r struct {
					SessionID string `json:"sessionId"`
				}
				if json.Unmarshal(m.Result, &r) == nil && r.SessionID != "" && p.c != nil {
					s.sessions[r.SessionID] = p.c
				}
			case "Target.createTarget":
				s.stats.Tabs++
			case "Target.createBrowserContext":
				s.stats.Contexts++
			}
		}
		s.mu.Unlock()
		switch {
		case !ok:
		case p.answer != nil:
			p.answer <- m
		case p.c != nil:
			m.ID = p.id
			p.c.send(m)
		}
		return
	}
	owner := s.sessions[m.SessionID]
	switch m.Method {
	case "Target.attachedToTarget", "Target.detachedFromTarget":
		var e struct {
			SessionID  string `json:"sessionId"`
			TargetInfo struct {
				TargetID string `json:"targetId"`
			} `json:"targetInfo"`
		}
		if json.Unmarshal(m.Params, &e) == nil {
			if owner == nil {
				owner = s.attaching[e.TargetInfo.TargetID]
			}
			if owner == nil {
				owner = s.sessions[e.SessionID]
			}
			if m.Method == "Target.attachedToTarget" && owner != nil {
				s.sessions[e.SessionID] = owner
			} else if m.Method == "Target.detachedFromTarget" {
				delete(s.sessions, e.SessionID)
			}
		}
	}
	var to []*client
	switch {
	case owner != nil:
		to = []*client{owner}
	case m.SessionID == "":
		for c := range s.clients {
			to = append(to, c)
		}
	}
	s.mu.Unlock()
	for _, c := range to {
		c.send(m)
	}
}

// accept serves each binary that connects, until Close.
func (s *Server) accept() {
	for {
		conn, err := s.ln.Accept()
		if err != nil {
			return
		}
		c := &client{conn: conn}
		s.mu.Lock()
		if s.closed {
			s.mu.Unlock()
			conn.Close()
			return
		}
		s.clients[c] = true
		s.mu.Unlock()
		go s.serve(c)
	}
}

// serve passes c's commands to Chromium with ids of the Server's own. It
// answers Browser.close itself: the suite's browser stays open.
func (s *Server) serve(c *client) {
	defer s.drop(c)
	br := bufio.NewReader(c.conn)
	for {
		b, err := br.ReadBytes(0)
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(bytes.TrimSuffix(b, []byte{0}), &m) != nil || m.ID == 0 {
			continue
		}
		if m.Method == "Browser.close" {
			c.send(message{ID: m.ID, SessionID: m.SessionID, Error: json.RawMessage(`{"code":-32000,"message":"the suite's browser stays open"}`)})
			continue
		}
		s.mu.Lock()
		s.stats.Calls++
		if m.Method == "Page.navigate" {
			s.stats.Navigations++
		}
		if m.Method == "Target.attachToTarget" {
			var p struct {
				TargetID string `json:"targetId"`
			}
			if json.Unmarshal(m.Params, &p) == nil {
				s.attaching[p.TargetID] = c
			}
		}
		s.next++
		id := s.next
		s.pending[id] = pending{c: c, id: m.ID, method: m.Method}
		s.mu.Unlock()
		m.ID = id
		if s.toChrome(m) != nil {
			return
		}
	}
}

// drop forgets c, its sessions and its commands still waiting.
func (s *Server) drop(c *client) {
	c.conn.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.clients, c)
	for id, owner := range s.sessions {
		if owner == c {
			delete(s.sessions, id)
		}
	}
	for id, owner := range s.attaching {
		if owner == c {
			delete(s.attaching, id)
		}
	}
	for id, p := range s.pending {
		if p.c == c {
			delete(s.pending, id)
		}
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
		case <-s.exited:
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
	procs := readGroup(s.cmd.Process.Pid)
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(procs) == 0 {
		return
	}
	var rss int64
	for pid, p := range procs {
		s.seen[pid] = max(s.seen[pid], p.cpu)
		rss += p.rssKiB
	}
	s.stats.PeakProcesses = max(s.stats.PeakProcesses, len(procs))
	s.stats.PeakRSSKiB = max(s.stats.PeakRSSKiB, rss)
}

// Close stops the browser, once, and gives what the server saw: it closes
// every binary's connection, asks Chromium to close, and after 3 s sends
// its process group SIGTERM, then SIGKILL, as a test binary stops its own.
func (s *Server) Close() Stats {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closed = true
		clients := make([]*client, 0, len(s.clients))
		for c := range s.clients {
			clients = append(clients, c)
		}
		s.mu.Unlock()
		close(s.stopWatch)
		<-s.watched
		s.read()
		s.ln.Close()
		for _, c := range clients {
			c.conn.Close()
		}
		down := time.Now()
		_, _ = s.call("Browser.close", 3*time.Second)
		s.stop()
		s.cleanup()
		trace(Span{Kind: "teardown"}, down)
		s.mu.Lock()
		defer s.mu.Unlock()
		s.stats.LaunchS = s.launch.Seconds()
		s.stats.WallS = time.Since(s.begun).Seconds()
		var seen time.Duration
		for _, cpu := range s.seen {
			seen += cpu
		}
		var exit time.Duration
		if s.state != nil {
			exit = s.state.UserTime() + s.state.SystemTime()
		}
		s.stats.CPUS = max(seen, exit).Seconds()
	})
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stats
}

// stop ends Chromium's process group.
func (s *Server) stop() {
	group := -s.cmd.Process.Pid
	for _, sig := range []syscall.Signal{syscall.SIGTERM, syscall.SIGKILL} {
		select {
		case <-s.exited:
		case <-time.After(3 * time.Second):
			_ = syscall.Kill(group, sig)
		}
	}
	<-s.exited
	// Helpers left in the group outlive the browser otherwise.
	_ = syscall.Kill(group, syscall.SIGKILL)
}

// cleanup stops a Chromium that never served, and removes the Server's
// folders.
func (s *Server) cleanup() {
	if s.cmd != nil && s.ln == nil {
		_ = syscall.Kill(-s.cmd.Process.Pid, syscall.SIGKILL)
		<-s.exited
	}
	if s.chrome != nil {
		s.chrome.Close()
	}
	for _, dir := range []string{s.tmp, s.dir} {
		if dir != "" {
			os.RemoveAll(dir)
		}
	}
}

// PID is the browser's main process, whose group holds every process it
// starts.
func (s *Server) PID() int { return s.cmd.Process.Pid }

// proc is one read of one process.
type proc struct {
	rssKiB int64
	cpu    time.Duration
}

// clockTick is the unit of /proc's CPU times: USER_HZ, 100 on Linux.
const clockTick = 10 * time.Millisecond

// readGroup reads every process of the group pgid in /proc: its resident
// memory and its own CPU.
func readGroup(pgid int) map[int]proc {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	page := int64(os.Getpagesize() / 1024)
	procs := map[int]proc{}
	for _, e := range entries {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		f, ok := statFields(pid)
		if !ok || f.pgrp != pgid {
			continue
		}
		procs[pid] = proc{rssKiB: f.rss * page, cpu: time.Duration(f.utime+f.stime) * clockTick}
	}
	return procs
}

type procStat struct {
	pgrp         int
	utime, stime int64
	rss          int64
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
	// ... rss(24), counted from the state as 0.
	f := strings.Fields(string(b[end+1:]))
	if len(f) < 22 {
		return procStat{}, false
	}
	n := func(i int) int64 { v, _ := strconv.ParseInt(f[i], 10, 64); return v }
	return procStat{pgrp: int(n(2)), utime: n(11), stime: n(12), rss: n(21)}, true
}

// groupAlive reports whether any process of the group pgid is left.
func groupAlive(pgid int) bool {
	err := syscall.Kill(-pgid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

// Endpoint is what browserd writes for the suite once its browser serves:
// the socket the binaries connect to, and browserd's own process, which
// the suite stops.
type Endpoint struct {
	Socket string `json:"socket"`
	PID    int    `json:"pid"`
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
