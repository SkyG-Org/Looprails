package simple

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
)

// The Theme button of a served Simple page opens its dialog: by a native
// button, with focus on Mode, under the button and right-aligned to it on
// a desktop and a sheet across the bottom of a phone with 44px controls.
// A change shows at once and posts the whole look as a theme reply; a
// refused save says why and keeps the choice; the browser keeps nothing.
func TestTheThemeDialogPostsTheLook(t *testing.T) {
	browsertest.Chromium(t)
	run := model.New()
	run.Apply(&events.Run{Event: "run", State: events.RunRunning})
	run.Apply(&events.Design{Event: "design", Looprail: "demo", Steps: []events.DesignStep{{Step: "build", Kind: "shell"}}})
	page, err := Page(Build(Input{Run: run, Now: time.Now()}))
	if err != nil {
		t.Fatal(err)
	}
	html := strings.Replace(string(page), `<html lang="en">`, `<html lang="en" data-theme-store="config" data-palette="moss">`, 1)
	html = strings.Replace(html, "<head>", "<head>"+checks(t, "theme.ts"), 1)
	var mu sync.Mutex
	var posts []string
	srv := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/" {
			rw.Header().Set("Content-Type", "text/html; charset=utf-8")
			io.WriteString(rw, html)
			return
		}
		if r.Method != http.MethodPost || r.URL.Path != "/reply" {
			http.NotFound(rw, r)
			return
		}
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		posts = append(posts, string(b))
		n := len(posts)
		mu.Unlock()
		rw.Header().Set("Content-Type", "application/json")
		if n%2 == 0 {
			rw.WriteHeader(http.StatusConflict)
			json.NewEncoder(rw).Encode(map[string]string{"error": "~/.looprail/config.toml is managed and read-only: root owns it, and looprail never writes it"})
			return
		}
		json.NewEncoder(rw).Encode(map[string]bool{"ok": true})
	}))
	defer srv.Close()
	tab := browsertest.Pooled(t)
	for _, size := range []string{"390,844", "1440,900"} {
		mu.Lock()
		posts = nil
		mu.Unlock()
		tab.Browse(t, 10*time.Second, size, srv.URL+"/")
		mu.Lock()
		want := []string{`{"reply":"theme","set":{"mode":"dark","style":"moss","vision":"none"}}`, `{"reply":"theme","set":{"mode":"dark","style":"moss","vision":"deuteranopia"}}`}
		if strings.Join(posts, "\n") != strings.Join(want, "\n") {
			t.Errorf("at %s the page posted:\n%s\nwant:\n%s", size, strings.Join(posts, "\n"), strings.Join(want, "\n"))
		}
		mu.Unlock()
	}
}
