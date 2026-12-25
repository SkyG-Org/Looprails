package telemetry

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/fsx"
)

func queuePath(dir string) string { return filepath.Join(dir, "queue.jsonl") }

func claimPath(dir string, pid int) string {
	return filepath.Join(dir, fmt.Sprintf("queue.%d.sending", pid))
}

func isClaim(name string) bool {
	return strings.HasPrefix(name, "queue.") && strings.HasSuffix(name, ".sending")
}

// lockPath is the queue's lock file. Its name keeps removeOld off it, so no
// process deletes a lock another holds.
func lockPath(dir string) string { return filepath.Join(dir, "lock") }

// lockQueue takes the queue's lock, which every process holds while it adds
// to, rewrites or claims the queue, and never across a send. Without it a
// Record that opened the queue just before a sender claimed it writes into
// the claim after the sender read it, and the event is lost. It waits at
// most lockWait, and reports false when it could not take the lock. A lock
// that is not a queue file is replaced, so a link there does not stop
// telemetry for good.
func lockQueue(dir string) (unlock func(), ok bool) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, false
	}
	path := lockPath(dir)
	f, err := orFresh(path, func() (*os.File, error) { return openQueue(path, os.O_CREATE|os.O_RDWR) })
	if err != nil {
		return nil, false
	}
	for deadline := time.Now().Add(lockWait); ; {
		err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			break
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) || time.Now().After(deadline) {
			f.Close()
			return nil, false
		}
		time.Sleep(time.Millisecond)
	}
	return func() { f.Close() }, true
}

// errNotQueue is a file in the queue's folder that looprail did not write: a
// link, a file with more than one name, anything but a regular file, or one
// past maxQueueRead. Telemetry never writes into it, nor sends what it holds.
var errNotQueue = errors.New("not a queue file")

// maxQueueRead is the most of a queue file telemetry reads: its most lines,
// at maxLineBytes each. A queue looprail writes keeps under maxQueueBytes,
// far below it, and one a little past that still reads; a file past
// maxQueueRead is broken.
const maxQueueRead = maxQueueLines * maxLineBytes

// openQueue opens a queue file without following a link, and without
// waiting on a pipe, and refuses one that is not a queue file.
func openQueue(path string, flag int) (*os.File, error) {
	if fi, err := os.Lstat(path); err == nil && !queueFile(fi) {
		return nil, errNotQueue
	}
	f, err := os.OpenFile(path, flag|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0o600)
	if errors.Is(err, syscall.ELOOP) {
		return nil, errNotQueue
	}
	if err != nil {
		return nil, err
	}
	if fi, err := f.Stat(); err != nil || !queueFile(fi) {
		f.Close()
		return nil, cmp.Or(err, errNotQueue)
	}
	return f, nil
}

// queueFile reports whether fi is a regular file with one name, no bigger
// than maxQueueRead, as every queue file looprail writes is.
func queueFile(fi fs.FileInfo) bool {
	st, ok := fi.Sys().(*syscall.Stat_t)
	return fi.Mode().IsRegular() && ok && st.Nlink == 1 && fi.Size() <= maxQueueRead
}

// orFresh runs open, and when what it finds at path is not a queue file,
// removes that unread, a folder with all it holds, and runs open again,
// which then makes a new file or finds none. Its caller holds the queue's
// lock, unless path is the lock.
func orFresh[T any](path string, open func() (T, error)) (T, error) {
	v, err := open()
	if errors.Is(err, errNotQueue) {
		if err = os.RemoveAll(path); err == nil {
			v, err = open()
		}
	}
	return v, err
}

// readQueue reads an open queue file, and refuses one that grew past
// maxQueueRead since it was opened.
func readQueue(f *os.File) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(f, maxQueueRead+1))
	if err == nil && len(data) > maxQueueRead {
		err = errNotQueue
	}
	return data, err
}

// readLines reads a queue file, touching it first when touch is not zero.
// A missing file is an empty queue, and one that is not a queue file is
// errNotQueue, unread.
func readLines(path string, touch time.Time) ([]string, error) {
	f, err := openQueue(path, os.O_RDONLY)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if !touch.IsZero() {
		tv := syscall.NsecToTimeval(touch.UnixNano())
		if err := syscall.Futimes(int(f.Fd()), []syscall.Timeval{tv, tv}); err != nil {
			return nil, err
		}
	}
	data, err := readQueue(f)
	if err != nil {
		return nil, err
	}
	return splitLines(data), nil
}

// loadLines is readLines for a caller holding the queue's lock: a file that
// is not a queue file is removed unread, and is an empty queue.
func loadLines(path string, touch time.Time) ([]string, error) {
	return orFresh(path, func() ([]string, error) { return readLines(path, touch) })
}

func splitLines(data []byte) []string {
	var lines []string
	for line := range strings.Lines(string(data)) {
		if line = strings.TrimRight(line, "\r\n"); line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

// appendQueue adds one line, and rewrites the queue only when the line would
// take it past its cap. A queue that is not a queue file is removed unread,
// and the line starts a new one.
func appendQueue(dir string, line []byte) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	path := queuePath(dir)
	type opened struct {
		f    *os.File
		data []byte
	}
	q, err := orFresh(path, func() (opened, error) {
		f, err := openQueue(path, os.O_RDWR|os.O_APPEND|os.O_CREATE)
		if err != nil {
			return opened{}, err
		}
		data, err := readQueue(f)
		if err != nil {
			f.Close()
			return opened{}, err
		}
		return opened{f, data}, nil
	})
	if err != nil {
		return err
	}
	defer q.f.Close()
	data := q.data
	unended := len(data) > 0 && data[len(data)-1] != '\n'
	queued := bytes.Count(data, []byte("\n"))
	if unended {
		queued++
	}
	if len(data)+len(line)+2 <= maxQueueBytes && queued+1 <= maxQueueLines {
		var add []byte
		if unended {
			add = append(add, '\n')
		}
		add = append(append(add, line...), '\n')
		_, err := q.f.Write(add)
		return err
	}
	return writeLines(path, append(splitLines(data), string(line)))
}

// requeue puts lines back at the head of the queue, as the oldest. Its
// caller holds the queue's lock, so no Record lands between the read and
// the rename.
func requeue(dir string, lines []string) error {
	if len(lines) == 0 {
		return nil
	}
	path := queuePath(dir)
	queued, err := loadLines(path, time.Time{})
	if err != nil {
		return err
	}
	return writeLines(path, append(slices.Clone(lines), queued...))
}

func writeLines(path string, lines []string) error {
	lines = capLines(lines)
	var b strings.Builder
	for _, l := range lines {
		b.WriteString(l)
		b.WriteByte('\n')
	}
	return fsx.Replace(path, []byte(b.String()), fsx.Options{DirMode: 0o700})
}

// capLines drops the oldest lines until the queue fits its cap.
func capLines(lines []string) []string {
	size := 0
	for _, l := range lines {
		size += len(l) + 1
	}
	for len(lines) > 0 && (len(lines) > maxQueueLines || size > maxQueueBytes) {
		size -= len(lines[0]) + 1
		lines = lines[1:]
	}
	return lines
}

type item struct {
	Type    string  `json:"type"`
	Payload payload `json:"payload"`
}

type payload struct {
	Website  string         `json:"website"`
	Hostname string         `json:"hostname"`
	URL      string         `json:"url"`
	Name     string         `json:"name"`
	Data     map[string]any `json:"data"`
}

// buildBody turns queued lines into one batch, oldest first, while it stays
// under limit bytes (no limit when negative). It returns the lines in the
// batch and the ones left over; malformed or too old lines are in neither.
func buildBody(lines []string, now time.Time, limit int) (body []byte, sent, rest []string) {
	var buf bytes.Buffer
	buf.WriteByte('[')
	for i, line := range lines {
		it, ok := toItem(line, now)
		if !ok {
			continue
		}
		data, err := json.Marshal(it)
		if err != nil {
			continue
		}
		if limit >= 0 && buf.Len()+len(data)+2 > limit {
			if len(sent) == 0 {
				continue
			}
			rest = append(rest, lines[i:]...)
			break
		}
		if len(sent) > 0 {
			buf.WriteByte(',')
		}
		buf.Write(data)
		sent = append(sent, line)
	}
	buf.WriteByte(']')
	return buf.Bytes(), sent, rest
}

func toItem(line string, now time.Time) (item, bool) {
	dec := json.NewDecoder(strings.NewReader(line))
	dec.UseNumber()
	var ev map[string]any
	if err := dec.Decode(&ev); err != nil {
		return item{}, false
	}
	name, _ := ev["event"].(string)
	if !knownEvent(name) {
		return item{}, false
	}
	at, _ := ev["at"].(string)
	t, err := time.Parse(time.RFC3339, at)
	if err != nil || now.Sub(t) > maxAge {
		return item{}, false
	}
	return item{Type: "event", Payload: payload{
		Website:  Website,
		Hostname: Hostname,
		URL:      "/" + name,
		Name:     name,
		Data:     flatten(ev),
	}}, true
}

// flatten makes an event's fields flat strings, numbers and bools: a map
// becomes one key per entry, and a list its sorted items joined by commas.
func flatten(ev map[string]any) map[string]any {
	data := map[string]any{}
	for k, v := range ev {
		if k == "event" {
			continue
		}
		switch v := v.(type) {
		case map[string]any:
			for mk, mv := range v {
				if scalar(mv) {
					data[k+"_"+flatKey(mk)] = mv
				}
			}
		case []any:
			var items []string
			for _, x := range v {
				if s, ok := x.(string); ok && s != "" {
					items = append(items, s)
				}
			}
			if len(items) > 0 {
				slices.Sort(items)
				data[k] = strings.Join(items, ",")
			}
		case string:
			if v != "" {
				data[k] = v
			}
		default:
			if scalar(v) {
				data[k] = v
			}
		}
	}
	return data
}

func scalar(v any) bool {
	switch v := v.(type) {
	case json.Number, bool:
		return true
	case string:
		return v != ""
	}
	return false
}

func flatKey(k string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '_' {
			return r
		}
		return '_'
	}, k)
}
