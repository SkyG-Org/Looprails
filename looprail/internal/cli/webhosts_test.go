package cli

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// config set refuses a web.allowed_hosts entry that is no host, naming it,
// and run --web refuses an --addr that is not loopback whatever it holds.
func TestWebAllowedHostsAreRefusedUnlessHosts(t *testing.T) {
	home := t.TempDir()
	if code, _, errOut := runConfig(t, home, nil, "config", "set", userconfig.KeyWebHosts, "https://looprail.example.com"); code != 2 || !strings.Contains(errOut, `"https://looprail.example.com" holds a scheme`) {
		t.Errorf("config set of a scheme: exit %d: %s", code, errOut)
	}
	if code, _, errOut := runConfig(t, home, nil, "config", "set", userconfig.KeyWebHosts, "looprail.example.com"); code != 0 {
		t.Fatalf("config set: exit %d: %s", code, errOut)
	}
	if code, _, errOut := runConfig(t, home, nil, "run", "--web", "--addr", "0.0.0.0:8080", "x.toml"); code != 2 || !strings.Contains(errOut, "is not a loopback address") {
		t.Errorf("run --web on 0.0.0.0: exit %d: %s", code, errOut)
	}
}

// With LOOPRAIL_WEB_ALLOWED_HOSTS, status --web also answers on the host a
// reverse proxy sends, and on no other; an entry that is no host stops it
// before it serves.
func TestStatusWebAnswersOnTheAllowedHosts(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv(userconfig.EnvWebHosts, "https://looprail.example.com")
	wf := writeStatusLooprail(t, 0)
	dir := filepath.Join(t.TempDir(), "run")
	if code := Run(context.Background(), []string{"run", "--std", "--dir", dir, wf}, strings.NewReader(""), io.Discard, io.Discard); code != 0 {
		t.Fatalf("run exit %d", code)
	}
	var bad bytes.Buffer
	if code := statusWith(context.Background(), []string{"--web", dir}, nil, io.Discard, &bad, webHooks{}); code != 2 ||
		!strings.Contains(bad.String(), userconfig.EnvWebHosts+"=https://looprail.example.com: web.allowed_hosts: the entry") {
		t.Errorf("exit %d: %s", code, bad.String())
	}
	t.Setenv(userconfig.EnvWebHosts, "looprail.example.com")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	hold, urls, codes := make(chan struct{}), make(chan string, 1), make(chan int, 1)
	var out lockedBuffer
	go func() {
		codes <- statusWith(ctx, []string{"--web", dir}, nil, io.Discard, &out, webHooks{
			open:    func(string) error { return errors.New("no browser here") },
			serving: func(u string) { urls <- u; <-hold },
		})
	}()
	var url string
	select {
	case url = <-urls:
	case <-time.After(30 * time.Second):
		t.Fatalf("status --web never served the page: %s", out.String())
	}
	for host, want := range map[string]int{"looprail.example.com": http.StatusOK, "other.example.com": http.StatusMisdirectedRequest} {
		req, _ := http.NewRequest(http.MethodGet, url, nil)
		req.Host = host
		resp, err := pageClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != want {
			t.Errorf("GET on %s: %d, want %d", host, resp.StatusCode, want)
		}
	}
	close(hold)
	select {
	case got := <-codes:
		if got != 0 {
			t.Errorf("exit %d: %s", got, out.String())
		}
	case <-time.After(time.Minute):
		t.Fatal("status --web did not exit")
	}
}
