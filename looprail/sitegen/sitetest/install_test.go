package sitetest

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
)

// installScript is the path of nix/packages/install.sh.
func installScript(t *testing.T) string {
	t.Helper()
	return filepath.Join(Root(t), "nix", "packages", "install.sh")
}

// install.sh reports to the collector the binaries report to, with their
// key and website, under the event the Telemetry page lists for it, and
// sends each outcome it lists.
func TestTheInstallScriptReportsAsTheBinariesDo(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile(installScript(t))
	if err != nil {
		t.Fatal(err)
	}
	script := string(b)
	for name, want := range map[string]string{
		"telemetry_endpoint": telemetry.Endpoint,
		"telemetry_header":   telemetry.KeyHeader,
		"telemetry_key":      telemetry.Key,
		"telemetry_website":  telemetry.Website,
		"telemetry_hostname": telemetry.Hostname,
		"telemetry_docs":     telemetry.DocsURL,
	} {
		m := regexp.MustCompile(`(?m)^` + name + `=(\S+)$`).FindStringSubmatch(script)
		if m == nil || m[1] != want {
			t.Errorf("install.sh sets %s to %v, want %s", name, m, want)
		}
	}
	if !strings.Contains(script, `"name":"`+telemetry.InstallScript+`"`) {
		t.Errorf("install.sh sends no %s", telemetry.InstallScript)
	}
	var got []string
	for _, m := range regexp.MustCompile(`(?m)\breport ([a-z_]+)(?:;|$)`).FindAllStringSubmatch(script, -1) {
		if !slices.Contains(got, m[1]) {
			got = append(got, m[1])
		}
	}
	var want []string
	for _, o := range telemetry.ScriptOutcomes() {
		want = append(want, string(o))
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("install.sh reports %q, the Telemetry page lists %q", got, want)
	}
}

// fakeTools are the commands install.sh runs that a test stands in for:
// uname, which names $FAKE_S and $FAKE_M, and curl, which gives a release
// download from $FAKE_RELEASE, or fails as curl -f does when it has none,
// and passes any other call to the real curl.
const fakeUname = `#!/bin/sh
case "$1" in -s) echo "$FAKE_S" ;; -m) echo "$FAKE_M" ;; esac
`

const fakeCurl = `#!/bin/sh
for last; do :; done
case "$last" in
  https://github.com/SkyG-Org/Looprails/releases/latest/download/*)
    file="$FAKE_RELEASE/${last##*/}"
    [ -f "$file" ] || { echo "curl: (22) The requested URL returned error: 404" >&2; exit 22; }
    cp "$file" "$2" ;;
  *) exec "$REAL_CURL" "$@" ;;
esac
`

// notGzip is a release asset that is not gzip data.
var notGzip = []byte("not gzip\n")

// scriptCollector stands in for the binaries' collector: it keeps each
// post's headers and body, and answers after hold, or when the client
// gives up.
type scriptCollector struct {
	hold  time.Duration
	mu    sync.Mutex
	posts []scriptPost
}

type scriptPost struct {
	method, agent, key, contentType string
	body                            []byte
}

func (c *scriptCollector) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	c.mu.Lock()
	c.posts = append(c.posts, scriptPost{r.Method, r.UserAgent(), r.Header.Get(telemetry.KeyHeader), r.Header.Get("Content-Type"), body})
	c.mu.Unlock()
	select {
	case <-time.After(c.hold):
	case <-r.Context().Done():
	}
}

func (c *scriptCollector) got() []scriptPost {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.posts)
}

// install.sh, run against a local collector with uname and the release
// downloads faked, installs or fails as it did before it reported, exits
// as it did, sends install_script once with os, arch and outcome, and says
// so in one line; it sends and says nothing under LOOPRAIL_TELEMETRY=off or
// DO_NOT_TRACK=1. A collector that hangs, or none at all, adds no time and
// prints no error.
func TestTheInstallScriptSendsOneEventPerRun(t *testing.T) {
	t.Parallel()
	realCurl, err := exec.LookPath("curl")
	if err != nil {
		t.Skip("curl not found; run the test in nix develop")
	}
	tools := t.TempDir()
	for name, text := range map[string]string{"uname": fakeUname, "curl": fakeCurl} {
		if err := os.WriteFile(filepath.Join(tools, name), []byte(text), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	binary := []byte("#!/bin/sh\necho looprail\n")
	var gz bytes.Buffer
	zw := gzip.NewWriter(&gz)
	if _, err := zw.Write(binary); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	asset := gz.Bytes()
	sum := sha256.Sum256(asset)
	// release serves the compressed binary as the release does, or, with
	// corrupt, a .gz whose checksum is in sums but which does not decompress.
	release := func(t *testing.T, sums string, corrupt bool) string {
		dir := t.TempDir()
		files := map[string][]byte{"looprail-linux-amd64.gz": asset, "SHA256SUMS": []byte(sums)}
		if corrupt {
			files["looprail-linux-amd64.gz"] = notGzip
		}
		for name, b := range files {
			if err := os.WriteFile(filepath.Join(dir, name), b, 0o644); err != nil {
				t.Fatal(err)
			}
		}
		return dir
	}
	good := hex.EncodeToString(sum[:]) + "  looprail-linux-amd64.gz\n"
	bad := strings.Repeat("0", 64) + "  looprail-linux-amd64.gz\n"
	// A raw binary's checksum does not stand in for the .gz's.
	raw := sha256.Sum256(binary)
	rawSums := hex.EncodeToString(raw[:]) + "  looprail-linux-amd64\n"
	notGzipSum := sha256.Sum256(notGzip)
	corruptSums := hex.EncodeToString(notGzipSum[:]) + "  looprail-linux-amd64.gz\n"
	closed := func() string {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		addr := l.Addr().String()
		l.Close()
		return "http://" + addr + "/t/v1"
	}()

	for _, c := range []struct {
		name, s, m, sums string
		env              []string
		hold             time.Duration
		unreachable      bool
		corrupt          bool // the .gz matches its checksum but does not decompress
		exit             int
		data             map[string]string // nil: nothing sent
	}{
		{name: "installed", s: "Linux", m: "x86_64", sums: good, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "installed"}},
		{name: "unsupported", s: "FreeBSD", m: "riscv64", sums: good, exit: 1, data: map[string]string{"os": "other", "arch": "other", "outcome": "unsupported_platform"}},
		{name: "intel-mac", s: "Darwin", m: "x86_64", sums: good, exit: 1, data: map[string]string{"os": "darwin", "arch": "amd64", "outcome": "unsupported_platform"}},
		// uname -m's amd64 and Darwin's aarch64 name a platform the event
		// knows, but the script refuses them as it always has.
		{name: "linux-amd64-machine", s: "Linux", m: "amd64", sums: good, exit: 1, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "unsupported_platform"}},
		{name: "darwin-aarch64", s: "Darwin", m: "aarch64", sums: good, exit: 1, data: map[string]string{"os": "darwin", "arch": "arm64", "outcome": "unsupported_platform"}},
		{name: "download-failed", s: "Linux", m: "aarch64", sums: good, exit: 22, data: map[string]string{"os": "linux", "arch": "arm64", "outcome": "download_failed"}},
		{name: "checksum-failed", s: "Linux", m: "x86_64", sums: bad, exit: 1, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "checksum_failed"}},
		{name: "raw-binary-sum", s: "Linux", m: "x86_64", sums: rawSums, exit: 1, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "checksum_failed"}},
		// A .gz that passes its checksum but does not decompress fails with
		// an error and sends no event: no outcome names it.
		{name: "decompress-failed", s: "Linux", m: "x86_64", sums: corruptSums, corrupt: true, exit: 1},
		{name: "telemetry-off", s: "Linux", m: "x86_64", sums: good, env: []string{"LOOPRAIL_TELEMETRY=off"}},
		{name: "telemetry-OFF", s: "FreeBSD", m: "x86_64", sums: good, exit: 1, env: []string{"LOOPRAIL_TELEMETRY= OFF\n"}},
		{name: "telemetry-o-ff", s: "Linux", m: "x86_64", sums: good, env: []string{"LOOPRAIL_TELEMETRY=o ff"}, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "installed"}},
		{name: "do-not-track", s: "Linux", m: "x86_64", sums: good, env: []string{"DO_NOT_TRACK=1"}},
		{name: "do-not-track-true", s: "Linux", m: "x86_64", sums: bad, exit: 1, env: []string{"DO_NOT_TRACK=true"}},
		{name: "collector-hangs", s: "Linux", m: "x86_64", sums: good, hold: 10 * time.Second, data: map[string]string{"os": "linux", "arch": "amd64", "outcome": "installed"}},
		{name: "collector-unreachable", s: "Linux", m: "x86_64", sums: good, unreachable: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			col := &scriptCollector{hold: c.hold}
			srv := httptest.NewUnstartedServer(col)
			srv.Start()
			defer func() {
				srv.CloseClientConnections()
				srv.Close()
			}()
			endpoint := srv.URL + "/t/v1"
			if c.unreachable {
				endpoint = closed
			}
			home := t.TempDir()
			cmd := exec.Command("sh", installScript(t))
			cmd.Env = append(os.Environ(), "HOME="+home, "PATH="+tools+string(os.PathListSeparator)+os.Getenv("PATH"),
				"REAL_CURL="+realCurl, "FAKE_S="+c.s, "FAKE_M="+c.m, "FAKE_RELEASE="+release(t, c.sums, c.corrupt),
				telemetry.EnvURL+"="+endpoint, telemetry.EnvTelemetry+"=", telemetry.EnvDoNotTrack+"=")
			cmd.Env = append(cmd.Env, c.env...)
			var stdout, stderr bytes.Buffer
			cmd.Stdout, cmd.Stderr = &stdout, &stderr
			// The script's background send stays in its process group, so
			// the group ends once every send the script made has ended.
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			start := time.Now()
			err := cmd.Run()
			took := time.Since(start)
			exit := 0
			if ee := (*exec.ExitError)(nil); errors.As(err, &ee) {
				exit = ee.ExitCode()
			} else if err != nil {
				t.Fatal(err)
			}
			if exit != c.exit {
				t.Errorf("install.sh exited %d, want %d\n%s", exit, c.exit, stderr.String())
			}
			installedPath := filepath.Join(home, ".local", "bin", "looprail")
			info, statErr := os.Stat(installedPath)
			if installed := statErr == nil; installed != (c.exit == 0) {
				t.Errorf("install.sh installed looprail: %v, want %v", installed, c.exit == 0)
			}
			if statErr == nil {
				got, err := os.ReadFile(installedPath)
				if err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(got, binary) || info.Mode().Perm() != 0o755 {
					t.Errorf("install.sh installed %q, mode %v, want the decompressed binary %q, mode 0755", got, info.Mode().Perm(), binary)
				}
			}
			if c.corrupt && !strings.Contains(stderr.String(), "could not decompress looprail-linux-amd64.gz") {
				t.Errorf("install.sh said no decompression error:\n%s", stderr.String())
			}
			if took > 2*time.Second {
				t.Errorf("install.sh took %s", took)
			}
			notice := regexp.MustCompile(`(?m)^looprail: sent an anonymous install event .*LOOPRAIL_TELEMETRY=off.*` + regexp.QuoteMeta(telemetry.DocsURL) + `$`)
			says := len(notice.FindAllString(stderr.String(), -1))
			if sends := c.data != nil || c.unreachable; says != map[bool]int{true: 1, false: 0}[sends] {
				t.Errorf("install.sh said it sent %d times:\n%s", says, stderr.String())
			}
			if strings.Contains(stderr.String(), "curl") && c.name != "download-failed" {
				t.Errorf("install.sh printed curl's error:\n%s", stderr.String())
			}

			// The send runs in the background, after the script exits: every
			// send it made has reached the collector, or failed, once the
			// script's process group has ended.
			want := 0
			if c.data != nil {
				want = 1
			}
			deadline := time.Now().Add(5 * time.Second)
			for syscall.Kill(-cmd.Process.Pid, 0) == nil && time.Now().Before(deadline) {
				time.Sleep(20 * time.Millisecond)
			}
			if syscall.Kill(-cmd.Process.Pid, 0) == nil {
				t.Fatal("the script's background send did not end within 5 s")
			}
			posts := col.got()
			if len(posts) != want {
				t.Fatalf("the collector got %d posts, want %d", len(posts), want)
			}
			if want == 0 {
				return
			}
			p := posts[0]
			if p.method != http.MethodPost || p.agent != "looprail/install-script" || p.key != telemetry.Key || p.contentType != "application/json" {
				t.Errorf("the post is %s, User-Agent %q, key %q, Content-Type %q", p.method, p.agent, p.key, p.contentType)
			}
			wantBody := []map[string]any{{"type": "event", "payload": map[string]any{
				"website": telemetry.Website, "hostname": telemetry.Hostname, "url": "/" + telemetry.InstallScript,
				"name": telemetry.InstallScript, "data": c.data,
			}}}
			var got any
			if err := json.Unmarshal(p.body, &got); err != nil {
				t.Fatalf("the body is not JSON: %v: %s", err, p.body)
			}
			if g, w := mustJSON(t, got), mustJSON(t, wantBody); g != w {
				t.Errorf("the body is\n%s\nwant\n%s", g, w)
			}
		})
	}
}
